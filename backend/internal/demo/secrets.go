package demo

import (
	"context"
	_ "embed"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
)

//go:embed secrets.sql
var secretTables string

// SecretTables makes the empty tables of the secret scanner in a schema. A
// real schema gets them from the scanner.
func SecretTables(ctx context.Context, db *store.DB, s store.Schema) error {
	if _, err := db.Pool.Exec(ctx, strings.ReplaceAll(secretTables, "{{schema}}", s.String())); err != nil {
		return err
	}
	return db.LookNow(ctx, s)
}

// found is one secret the scanner came across in the code of the example.
type found struct {
	host, repo, branch, file string
	line                     int
	detector, redacted, code string // code is the line as the scanner keeps it, with the secret masked
	who, says                string // who wrote it, and the message of the commit
	day                      int    // the day it was pushed
	works                    string // ACTIVE, INACTIVE, UNKNOWN, CANNOT_CHECK, UNSUPPORTED
	tier, category           string
	score, second            float64 // of the two models; 0 when they were not asked
	noise                    string
	cred                     string // the credential it is, as the directory of the example names it
	answer                   string // real, false_alarm, accepted, fixed
	after                    int    // days until somebody answered
	note                     string
	deep                     bool // found in the history only
}

const npm, jks = "npm_************************************7Qea", "(file)"

