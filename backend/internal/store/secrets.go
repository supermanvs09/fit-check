package store

import (
	"fmt"
	"strings"
)

// The secret scanner is another service. It reads source code and writes what
// it finds into tables named secscan_… in the schema of the company. This
// service reads them. It writes in two places only, both meant for people: the
// analyst_ columns of a finding, and the dashboard's own allowlist.
//
// The names below stand for the scanner's tables where they are found, and for
// the plain tables of this service (secret_finding, code_repository) where the
// company has no such scanner:
//
//	{all_leak}        secrets in the code as it is pushed
//	{deep_leak}       secrets from a walk through the whole history
//	{all_repository}  the repositories that are read
//
// The scanner keeps apart what it is sure about and what it is not, but does
// not store the outcome. lane says which of its lists a finding is on:
//
//	likely    its main list
//	unsure    a person has to look
//	repeated  the same value three times or more in one commit
//	noise     looks like an example, a checksum, a plain address …
//	unlikely  its model thinks that it is no secret
//	hidden    a person said that it is fine
const (
	secretFindings = "secscan_findings"
	deepFindings   = "secscan_deep_findings"
	// Allowlist is where the decision to hide a secret is kept.
	Allowlist = "secscan_allowlist_dashboard"
)

var codeHosts = []string{"codecommit", "github", "bitbucket"}

// Secrets reports whether the tables of the secret scanner are in this schema.
func (s Schema) Secrets() bool { return s.Has(secretFindings) }

// Has reports whether one table of the secret scanner is there.
func (s Schema) Has(table string) bool {
	seen.RLock()
	defer seen.RUnlock()
	return seen.secrets[s.name][table]
}

// Moment reads a time that is kept as text: 2026-09-21T12:46:25Z, or the way
// git writes it, 1790079297 +0530.
func Moment(col string) string {
	return `CASE WHEN ` + col + ` ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])[T ]([01]\d|2[0-3]):[0-5]\d' THEN ` + col + `::timestamptz WHEN ` + col + ` ~ '^\d{9,11}( [+-]\d{4})?$' THEN to_timestamp(split_part(` + col + `, ' ', 1)::bigint) END`
}

// Accounts are the code hosts of a company, by the name the scanner uses for
// them. It keeps companies apart by that name alone.
const Accounts = `(SELECT DISTINCT ON (c.tenant_id, c.platform, x.client_id) c.tenant_id::text AS tenant_id, c.platform::text AS platform, x.client_id, c.id::text AS connection_id
				FROM {platform_connection} c, LATERAL (SELECT CASE WHEN c.platform = 'bitbucket' THEN c.tenant_id::text ELSE coalesce(nullif(to_jsonb(c)->>'external_account_id', ''), nullif(to_jsonb(c)->>'scope_id', '')) END AS client_id) x
				WHERE c.platform IN ('codecommit','github','bitbucket') AND x.client_id IS NOT NULL AND c.deleted_at IS NULL ORDER BY c.tenant_id, c.platform, x.client_id, c.id)`

// CodeHost is the platform of a finding f.
const CodeHost = `coalesce(f.platform, CASE WHEN f.github_uri IS NOT NULL THEN 'github' WHEN f.bitbucket_uri IS NOT NULL THEN 'bitbucket' ELSE 'codecommit' END)`

// allowed finds the decision that hides a finding.
func (s Schema) allowed(cols string) string {
	var from []string
	for _, h := range append([]string{"dashboard"}, codeHosts...) {
		if !s.Has("secscan_allowlist_" + h) {
			continue
		}
		only := ""
		if h != "dashboard" {
			only = " AND " + CodeHost + " = '" + h + "'"
		}
		from = append(from, "SELECT "+cols+" FROM {secscan_allowlist_"+h+"} t WHERE t.client_id = f.client_id AND t.file_path = f.file_path AND t.detector = f.detector AND t.redacted = f.redacted"+only)
	}
	if len(from) == 0 {
		return "SELECT NULL::text AS reason, NULL::text AS dismissed_by, NULL::text AS dismissed_at WHERE false"
	}
	return strings.Join(from, " UNION ALL ")
}

