package engine

import (
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/deepalgorithms/nhi/internal/catalog"
)

const (
	pass   = "pass"
	fail   = "fail"
	noData = "no_data"
	skip   = "" // the check does not apply; it is not shown at all
)

type result struct {
	rule     *catalog.Rule
	status   string
	severity string
	detail   string // one sentence with the fact that decided it
	evidence map[string]any
}

type verdict struct {
	status, detail, severity string
	evidence                 map[string]any
}

func ok(format string, a ...any) verdict {
	return verdict{status: pass, detail: fmt.Sprintf(format, a...)}
}
func unknown(format string, a ...any) verdict {
	return verdict{status: noData, detail: fmt.Sprintf(format, a...)}
}
func bad(ev map[string]any, format string, a ...any) verdict {
	return verdict{status: fail, detail: fmt.Sprintf(format, a...), evidence: ev}
}
func (v verdict) as(severity string) verdict { v.severity = severity; return v }

var none = verdict{}

// escalation lists the actions that let an identity widen its own rights.
var escalation = map[string][]string{
	"aws":        {"iam:CreatePolicyVersion", "iam:SetDefaultPolicyVersion", "iam:AttachRolePolicy", "iam:AttachUserPolicy", "iam:PutRolePolicy", "iam:PutUserPolicy", "iam:AddUserToGroup", "iam:UpdateAssumeRolePolicy", "iam:CreateAccessKey", "iam:CreateLoginProfile"},
	"entra":      {"RoleManagement.ReadWrite.Directory", "AppRoleAssignment.ReadWrite.All", "Application.ReadWrite.All", "Microsoft.Authorization/roleAssignments/write"},
	"okta":       {"okta.roles.manage", "okta.apps.manage", "okta.apiTokens.manage"},
	"ping":       {"permissions:assign:roles", "p1:update:roleAssignment"},
	"kubernetes": {"escalate:roles", "escalate:clusterroles", "bind:clusterroles", "impersonate:users", "impersonate:serviceaccounts", "create:clusterrolebindings", "create:rolebindings"},
	"jenkins":    {"Overall/RunScripts", "Job/Configure:*"},
	"vault":      {"sudo:sys/*", "update:sys/policies/acl/*", "create:sys/policies/acl/*"},
	"github":     {"organization_administration:write", "administration:write", "members:write"},
	"postgres":   {"CREATEROLE"},
}

var readSecrets = map[string][]string{
	"aws":        {"secretsmanager:GetSecretValue", "ssm:GetParameter"},
	"entra":      {"Microsoft.KeyVault/vaults/secrets/getSecret/action"},
	"kubernetes": {"get:secrets", "list:secrets"},
	"vault":      {"read:secret/data/any"},
	"jenkins":    {"Credentials/View"},
}

// reports says which platforms tell when an identity or a key was last used.
// On the others "never seen" only means that nobody can know.
var reports = map[string]bool{"aws": true, "entra": true, "okta": true, "ping": true, "github": true, "jenkins": true}

func days(from, to time.Time) int { return int(to.Sub(from).Hours() / 24) }

func plural(n int, one, many string) string {
	if n == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", n, many)
}

func ago(d int) string { return plural(d, "day", "days") }

func some(list []string, n int) string {
	if len(list) <= n {
		return strings.Join(list, ", ")
	}
	return fmt.Sprintf("%s and %d more", strings.Join(list[:n], ", "), len(list)-n)
}

func unique(in []string) []string {
	var out []string
	for _, s := range in {
		if !slices.Contains(out, s) {
			out = append(out, s)
		}
	}
	return out
}