var leaked = []found{
	{"github", "aster-retail/web", "main", "scripts/release.sh", 14, "aws_access_key_id", "AKIA************NS01", `export AWS_ACCESS_KEY_ID="AKIA************NS01"`, "Ines Duarte", "Release from my machine while CI is down", -6, "ACTIVE", "HIGH", "cloud", 0.98, 0, "", "aws_access_keyAKIAEXAMPLEJENKINS01", "", 0, "", false},
	{"github", "aster-retail/web", "docs/partner-guide", "docs/partners.md", 57, "generic_api_key", "pk-p****************4e1c", `curl https://api.aster.example/v1/prices -H "apikey: pk-p****************4e1c"`, "Chloe Martin", "Partner guide: add a working example", -1, "UNKNOWN", "HIGH", "generic", 0.93, 0.81, "", "kong_key_authkey-price", "", 0, "", false},
	{"codecommit", "orders-export", "main", "config/warehouse.properties", 9, "postgres_connection_string", "postgres://export:********@orders-db.aster.example:5432/orders", `spring.datasource.url=postgres://export:********@orders-db.aster.example:5432/orders`, "Marcus Bell", "Point the export at the new database", -3, "CANNOT_CHECK", "HIGH", "database", 0.91, 0.77, "", "", "", 0, "", false},
	{"github", "aster-retail/payments", "hotfix/refund-queue", "src/refunds/client.ts", 22, "stripe_key", "sk_live_********************Yb3k", `const stripe = new Stripe("sk_live_********************Yb3k");`, "Hana Suzuki", "Refunds: retry with a fixed client", -2, "UNSUPPORTED", "HIGH", "payments", 0.97, 0, "", "", "", 0, "", false},
	{"bitbucket", "LEGACY/warehouse-app", "master", "src/main/resources/application.yml", 31, "slack_token", "xoxb-************************n8Tq", `    token: xoxb-************************n8Tq`, "Omar Haddad", "Post stock warnings to the channel", -9, "ACTIVE", "HIGH", "messaging", 0.96, 0, "", "", "", 0, "", false},
	{"github", "aster-retail/infra", "main", "ansible/roles/mail/files/dkim.pem", 1, "private_key", "-----BEGIN RSA PRIVATE KEY-----", `-----BEGIN RSA PRIVATE KEY-----`, "Viktor Novak", "Mail: move the signing key into the role", -12, "UNSUPPORTED", "HIGH", "private key", 0, 0, "", "", "real", 1, "The mail team makes a new one on Thursday", false},
	{"codecommit", "lambda-image-resize", "main", "deploy/env.sh", 4, "github_pat", "ghp_********************************c2Wd", `GITHUB_TOKEN=ghp_********************************c2Wd`, "Luca Bianchi", "Read the release notes from GitHub", -15, "UNSUPPORTED", "HIGH", "source code", 0.95, 0, "", "github_pat_classicpat-luca", "real", 2, "", false},
	{"github", "aster-retail/web", "main", ".env.production", 3, "generic_password", "Aste****2024", `SMTP_PASSWORD=Aste****2024`, "Tomas Reyes", "Add the production settings", -5, "UNSUPPORTED", "MEDIUM", "generic", 0.36, 0.62, "", "", "", 0, "", false},
	{"github", "aster-retail/payments", "main", "src/webhooks/verify.ts", 11, "webhook_url_generic", "https://hooks.aster.example/****/9fQ2", `const ENDPOINT = "https://hooks.aster.example/****/9fQ2";`, "Maya Lindqvist", "Webhooks: verify before parsing", -4, "UNSUPPORTED", "MEDIUM", "generic", 0.58, 0.41, "", "", "", 0, "", false},
	{"bitbucket", "LEGACY/warehouse-app", "master", "scripts/ftp-upload.bat", 6, "basic_auth_header", "Basic ****************c2g=", `curl -H "Authorization: Basic ****************c2g=" ftp-gateway.aster.example`, "Omar Haddad", "Nightly upload", -9, "UNSUPPORTED", "MEDIUM", "generic", 0.33, 0.47, "", "", "", 0, "", false},
	{"codecommit", "orders-export", "feature/csv", "src/main/java/Export.java", 118, "jwt", "eyJh********************.********.****Xw", `  String token = "eyJh********************.********.****Xw";`, "Jonas Weber", "CSV export, first try", -8, "INACTIVE", "MEDIUM", "generic", 0.29, 0.52, "", "", "", 0, "", false},
	{"github", "aster-retail/design-system", "main", ".npmrc", 2, "npm_token", npm, `//registry.npmjs.org/:_authToken=` + npm, "Ines Duarte", "Publish from the pipeline", -18, "INACTIVE", "HIGH", "packages", 0.97, 0, "", "jenkins_credentialcred/npm-publish", "fixed", 4, "Revoked on npmjs.com, the pipeline has its own token now", false},
	{"github", "aster-retail/infra", "main", "terraform/backend.tf", 7, "azure_storage_connection_string", "DefaultEndpointsProtocol=https;AccountName=astertfstate;AccountKey=****==", `  connection_string = "DefaultEndpointsProtocol=https;AccountName=astertfstate;AccountKey=****=="`, "Luca Bianchi", "Keep the state in Azure", -31, "UNSUPPORTED", "HIGH", "cloud", 0.94, 0, "", "", "fixed", 3, "Key rotated, state moved behind a managed identity", false},
	{"github", "aster-retail/web", "main", "test/fixtures/stripe.json", 3, "stripe_key", "sk_test_****************4eC3", `  "key": "sk_test_****************4eC3",`, "Tomas Reyes", "Checkout tests", -40, "INACTIVE", "MEDIUM", "payments", 0.71, 0, "", "", "false_alarm", 1, "Test key from the Stripe documentation", false},
	{"codecommit", "lambda-image-resize", "main", "test/local.env", 2, "generic_password", "loca****word", `DB_PASSWORD=loca****word`, "Luca Bianchi", "Run the tests in a container", -26, "UNSUPPORTED", "LOW", "generic", 0.55, 0.61, "", "", "accepted", 2, "Only for the container on a laptop, nothing listens to it", false},
	{"github", "aster-retail/web", "main", "docs/aws-setup.md", 33, "aws_access_key_id", "AKIA************MPLE", `aws_access_key_id = AKIA************MPLE`, "Priya Nair", "Explain how to sign in", -22, "UNSUPPORTED", "LOW", "cloud", 0.44, 0, "known_example_value", "", "", 0, "", false},
	{"github", "aster-retail/web", "main", "package-lock.json", 8812, "high_entropy_string", "sha512-************************Zg==", `      "integrity": "sha512-************************Zg==",`, "Ines Duarte", "Update dependencies", -11, "UNSUPPORTED", "LOW", "generic", 0.08, 0.02, "integrity_hash", "", "", 0, "", false},
	{"github", "aster-retail/web", "main", "public/icons/sprite.svg", 1, "high_entropy_string", "M12 2****************8z", `<path d="M12 2****************8z"/>`, "Tomas Reyes", "New icons", -7, "UNSUPPORTED", "LOW", "generic", 0.03, 0.01, "vector_image_file", "", "", 0, "", false},
	{"codecommit", "orders-export", "main", "docs/bucket.md", 12, "url_embedded", "https://aster-exports.s3.amazonaws.com/****&X-Amz-Expires=900", `https://aster-exports.s3.amazonaws.com/****&X-Amz-Expires=900`, "Marcus Bell", "Where the exports are", -17, "UNSUPPORTED", "LOW", "generic", 0.21, 0.11, "expired_signed_url", "", "", 0, "", false},
	{"github", "aster-retail/payments", "main", "src/i18n/de.json", 204, "generic_secret", "Gehe****sfeld", `  "secretField": "Gehe****sfeld",`, "Hana Suzuki", "German texts", -14, "UNSUPPORTED", "LOW", "generic", 0.12, 0.05, "", "", "", 0, "", false},
	{"bitbucket", "LEGACY/warehouse-app", "master", "src/test/java/TokenTest.java", 40, "bearer_token", "Bearer ****************test", `  .header("Authorization", "Bearer ****************test")`, "Omar Haddad", "Tests for the token filter", -20, "UNSUPPORTED", "LOW", "generic", 0.17, 0.09, "", "", "", 0, "", false},
	{"codecommit", "lambda-image-resize", "main", "src/ids.py", 3, "token_broad", "a81f****90cc", `BUILD_TOKEN = "a81f****90cc"`, "Luca Bianchi", "Build numbers", -13, "UNSUPPORTED", "LOW", "generic", 0.82, 0.22, "", "", "", 0, "", false},

	{"github", "aster-retail/infra", "main", "ansible/group_vars/all.yml", 88, "private_key", "-----BEGIN OPENSSH PRIVATE KEY-----", `-----BEGIN OPENSSH PRIVATE KEY-----`, "Nils Berg", "Shared variables", -410, "UNSUPPORTED", "HIGH", "private key", 0, 0, "", "", "fixed", 380, "Key pair replaced on all hosts", true},
	{"github", "aster-retail/payments", "main", "config/old.json", 5, "aws_access_key_id", "AKIA************ER01", `"accessKeyId": "AKIA************ER01",`, "Nils Berg", "First version of the mailer", -530, "CANNOT_CHECK", "HIGH", "cloud", 0.96, 0, "", "", "", 0, "", true},
	{"github", "aster-retail/web", "main", "deploy/heroku.sh", 8, "heroku_api_key", "8f1c****-****-****-****-********77de", `export HEROKU_API_KEY=8f1c****-****-****-****-********77de`, "Sofia Andersson", "Try Heroku for the preview", -702, "INACTIVE", "MEDIUM", "cloud", 0.88, 0, "", "", "", 0, "", true},
	{"github", "aster-retail/payments", "main", "src/db.ts", 14, "mysql_connection_string", "mysql://root:****@10.4.0.12/pay", `const url = "mysql://root:****@10.4.0.12/pay";`, "Maya Lindqvist", "Connect to the database", -655, "UNSUPPORTED", "HIGH", "database", 0.9, 0.74, "", "", "false_alarm", 640, "The server was a container for the first demo", true},
	{"codecommit", "orders-export", "main", "src/main/resources/sftp.key", 1, "key_file_committed", jks, "", "Marcus Bell", "Import the partner files", -388, "UNSUPPORTED", "HIGH", "private key", 0, 0, "", "", "", 0, "", true},
}