// The scanner tells real secrets from others with two models. These are its
// settings; NULL means "was not looked at" and never hides anything.
const (
	generic  = `(f.detector ~ '^(generic_|high_entropy_string|jwt|basic_auth_header|bearer_token|authorization_header|url_embedded|curl_|docker_login|webhook_url_generic|azure_sas_token)' OR (f.detector ~ '_connection_string$' AND f.detector !~ '^azure_storage_'))`
	isNoise  = `string_to_array(replace(coalesce(f.noise_flags, ''), ' ', ''), ',') && ARRAY['known_example_value','expired_signed_url','vector_image_file','integrity_hash','arn_identifier','password_hash','plain_url']`
	isUnsure = `coalesce(f.ml_decision = 'FALSE_POSITIVE' AND f.ml_score >= 0.25, false) OR coalesce(f.ml_decision = 'REAL_SECRET' AND (f.ml_score < 0.40 OR (` + generic + ` AND f.ml_veto_score < 0.50)), false)`
	isDoubt  = `coalesce(f.ml_decision = 'FALSE_POSITIVE', false) OR coalesce(` + generic + ` AND f.ml_veto_score < 0.13305, false) OR (f.detector ~ '_broad$' AND (coalesce(f.ml_score, 0) < 0.95 OR coalesce(f.ml_veto_score, 0) < 0.30))`
)

// words turns the name of a detector into words: aws_access_key_id becomes
// "AWS access key ID".
func words(col string) string {
	out := `replace(regexp_replace(regexp_replace(` + col + `, '_(broad|generic|v\d+)$', ''), '^generic_', ''), '_', ' ')`
	for _, w := range []string{"AWS", "JWT", "API", "ID", "GitHub", "GitLab", "URL", "SSH", "GCP", "SAS", "npm", "PyPI", "OpenAI", "Slack", "Stripe", "Azure", "Google", "Twilio", "SendGrid", "OAuth", "SMTP", "PGP", "RSA", "Anthropic", "PostgreSQL", "MySQL", "MongoDB", "Redis", "Docker", "Jenkins", "Okta", "Kong", "Heroku", "PAT", "IAM", "DB"} {
		out = fmt.Sprintf(`regexp_replace(%s, '\m%s\M', '%s')`, out, strings.ToLower(w), w)
	}
	return `CASE ` + col + ` WHEN 'high_entropy_string' THEN 'Random-looking text' WHEN 'key_file_committed' THEN 'Key file' WHEN 'url_embedded' THEN 'Secret in an address' WHEN 'github_pat' THEN 'GitHub token' ELSE (SELECT upper(left(w, 1)) || substr(w, 2) FROM (SELECT ` + out + ` AS w) w) END`
}