func (w *world) checkPrincipal(kind string, p *principal) verdict {
	if p.locked && slices.Contains([]string{"admin", "wildcard", "escalate", "pass_role", "all_secrets", "unused_rights", "inactive"}, kind) {
		return ok("A policy denies it everything")
	}
	switch kind {
	case "admin":
		if len(p.admin) > 0 {
			return bad(map[string]any{"comes_from": unique(p.admin)}, "Administrator through %s", some(unique(p.admin), 2))
		}
		return ok("None of its %s is an administrator right", plural(len(p.grants), "permission", "permissions"))
	case "wildcard":
		if len(p.admin) > 0 {
			return none // said once, by the administrator check
		}
		var what, where []string
		for _, g := range p.grants {
			if g.Effect != "allow" || !g.everywhere() {
				continue
			}
			for _, a := range g.Actions {
				if a == "*" || strings.HasSuffix(a, ":*") || strings.HasPrefix(a, "*:") || strings.HasPrefix(a, "NotAction:") || a == "ALL" {
					what, where = append(what, a), append(where, g.Ref)
				}
			}
		}
		if len(what) > 0 {
			return bad(map[string]any{"actions": unique(what), "written_in": unique(where)}, "%s on everything, in %s", some(unique(what), 3), some(unique(where), 2))
		}
		return ok("No permission allows all actions on all resources")
	case "escalate":
		if len(p.admin) > 0 {
			return none
		}
		var what, where []string
		for _, a := range escalation[p.Platform] {
			g := p.grantFor(a, false)
			if g == nil {
				continue
			}
			what, where = append(what, a), append(where, g.Ref)
		}
		if len(what) > 0 {
			return bad(map[string]any{"actions": what, "written_in": unique(where)}, "%s, in %s", some(what, 3), some(unique(where), 2))
		}
		return ok("It cannot change roles, policies or bindings")
	case "pass_role":
		return w.checkPassRole(p)
	case "person_no_mfa":
		v, okv := p.Facts["mfa"].(bool)
		if !p.Enabled {
			return none
		}
		if !okv {
			return unknown("The directory does not say whether a second step is set up")
		}
		if v {
			return ok("A second step is set up")
		}
		if len(p.admin) > 0 || p.Privileged {
			return bad(nil, "No second step, and administrator rights").as("critical")
		}
		return bad(nil, "No second step is set up")
	case "person_inactive":
		since := p.FirstSeen
		if p.Created != nil {
			since = *p.Created
		}
		switch {
		case !p.Enabled:
			return none
		case p.Active != nil && days(*p.Active, w.now) >= 90:
			return bad(map[string]any{"last_active_at": p.Active}, "Last signed in %s ago", ago(days(*p.Active, w.now)))
		case p.Active != nil:
			return ok("Signed in %s ago", ago(days(*p.Active, w.now)))
		case days(since, w.now) >= 90:
			return bad(map[string]any{"created_at": since}, "Never signed in since the account was made %s ago", ago(days(since, w.now)))
		}
		return ok("The account is new")
	case "person_admin":
		if !p.Enabled {
			return none
		}
		if len(p.admin) > 0 {
			return bad(map[string]any{"comes_from": unique(p.admin)}, "Administrator all the time through %s", some(unique(p.admin), 2))
		}
		return ok("Not an administrator, or only when it is asked for")
	case "all_secrets":
		if len(p.admin) > 0 {
			return none
		}
		for _, a := range readSecrets[p.Platform] {
			if g := p.grantFor(a, true); g != nil {
				return bad(map[string]any{"action": a, "written_in": []string{g.Ref}}, "%s on every secret, in %s", a, g.Ref)
			}
		}
		return ok("It cannot read all secrets")
	case "unused_rights":
		if len(p.grants) == 0 {
			return none
		}
		if p.Active == nil || days(*p.Active, w.now) >= 90 {
			return none // the inactivity check says it already
		}
		known, unused := 0, []string{}
		for _, g := range p.grants {
			if g.Effect != "allow" {
				continue
			}
			if g.Used != nil {
				known++
				if days(*g.Used, w.now) >= 90 {
					unused = append(unused, g.Ref)
				}
			} else if days(p.FirstSeen, w.now) >= 90 || p.Created != nil && days(*p.Created, w.now) >= 90 {
				unused = append(unused, g.Ref)
			}
		}
		if known == 0 {
			return unknown("This platform did not report when the rights were used")
		}
		if len(unused) > 0 {
			return bad(map[string]any{"rights": unique(unused)}, "Not used: %s", some(unique(unused), 3))
		}
		return ok("All of its rights were used in the last 90 days")
	case "two_keys":
		var active []string
		for _, k := range p.keys {
			if k.Status == "active" && k.LongLived != nil && *k.LongLived {
				active = append(active, k.Name)
			}
		}
		if len(active) > 1 {
			return bad(map[string]any{"keys": active}, "%d keys work at the same time: %s", len(active), some(active, 3))
		}
		return ok("%s", map[bool]string{true: "One active key", false: "No long-lived key"}[len(active) == 1])
	case "unknown_outside", "open_trust", "wildcard_federation", "no_external_id":
		return w.checkTrust(kind, p)
	case "shared":
		var apps []string
		for _, b := range p.usedBy {
			if b.Workload != nil {
				apps = append(apps, name(b))
			}
		}
		apps = unique(apps)
		if len(apps) >= 4 {
			return bad(map[string]any{"applications": apps}, "Used by %d applications: %s", len(apps), some(apps, 3))
		}
		return ok("Used by %s", plural(len(apps), "application", "applications"))
	case "any_network":
		for _, b := range p.usedBy {
			if b.Network != nil {
				if strings.HasSuffix(*b.Network, "/0") {
					return bad(map[string]any{"network": *b.Network}, "It accepts connections from %s", *b.Network)
				}
				return ok("Limited to %s", *b.Network)
			}
		}
		if v, okv := p.Facts["network_limited"].(bool); okv {
			if v {
				return ok("Limited to known networks")
			}
			return bad(nil, "No network limit is set")
		}
		return unknown("The platform did not report network limits")
	case "no_owner":
		if p.OwnerTeam == nil && p.OwnerContact == nil {
			return bad(nil, "No team or contact is set, here or as a tag")
		}
		if p.OwnerTeam != nil {
			return ok("Owned by %s", *p.OwnerTeam)
		}
		return ok("Owned by %s", *p.OwnerContact)
	case "owner_left":
		if p.OwnerContact == nil {
			return none
		}
		if mail := strings.ToLower(*p.OwnerContact); w.gonePeople[mail] && w.people[mail] == nil {
			return bad(map[string]any{"contact": *p.OwnerContact}, "%s has no active account any more", *p.OwnerContact)
		}
		return ok("%s is the contact", *p.OwnerContact)
	case "inactive":
		if !p.Enabled {
			return none
		}
		severity := "medium"
		if len(p.admin) > 0 || p.Privileged {
			severity = "high"
		}
		since := p.FirstSeen
		if p.Created != nil {
			since = *p.Created
		}
		switch {
		case p.Active != nil && days(*p.Active, w.now) >= 90:
			return bad(map[string]any{"last_active_at": p.Active}, "Last active %s ago", ago(days(*p.Active, w.now))).as(severity)
		case p.Active != nil:
			return ok("Active %s ago", ago(days(*p.Active, w.now)))
		case !reports[p.Platform]:
			return unknown("This platform does not report activity")
		case days(since, w.now) >= 90:
			return bad(map[string]any{"created_at": since}, "Never used since it was created %s ago", ago(days(since, w.now))).as(severity)
		}
		return ok("Created %s ago and not used yet", ago(days(since, w.now)))
	case "disabled_with_keys":
		if p.Enabled {
			return none
		}
		var active []string
		for _, k := range p.keys {
			if k.Status == "active" && (k.Expires == nil || k.Expires.After(w.now)) {
				active = append(active, k.Name)
			}
		}
		if len(active) > 0 {
			return bad(map[string]any{"credentials": active}, "%s still active: %s", plural(len(active), "credential", "credentials"), some(active, 3))
		}
		return ok("None of its credentials is active")
	case "default_account":
		if p.Name != "default" {
			return none
		}
		if len(p.grants) > 0 || len(p.admin) > 0 {
			var where []string
			for _, h := range p.roles {
				where = append(where, h.role.Name)
			}
			return bad(map[string]any{"roles": unique(where)}, "It holds %s", some(unique(where), 3))
		}
		return ok("It holds no rights")
	case "automount":
		v, okv := p.Facts["automount_token"].(bool)
		if !okv {
			return unknown("The cluster did not report this setting")
		}
		if v && len(p.grants) == 0 {
			return bad(nil, "Its pods get a token although the account has no rights in the cluster")
		}
		return ok("%s", map[bool]string{true: "The token is used", false: "No token is mounted"}[v])
	case "metadata_v1":
		if p.Type != "aws_ec2_instance" {
			return none
		}
		v, okv := p.Facts["imds_v2_required"].(bool)
		if !okv {
			return unknown("The instance did not report its metadata options")
		}
		if !v {
			return bad(map[string]any{"http_tokens": "optional"}, "HttpTokens is optional")
		}
		return ok("Session tokens are required")
	case "any_tenant":
		v, _ := p.Facts["sign_in_audience"].(string)
		if v == "" {
			return unknown("The sign-in audience is not known")
		}
		if v != "AzureADMyOrg" {
			return bad(map[string]any{"sign_in_audience": v}, "Sign-in audience is %s", v)
		}
		return ok("Only accounts of your own tenant")
	case "no_auth":
		v, okv := p.Facts["auth_plugins"].([]any)
		if !okv {
			return unknown("The plugins of the service are not known")
		}
		if len(v) == 0 {
			return bad(nil, "No authentication plugin on the service or its routes")
		}
		return ok("Callers sign in with %v", v[0])
	case "guest_user":
		if p.Name != "guest" {
			return none
		}
		if p.Enabled {
			return bad(nil, "The user guest can sign in")
		}
		return ok("The user guest cannot sign in")
	}
	return none
}