var firstPlace = map[string]string{"codecommit": prod, "github": "aster-retail"}

func (x found) client(tenant string) string {
	if c := firstPlace[x.host]; c != "" {
		return c
	}
	return tenant
}

// storeLeaks writes what was pushed and what was answered on the day that is
// being played.
func (w *world) storeLeaks(ctx context.Context, db *store.DB, t *store.Tenant) error {
	return db.Tx(ctx, func(tx pgx.Tx) error {
		for _, x := range leaked {
			first := x.day == w.day || x.deep && w.day == -39
			if first {
				if err := w.storeLeak(ctx, tx, t, x, x.file, x.line); err != nil {
					return err
				}
			}
			when := x.day + x.after
			if x.deep {
				when = -39 + x.after%9
			}
			if x.answer == "" || when != w.day {
				continue
			}
			table, id := x.name(t.ID)
			answer, outcome := "real_secret", any(nil)
			switch x.answer {
			case "false_alarm":
				answer = "false_positive"
			case "fixed", "accepted":
				outcome = x.answer
			}
			at := w.today.AddDate(0, 0, w.day).Add(-70 * time.Minute)
			if _, err := tx.Exec(ctx, t.Schema.SQL("UPDATE {"+table+"} SET analyst_decision = $2, analyst_decided_at = $3, analyst_decided_by = 'aisha.khan@aster.example' WHERE finding_id = $1"), id, answer, at.Format(time.RFC3339)); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {leak_decision} (finding_id, tenant_id, outcome, note, decided_by, decided_at) VALUES ($1,$2,$3,$4,'aisha.khan@aster.example',$5)"), id, t.ID, outcome, x.note, at); err != nil {
				return err
			}
		}
		if w.day == -10 { // one password copied into every environment: the same value again and again
			for i, env := range []string{"dev", "test", "staging", "qa", "demo"} {
				x := found{host: "github", repo: "aster-retail/infra", branch: "main", detector: "generic_password", redacted: "chan****geme", code: `admin_password: "chan****geme"`, who: "Viktor Novak", says: "One file for each environment", day: -10, works: "UNSUPPORTED", tier: "LOW", category: "generic", score: 0.62, second: 0.55}
				if err := w.storeLeak(ctx, tx, t, x, "environments/"+env+"/values.yaml", 12+i); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

func (x found) name(tenant string) (table, id string) {
	id = fmt.Sprintf("%s/%s/%s/%s:%d:%s", x.client(tenant), x.repo, x.commit(), x.file, x.line, x.detector)
	if x.deep {
		return "secscan_deep_findings", id + "@" + x.branch
	}
	return "secscan_findings", id
}

func (x found) commit() string { return ids.Hash("commit", x.repo, x.who, x.says)[:40] }

func (w *world) storeLeak(ctx context.Context, tx pgx.Tx, t *store.Tenant, x found, file string, line int) error {
	x.file, x.line = file, line
	table, id := x.name(t.ID)
	print := ids.Hash("value", x.redacted, x.detector)[:64]
	for _, c := range w.conns {
		if k := c.creds[x.cred]; k != nil && x.cred != "" {
			print = k.Fingerprint
		}
	}
	pushed := w.today.AddDate(0, 0, x.day).Add(-time.Duration(150+num(x.commit())%300) * time.Minute)
	seen := pushed.Add(35 * time.Second)
	if x.deep {
		seen = w.today.AddDate(0, 0, -39)
	}
	mail := strings.ToLower(strings.ReplaceAll(x.who, " ", ".")) + "@aster.example"
	author, written, action := x.who+" <"+mail+">", pushed.Format(time.RFC3339), map[string]string{"HIGH": "NOTIFY_SOC", "MEDIUM": "LOG_ONLY", "LOW": "LOG_ONLY"}[x.tier]
	uri := map[string]any{}
	var visible any = "private"
	var stars, forks, added, removed any
	switch x.host {
	case "github":
		uri["github"] = fmt.Sprintf("https://github.com/%s/blob/%s/%s#L%d", x.repo, x.commit(), x.file, x.line)
		added, removed = 12+num(x.says)%160, num(x.commit())%40
		if x.repo == "aster-retail/design-system" {
			visible, stars, forks = "public", 214, 31
		} else {
			stars, forks = 0, 0
		}
	case "codecommit":
		written = fmt.Sprintf("%d +0100", pushed.Unix())
		uri["codecommit"] = fmt.Sprintf("https://eu-west-1.console.aws.amazon.com/codesuite/codecommit/repositories/%s/browse/%s/--/%s?lines=%d-%d", x.repo, x.commit(), x.file, x.line, x.line)
	default:
		p, r, _ := strings.Cut(x.repo, "/")
		uri["bitbucket"], visible = fmt.Sprintf("https://bitbucket.aster.example/projects/%s/repos/%s/browse/%s?at=%s#%d", p, r, x.file, x.commit(), x.line), nil
	}
	var score, second, says any
	model := "rule:private-key-with-body"
	if x.score > 0 {
		score, says, model = x.score, "REAL_SECRET", "1.1.0+8a226cd1bf"
		if x.score < 0.3 {
			says = "FALSE_POSITIVE"
		}
	}
	if x.second > 0 {
		second = x.second
	}
	branch := x.branch
	if x.host == "github" && !x.deep {
		branch = "refs/heads/" + branch
	}
	_, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {"+table+`} (finding_id, client_id, repository, branch, commit_id, author, committer, created_at, detector, severity, file_path, line_number, redacted, verification_status, risk_tier, recommended_action, codecommit_uri, platform, github_uri, bitbucket_uri,
			line_preview, confidence, category, commit_message, commit_authored_at, files_changed, additions, deletions, repo_visibility, repo_stars, repo_forks, ml_score, ml_decision, ml_model_version, value_fingerprint, noise_flags, ml_veto_score)
		VALUES ($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,nullif($20,''),$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,nullif($35,''),$36) ON CONFLICT (finding_id) DO NOTHING`),
		id, x.client(t.ID), x.repo, branch, x.commit(), author, seen.Format(time.RFC3339), x.detector, map[bool]string{true: "high", false: "medium"}[x.tier == "HIGH"], x.file, x.line, x.redacted, x.works, x.tier, action, uri["codecommit"], x.host, uri["github"], uri["bitbucket"],
		x.code, "high", x.category, x.says, written, 1+num(x.says)%7, added, removed, visible, stars, forks, score, says, model, print, x.noise, second)
	return err
}

// scanned is what the scanner notes about the repositories it reads, and the
// two accounts it reads them with beside the organization on GitHub.
func (w *world) scanned(ctx context.Context, db *store.DB, t *store.Tenant) error {
	at := func(d time.Duration) string { return w.today.Add(-d).Format(time.RFC3339) }
	return db.Tx(ctx, func(tx pgx.Tx) error {
		for i, r := range [][3]string{{"github", "aster-retail/web", "|docs/partner-guide|feature/basket"}, {"github", "aster-retail/payments", "|hotfix/refund-queue"}, {"github", "aster-retail/infra", "|spike/nomad"}, {"github", "aster-retail/design-system", ""}, {"github", "aster-retail/old-reports", ""},
			{"codecommit", "orders-export", "|feature/csv"}, {"codecommit", "lambda-image-resize", ""}, {"bitbucket", "LEGACY/warehouse-app", "|release/7"}} {
			client := found{host: r[0]}.client(t.ID)
			for j, b := range strings.Split(r[2], "|") {
				key := r[1]
				if b != "" {
					key += ":" + b
				}
				var waits, since any
				if r[1] == "aster-retail/payments" && b == "" {
					waits, since = ids.Hash("next", key)[:40], at(20*time.Second)
				}
				if _, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {secscan_ledger_"+r[0]+"} VALUES ($1,$2,$3,$4,$5,$6,$7)"), client, key, r[0], ids.Hash("tip", key)[:40], at(time.Duration(7+i*9+j*140)*time.Minute), waits, since); err != nil {
					return err
				}
			}
		}
		for _, d := range []struct {
			host, key       string
			commits, found  any
			asked, done     time.Duration
			failed, because string
		}{
			{"github", "aster-retail/web", 4182, 1, 39*24*time.Hour + 2*time.Hour, 39*24*time.Hour + time.Hour, "", ""},
			{"github", "aster-retail/payments", 2057, 2, 39*24*time.Hour + 2*time.Hour, 39*24*time.Hour + 90*time.Minute, "", ""},
			{"github", "aster-retail/infra", 961, 1, 39*24*time.Hour + 2*time.Hour, 39*24*time.Hour + 100*time.Minute, "", ""},
			{"codecommit", "orders-export:main", 388, 1, 39*24*time.Hour + time.Hour, 39*24*time.Hour + 50*time.Minute, "", ""},
			{"codecommit", "lambda-image-resize:main", nil, nil, 4 * time.Minute, 0, "", ""},
			{"bitbucket", "LEGACY/warehouse-app", nil, nil, 5 * 24 * time.Hour, 0, "yes", "The server closed the connection after 30 seconds"},
		} {
			var done, failed, because any
			if d.done > 0 {
				done = at(d.done)
			}
			if d.failed != "" {
				failed, because = at(d.asked-time.Minute), d.because
			}
			if _, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {secscan_deepscan_"+d.host+"} VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)"), found{host: d.host}.client(t.ID), d.key, d.host, at(d.asked), done, d.commits, d.found, failed, because); err != nil {
				return err
			}
		}
		return nil
	})
}

// codeHosts are the connections that belong to the scanner alone.
func (w *world) codeHosts(ctx context.Context, db *store.DB, t *store.Tenant) error {
	for _, x := range [][5]string{{"codecommit", "account", prod, "Production repositories", "https://codecommit.eu-west-1.amazonaws.com"}, {"bitbucket", "server", "https://bitbucket.aster.example", "Bitbucket of the warehouse team", "https://bitbucket.aster.example"}} {
		if _, err := db.Pool.Exec(ctx, t.Schema.SQL(`INSERT INTO {platform_connection} (id, tenant_id, platform, scope_type, scope_id, display_name, endpoint_url, credential_ref, capabilities, status, settings, created_at, last_full_sync)
			VALUES ($1,$2,$3,$4,$5,$6,$7,'','{}','active','{"example": true}',$8,$9)`), "con-"+ids.Hash(t.ID, x[0])[:20], t.ID, x[0], x[1], x[2], x[3], x[4], w.start, w.today); err != nil {
			return err
		}
	}
	return nil
}