// leaks writes out what the scanner found in the shape the pages use.
func (s Schema) leaks(deep bool) string {
	table, key, lane := deepFindings, "deep-", `CASE WHEN h.is THEN 'hidden' ELSE 'likely' END`
	if !deep {
		// Asked as "is it one of these", the list is made once for the whole
		// answer, however many findings the planner expects.
		const again = `f.client_id, f.repository, f.commit_id, ` + CodeHost + `, f.value_fingerprint`
		table, key = secretFindings, "sec-"
		lane = `CASE WHEN h.is THEN 'hidden' WHEN f.detector !~ 'private_key' AND (` + again + `) IN (SELECT ` + again + ` FROM {secscan_findings} f WHERE f.value_fingerprint IS NOT NULL AND f.detector !~ 'private_key' AND NOT EXISTS (` + s.allowed("1") + `)
					GROUP BY 1, 2, 3, 4, 5 HAVING count(DISTINCT (f.file_path, f.line_number)) >= 3) THEN 'repeated' WHEN ` + isNoise + ` THEN 'noise' WHEN ` + isUnsure + ` THEN 'unsure' WHEN ` + isDoubt + ` THEN 'unlikely' ELSE 'likely' END`
	}
	return `SELECT '` + key + `' || md5(f.finding_id) AS id, a.tenant_id, a.connection_id, 'secret scanner'::text AS scanner_name, coalesce(f.value_fingerprint, md5(f.client_id || f.file_path || f.detector || f.redacted))::text AS fingerprint, a.platform AS code_host, f.repository::text AS repository_path, f.file_path::text AS file_path, f.line_number,
				regexp_replace(f.branch, '^refs/heads/', '') AS branch, f.commit_id::text AS commit_hash, coalesce(lower(substring(f.author from '<([^<>]+@[^<>]+)>')), nullif(f.author, ''))::text AS committer_email, ` + words("f.detector") + ` AS secret_type, f.detector::text AS detector,
				CASE WHEN upper(f.risk_tier) IN ('CRITICAL','HIGH','MEDIUM','LOW') THEN lower(f.risk_tier) WHEN lower(f.severity) IN ('critical','high','medium','low') THEN lower(f.severity) ELSE 'medium' END AS severity, f.redacted::text AS redacted,
				CASE upper(f.verification_status) WHEN 'ACTIVE' THEN 'live' WHEN 'INACTIVE' THEN 'dead' WHEN 'REVOKED' THEN 'dead' WHEN 'EXPIRED' THEN 'dead' WHEN 'UNKNOWN' THEN 'unknown' WHEN 'CANNOT_CHECK' THEN 'unknown' ELSE 'unchecked' END AS verification, ` + fmt.Sprint(deep) + ` AS in_history, f.ml_score::numeric AS confidence,
				CASE WHEN d.outcome = 'fixed' AND f.analyst_decision = 'real_secret' THEN 'remediated' ELSE 'active' END AS detection_status, ` + Moment("f.created_at") + ` AS detected_at, CASE WHEN d.outcome = 'fixed' AND f.analyst_decision = 'real_secret' THEN d.decided_at END AS remediated_at,
				CASE WHEN f.analyst_decision = 'real_secret' AND d.outcome = 'accepted' THEN 'accepted' WHEN f.analyst_decision = 'real_secret' THEN 'real' WHEN f.analyst_decision = 'false_positive' THEN 'false_alarm' END AS decision,
				coalesce(nullif(d.note, ''), h.reason)::text AS decision_note, coalesce(f.analyst_decided_by, h.dismissed_by)::text AS decided_by, coalesce(` + Moment("f.analyst_decided_at") + `, ` + Moment("h.dismissed_at") + `) AS decided_at,
				` + lane + ` AS lane, f.noise_flags::text AS noise, f.category::text AS category, lower(f.recommended_action)::text AS recommended_action, coalesce(f.github_uri, f.bitbucket_uri, f.codecommit_uri)::text AS url, f.line_preview::text AS line_preview, f.commit_message::text AS commit_message,
				` + Moment("f.commit_authored_at") + ` AS committed_at, f.files_changed, f.additions, f.deletions, f.repo_visibility::text AS repo_visibility, f.repo_stars, f.repo_forks, nullif(trim(regexp_replace(f.author, '<[^>]*>', '')), '')::text AS author,
				coalesce((SELECT k.id::text FROM {credential} k WHERE k.tenant_id = a.tenant_id AND k.fingerprint = f.value_fingerprint ORDER BY k.deleted_at NULLS FIRST LIMIT 1),
					CASE WHEN f.detector ~ '^aws_access_key' AND f.redacted ~ '^A[A-Z0-9]{3}\*+[A-Z0-9]{4}$' THEN (SELECT min(k.id::text) FROM {credential} k WHERE k.tenant_id = a.tenant_id AND k.platform = 'aws' AND length(k.native_id) = 20 AND k.native_id LIKE left(f.redacted, 4) || '%' || right(f.redacted, 4) HAVING count(*) = 1) END) AS credential_id,
				greatest(1, (SELECT count(*) FROM {` + table + `} o WHERE o.value_fingerprint = f.value_fingerprint AND o.client_id IN (SELECT x.client_id FROM ` + Accounts + ` x WHERE x.tenant_id = a.tenant_id))) AS places
			FROM {` + table + `} f JOIN ` + Accounts + ` a ON a.client_id = f.client_id AND a.platform = ` + CodeHost + ` LEFT JOIN {leak_decision} d ON d.finding_id = f.finding_id
				LEFT JOIN LATERAL (SELECT true AS is, t.* FROM (` + s.allowed("t.reason::text AS reason, t.dismissed_by::text AS dismissed_by, t.dismissed_at::text AS dismissed_at") + ` LIMIT 1) t) h ON true`
}