// createCompute are the actions that start something which can carry a role.
var createCompute = []string{"lambda:CreateFunction", "lambda:UpdateFunctionConfiguration", "ec2:RunInstances", "autoscaling:CreateAutoScalingGroup", "ecs:RunTask", "ecs:CreateService", "codebuild:CreateProject", "cloudformation:CreateStack"}

// computeServices may be named in the trust policy of a role.
var computeServices = []string{"lambda.amazonaws.com", "ec2.amazonaws.com", "ecs-tasks.amazonaws.com", "codebuild.amazonaws.com", "cloudformation.amazonaws.com"}

// checkPassRole looks for the way from one role to a stronger one: hand it to
// a task or a function, and run code there.
func (w *world) checkPassRole(p *principal) verdict {
	if len(p.admin) > 0 {
		return none
	}
	g := p.grantFor("iam:PassRole", true)
	if g == nil {
		if p.grantFor("iam:PassRole", false) != nil {
			return ok("It passes only the roles that are named")
		}
		return ok("It cannot pass roles")
	}
	ev := map[string]any{"written_in": []string{g.Ref}}
	var create, from, strong []string
	for _, a := range createCompute {
		if g := p.grantFor(a, false); g != nil {
			create, from = append(create, a), append(from, g.Ref)
		}
	}
	mine, others, kept := rank(p), 0, 0
	for _, o := range w.principals {
		if o.Conn != p.Conn || o.Type != "aws_iam_role" || o.ID == p.ID {
			continue
		}
		services, known := o.Facts["trusted_services"].([]any)
		if known && !slices.ContainsFunc(services, func(s any) bool { n, _ := s.(string); return slices.Contains(computeServices, n) }) {
			others++ // no task or function can take it
			continue
		}
		if !known && !slices.ContainsFunc(o.usedBy, func(b *binding) bool { return b.app != nil && b.app.Platform == "aws" }) {
			continue // nobody said whether compute may take it, so nothing is claimed
		}
		if r := rank(o); r > mine {
			if p.denied("iam:PassRole", o.Native) {
				kept++
				continue
			}
			strong = append(strong, fmt.Sprintf("%d%s", 9-r, o.Name))
		}
	}
	sort.Strings(strong) // the strongest first
	for i := range strong {
		strong[i] = strong[i][1:]
	}
	if kept > 0 && len(strong) == 0 {
		return ok("A policy denies handing on the %s stronger than itself", plural(kept, "role that is", "roles that are"))
	}
	if others > 0 {
		ev["not_usable"] = others
	}
	if len(strong) > 0 {
		ev["stronger"] = strong
	}
	if len(create) == 0 {
		return bad(ev, "iam:PassRole on every role, in %s", g.Ref).as("high")
	}
	ev["create"], ev["create_in"] = create, unique(from)
	return bad(ev, "iam:PassRole on every role, and it can create compute")
}