const ownLeaks = `SELECT f.id::text, f.tenant_id::text, NULL::text AS connection_id, f.scanner_name::text, f.fingerprint::text, f.code_host::text, f.repository_path::text, f.file_path::text, f.line_number, f.branch::text, f.commit_hash::text, f.committer_email::text, f.secret_type::text, f.secret_type::text AS detector, f.severity::text, f.redacted::text, f.verification::text, f.in_history, f.confidence::numeric,
				f.detection_status::text, f.detected_at, f.remediated_at, f.decision::text, f.decision_note::text, f.decided_by::text, f.decided_at, 'likely'::text AS lane, NULL::text AS noise, NULL::text AS category, NULL::text AS recommended_action, NULL::text AS url, NULL::text AS line_preview, NULL::text AS commit_message, NULL::timestamptz AS committed_at,
				NULL::integer AS files_changed, NULL::integer AS additions, NULL::integer AS deletions, NULL::text AS repo_visibility, NULL::integer AS repo_stars, NULL::integer AS repo_forks, NULL::text AS author,
				(SELECT k.id::text FROM {credential} k WHERE k.tenant_id = f.tenant_id AND k.fingerprint = f.fingerprint ORDER BY k.deleted_at NULLS FIRST LIMIT 1) AS credential_id,
				(SELECT count(*) FROM {secret_finding} o WHERE o.tenant_id = f.tenant_id AND o.fingerprint = f.fingerprint) AS places
			FROM {secret_finding} f`

// repositories are put together from the scanner's notes of how far it got,
// one per branch, and from its walks through the history.
func (s Schema) repositories() string {
	var notes, walks []string
	for _, h := range codeHosts {
		if t := "secscan_ledger_" + h; s.Has(t) {
			notes = append(notes, `SELECT l.client_id::text AS client_id, '`+h+`' AS platform, split_part(l.repo_key, ':', 1) AS path, nullif(substr(l.repo_key, length(split_part(l.repo_key, ':', 1)) + 2), '') AS branch, l.last_commit_id::text AS last_commit, `+Moment("l.updated_at")+` AS at, l.pending_commit_id IS NOT NULL AS waiting FROM {`+t+`} l`)
		}
		if t := "secscan_deepscan_" + h; s.Has(t) {
			walks = append(walks, `SELECT w.client_id::text AS client_id, '`+h+`' AS platform, split_part(w.repo_key, ':', 1) AS path, nullif(substr(w.repo_key, length(split_part(w.repo_key, ':', 1)) + 2), '') AS branch, `+Moment("w.requested_at")+` AS asked_at, coalesce(`+Moment("w.completed_at")+`, `+Moment("w.failed_at")+`) AS at,
					CASE WHEN w.failed_at IS NOT NULL THEN 'failed' WHEN w.completed_at IS NOT NULL THEN 'done' ELSE 'running' END AS status, w.commits_scanned, w.findings FROM {`+t+`} w`)
		}
	}
	if notes == nil {
		notes = []string{`SELECT NULL::text AS client_id, NULL::text AS platform, NULL::text AS path, NULL::text AS branch, NULL::text AS last_commit, NULL::timestamptz AS at, false AS waiting WHERE false`}
	}
	if walks == nil {
		walks = []string{`SELECT NULL::text AS client_id, NULL::text AS platform, NULL::text AS path, NULL::text AS branch, NULL::timestamptz AS asked_at, NULL::timestamptz AS at, NULL::text AS status, NULL::integer AS commits_scanned, NULL::integer AS findings WHERE false`}
	}
	note, walk := strings.Join(notes, " UNION ALL "), strings.Join(walks, " UNION ALL ")
	return `SELECT 'rep-' || md5(a.platform || a.client_id || p.path) AS id, a.tenant_id, a.platform AS code_host, p.path, NULL::text AS default_branch, v.is_private, n.at AS last_scanned_at, n.last_commit, coalesce(w.status, 'none') AS history_status, coalesce(w.at, w.asked_at) AS history_at, NULL::text AS history_by, w.commits_scanned AS history_commits,
				coalesce(n.waiting, false) AS waiting, coalesce(n.branches, '[]'::jsonb) AS branches, coalesce(w.walks, '[]'::jsonb) AS walks, 'scanner'::text AS source
			FROM (SELECT x.client_id, x.platform, x.path FROM (` + note + `) x UNION SELECT f.client_id, ` + CodeHost + `, f.repository FROM {secscan_findings} f) p JOIN ` + Accounts + ` a ON a.client_id = p.client_id AND a.platform = p.platform
				LEFT JOIN (SELECT x.client_id, x.platform, x.path, max(x.at) FILTER (WHERE x.last_commit IS NOT NULL) AS at, bool_or(x.waiting) AS waiting, (array_agg(left(x.last_commit, 10) ORDER BY x.branch NULLS FIRST))[1] AS last_commit,
					jsonb_agg(jsonb_build_object('name', x.branch, 'last_commit', left(x.last_commit, 10), 'last_scanned_at', x.at, 'waiting', x.waiting) ORDER BY x.branch NULLS FIRST) AS branches FROM (` + note + `) x GROUP BY 1, 2, 3) n ON n.client_id = p.client_id AND n.platform = p.platform AND n.path = p.path
				LEFT JOIN (SELECT x.client_id, x.platform, x.path, (array_agg(x.status ORDER BY x.asked_at DESC))[1] AS status, (array_agg(x.at ORDER BY x.asked_at DESC))[1] AS at, max(x.asked_at) AS asked_at, (array_agg(x.commits_scanned ORDER BY x.asked_at DESC))[1] AS commits_scanned,
					jsonb_agg(jsonb_build_object('branch', x.branch, 'status', x.status, 'asked_at', x.asked_at, 'at', x.at, 'commits', x.commits_scanned, 'findings', x.findings) ORDER BY x.asked_at DESC) AS walks FROM (` + walk + `) x GROUP BY 1, 2, 3) w ON w.client_id = p.client_id AND w.platform = p.platform AND w.path = p.path
				LEFT JOIN (SELECT f.client_id, ` + CodeHost + ` AS platform, f.repository AS path, bool_and(f.repo_visibility IS DISTINCT FROM 'public') AS is_private FROM {secscan_findings} f WHERE f.repo_visibility IS NOT NULL GROUP BY 1, 2, 3) v ON v.client_id = p.client_id AND v.platform = p.platform AND v.path = p.path`
}

const ownRepositories = `SELECT r.id::text, r.tenant_id::text, r.code_host::text, r.path::text, r.default_branch::text, r.is_private, r.last_scanned_at, left(r.last_commit, 10) AS last_commit, r.history_status::text, r.history_at, r.history_by::text, NULL::integer AS history_commits, false AS waiting, '[]'::jsonb AS branches, '[]'::jsonb AS walks, 'own'::text AS source FROM {code_repository} r`

// secrets writes out one of the three names.
func (s Schema) secrets(name string) (string, bool) {
	switch {
	case name == "all_leak" && s.Secrets():
		return s.leaks(false), true
	case name == "all_leak":
		return ownLeaks, true
	case name == "deep_leak" && s.Has(deepFindings):
		return s.leaks(true), true
	case name == "deep_leak":
		return ownLeaks + " WHERE false", true
	case name == "all_repository" && s.Secrets():
		return s.repositories(), true
	case name == "all_repository":
		return ownRepositories, true
	}
	return "", false
}