// rank says roughly how much somebody may do.
func rank(p *principal) int {
	if p.locked {
		return 0
	}
	if len(p.admin) > 0 || p.Privileged {
		return 3
	}
	for _, a := range escalation[p.Platform] {
		if p.grantFor(a, false) != nil {
			return 2
		}
	}
	for _, g := range p.grants {
		if g.Effect == "allow" && g.everywhere() && slices.ContainsFunc(g.Actions, func(a string) bool { return strings.HasSuffix(a, ":*") }) {
			return 1
		}
	}
	return 0
}

func name(b *binding) string {
	if b.app != nil {
		return b.app.Name
	}
	if b.Workload != nil {
		return *b.Workload
	}
	return ""
}

func (w *world) checkTrust(kind string, p *principal) verdict {
	outside := 0
	var hits []string
	for _, b := range p.usedBy {
		account, _ := b.Trust["account"].(string)
		conditions, _ := b.Trust["conditions"].(bool)
		if account != "" && account != "*" && w.scopes[p.Platform+"/"+account] != "own" {
			outside++
		}
		switch kind {
		case "open_trust":
			if (account == "*" || b.Subject != nil && (*b.Subject == "*" || *b.Subject == "system:anonymous" || *b.Subject == "system:unauthenticated")) && !conditions {
				hits = append(hits, "everyone")
			}
		case "unknown_outside":
			if account != "" && account != "*" && w.scopes[p.Platform+"/"+account] == "" {
				hits = append(hits, account)
			}
		case "no_external_id":
			t := w.scopes[p.Platform+"/"+account]
			if id, _ := b.Trust["external_id"].(bool); (t == "vendor" || t == "external") && !id {
				hits = append(hits, account)
			}
		case "wildcard_federation":
			if b.Issuer != nil && b.Subject != nil && b.Wildcard {
				hits = append(hits, *b.Subject)
			}
		}
	}
	hits = unique(hits)
	switch kind {
	case "open_trust":
		if len(hits) > 0 {
			return bad(nil, "The trust policy names nobody, so everyone may use it")
		}
		return ok("Its trust policies name who may use it")
	case "unknown_outside":
		if len(hits) > 0 {
			return bad(map[string]any{"accounts": hits}, "Trusts %s, which is not on your list", some(hits, 3))
		}
		if outside > 0 {
			return ok("All %s are on your list", plural(outside, "outside account", "outside accounts"))
		}
		return ok("No outside account is trusted")
	case "no_external_id":
		if outside == 0 {
			return none
		}
		if len(hits) > 0 {
			return bad(map[string]any{"accounts": hits}, "%s can sign in without an external ID", some(hits, 3))
		}
		return ok("Partners have to send the external ID")
	}
	if len(hits) > 0 {
		return bad(map[string]any{"subjects": hits}, "Accepts %s", some(hits, 3))
	}
	return ok("No subject holds a wildcard")
}

// fixed credentials have no value that could be rotated or leak.
var fixed = map[string]bool{"aws_sts_session": true, "aws_oidc_provider": true, "aws_saml_provider": true, "entra_federated_credential": true}

func (w *world) checkCredential(kind string, c *credential) verdict {
	active := c.Status == "active"
	since := c.FirstSeen
	if c.Created != nil {
		since = *c.Created
	}
	switch kind {
	case "rotation":
		if !active || fixed[c.Type] {
			return none
		}
		from := c.Rotated
		if from == nil {
			from = c.Created
		}
		if from == nil {
			return unknown("The platform does not say how old it is")
		}
		d := days(*from, w.now)
		if d <= 90 {
			return ok("%s old", ago(d))
		}
		v := bad(map[string]any{"rotated_at": from, "age_days": d}, "%s old", ago(d))
		if d > 365 {
			return v.as("high")
		}
		return v
	case "no_expiry":
		if !active || fixed[c.Type] {
			return none
		}
		if c.Expires != nil {
			return ok("Ends on %s", c.Expires.Format("2 January 2006"))
		}
		if c.LongLived != nil && !*c.LongLived {
			return ok("Short-lived")
		}
		return bad(nil, "No end date is set")
	case "expiring", "expired":
		if c.Expires == nil {
			return none
		}
		left := int(math.Ceil(c.Expires.Sub(w.now).Hours() / 24))
		if auto, _ := c.Facts["auto_renew"].(bool); auto && left > 0 {
			return ok("Renews itself, next on %s", c.Expires.Format("2 January 2006"))
		}
		if kind == "expired" {
			if left <= 0 {
				return bad(map[string]any{"expires_at": c.Expires}, "Ended on %s", c.Expires.Format("2 January 2006"))
			}
			return ok("Ends on %s", c.Expires.Format("2 January 2006"))
		}
		if left <= 0 {
			return none
		}
		if left <= 30 {
			v := bad(map[string]any{"expires_at": c.Expires, "days_left": left}, "Ends in %s", ago(left))
			if left <= 7 {
				return v.as("medium")
			}
			return v
		}
		return ok("%s left", ago(left))
	case "unused_credential":
		if !active || fixed[c.Type] || c.Expires != nil && c.Expires.Before(w.now) {
			return none
		}
		switch {
		case c.Used != nil && days(*c.Used, w.now) >= 90:
			return bad(map[string]any{"last_used_at": c.Used}, "Last used %s ago", ago(days(*c.Used, w.now)))
		case c.Used != nil:
			return ok("Used %s ago", ago(days(*c.Used, w.now)))
		case !reports[c.Platform]:
			return unknown("This platform does not report when it is used")
		case days(since, w.now) >= 90:
			return bad(map[string]any{"created_at": since}, "Never used since it was created %s ago", ago(days(since, w.now)))
		}
		return ok("Created %s ago and not used yet", ago(days(since, w.now)))
	case "leaked":
		if fixed[c.Type] {
			return none
		}
		if len(c.leaks) > 0 {
			var where, idsOf []string
			for _, l := range c.leaks {
				at := l.File
				if l.Line != nil {
					at = fmt.Sprintf("%s:%d", l.File, *l.Line)
				}
				where, idsOf = append(where, l.Repo+" "+at), append(idsOf, l.ID)
			}
			return bad(map[string]any{"places": where, "secret_findings": idsOf}, "Found in %s", some(where, 1))
		}
		if c.Exposed {
			return bad(nil, "Marked as exposed by a scanner")
		}
		if c.Fingerprint == nil {
			return unknown("No fingerprint to compare with your code")
		}
		return ok("Not found in any scanned repository")
	case "plaintext":
		if fixed[c.Type] {
			return none
		}
		if c.Plaintext {
			at := c.Store
			if c.Path != nil {
				at = *c.Path
			}
			return bad(map[string]any{"kept_in": at}, "Readable in %s", at)
		}
		return ok("Kept in %s", strings.ReplaceAll(c.Store, "_", " "))
	case "personal_token":
		mail, _ := c.Facts["person"].(string)
		if mail != "" {
			return bad(map[string]any{"person": mail}, "It is a token of %s", mail)
		}
		if c.owner != nil && c.owner.Class == "human" {
			return bad(map[string]any{"person": c.owner.Name}, "It is a token of %s", c.owner.Name)
		}
		return ok("It belongs to a service")
	case "classic_token":
		if c.Type == "github_pat_classic" {
			return bad(nil, "It is a classic token")
		}
		return ok("It is a fine-grained token")
	case "weak_password_hash":
		v, _ := c.Facts["password_hash"].(string)
		switch v {
		case "":
			return unknown("The hash method is not known")
		case "md5":
			return bad(nil, "The hash is MD5")
		}
		return ok("The hash is %s", v)
	case "root_token":
		list, _ := c.Facts["policies"].([]any)
		for _, p := range list {
			if p == "root" {
				return bad(nil, "Its policy is root")
			}
		}
		return none
	}
	return none
}

func (w *world) checkResource(kind string, r *resource) verdict {
	if kind != "public_sensitive" || r.Sensitivity != "confidential" && r.Sensitivity != "restricted" {
		return none
	}
	if r.Public {
		return bad(map[string]any{"sensitivity": r.Sensitivity}, "%s data, open to the internet", strings.ToUpper(r.Sensitivity[:1])+r.Sensitivity[1:])
	}
	return ok("Not open to the internet")
}

// subject is anything that is checked, in one shape.
type subject struct {
	table, conn, platform, typ, id, native, name, nativeType string
	nhi                                                      bool
	p                                                        *principal
	c                                                        *credential
	r                                                        *resource
	own                                                      []result
	inherited                                                []inheritedResult
	affected                                                 []ref // who else is hit when this one fails
}

type ref struct {
	Type     string `json:"type"`
	ID       string `json:"id"`
	Name     string `json:"name"`
	Platform string `json:"platform"`
}

type inheritedResult struct {
	result
	from *subject
}

// evaluate runs every check that is switched on.
func (w *world) evaluate(enabled map[string]bool) []*subject {
	rules := map[string][]*catalog.Rule{}
	for i := range catalog.Rules {
		r := &catalog.Rules[i]
		if enabled[r.ID] {
			for _, t := range r.Types {
				rules[r.Platform+"/"+t] = append(rules[r.Platform+"/"+t], r)
			}
		}
	}
	var all []*subject
	byID := map[string]*subject{}
	for _, p := range w.principals {
		if t := p.subjectType(); t != "" && p.Class != "human" {
			all = append(all, &subject{table: "principal", conn: p.Conn, platform: p.Platform, typ: t, id: p.ID, native: p.Native, name: p.Name, nativeType: p.Type, nhi: true, p: p})
		}
	}
	// People are looked at too, but get no score: the score is about machines.
	for _, p := range w.principals {
		if p.Class == "human" && p.subjectType() == "person" {
			all = append(all, &subject{table: "principal", conn: p.Conn, platform: p.Platform, typ: "person", id: p.ID, native: p.Native, name: p.Name, nativeType: p.Type, p: p})
		}
	}
	for _, c := range w.credentials {
		if t := catalog.TypeOf(c.Platform, c.Type); t != "" {
			all = append(all, &subject{table: "credential", conn: c.Conn, platform: c.Platform, typ: t, id: c.ID, native: c.Native, name: c.Name, nativeType: c.Type, nhi: true, c: c})
		}
	}
	for _, r := range w.resources {
		all = append(all, &subject{table: "resource", conn: r.Conn, platform: r.Platform, typ: "resource", id: r.ID, native: r.Native, name: r.Name, nativeType: r.Type, r: r})
	}
	sort.Slice(all, func(i, j int) bool { return all[i].id < all[j].id })
	for _, s := range all {
		byID[s.id] = s
		for _, r := range rules[s.platform+"/"+s.typ] {
			var v verdict
			switch s.table {
			case "principal":
				v = w.checkPrincipal(r.Kind, s.p)
			case "credential":
				v = w.checkCredential(r.Kind, s.c)
			default:
				v = w.checkResource(r.Kind, s.r)
			}
			if v.status == skip {
				continue
			}
			if v.severity == "" {
				v.severity = r.Severity
			}
			s.own = append(s.own, result{r, v.status, v.severity, v.detail, v.evidence})
		}
	}
	// An application acts through its role, so what is wrong with the role is
	// wrong with the application too. The finding stays with the role.
	seen := map[string]bool{}
	for _, b := range w.bindings {
		from := byID[b.Principal]
		if b.app == nil || from == nil {
			continue
		}
		to := byID[b.app.ID]
		if to == nil || seen[from.id+to.id] {
			continue
		}
		seen[from.id+to.id] = true
		from.affected = append(from.affected, ref{to.typ, to.id, to.name, to.platform})
		for _, r := range from.own {
			if p := catalog.PillarOf(r.rule.Category); p == "access" || p == "trust" {
				to.inherited = append(to.inherited, inheritedResult{r, from})
			}
		}
	}
	for _, s := range all {
		if s.c != nil && s.c.owner != nil {
			if o := byID[s.c.owner.ID]; o != nil {
				s.affected = append(s.affected, ref{o.typ, o.id, o.name, o.platform})
				s.affected = append(s.affected, o.affected...)
			}
		}
		sort.Slice(s.inherited, func(i, j int) bool {
			if s.inherited[i].rule.ID != s.inherited[j].rule.ID {
				return s.inherited[i].rule.ID < s.inherited[j].rule.ID
			}
			return s.inherited[i].from.id < s.inherited[j].from.id
		})
	}
	return all
}
