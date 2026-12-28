package engine

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/deepalgorithms/nhi/internal/catalog"
)

// words are the three texts of a finding. One line is one item:
//
//	wrong  "LABEL: what was seen"      the label is shown in grey
//	why    "Tag: what it can lead to"  the tag is shown in colour
//	fix    one action per line, and a last line that starts with "Where:"
//
// `code` stands in backticks and **names** in double stars.
type words struct{ title, wrong, why, fix string }

// says finishes the sentence that starts with the name of the thing.
var says = map[string]string{
	"admin": "holds administrator rights", "wildcard": "can do everything in a service", "escalate": "can give itself more rights", "pass_role": "can hand stronger roles to compute", "all_secrets": "can read every secret",
	"unused_rights": "holds rights it has not used for 90 days", "rotation": "was not rotated for more than 90 days", "no_expiry": "never expires", "expiring": "expires within 30 days", "expired": "has expired and is still there",
	"unused_credential": "was not used for 90 days", "leaked": "is in source code", "plaintext": "is kept in plain text", "two_keys": "has more than one active key", "personal_token": "belongs to a person, not to a service",
	"unknown_outside": "trusts an unknown outside account", "open_trust": "can be used by anyone", "wildcard_federation": "trusts more sign-ins than it should", "no_external_id": "is open to a partner without an external ID",
	"public_sensitive": "is sensitive and open to the internet", "shared": "is shared by several applications", "any_network": "works from any network", "no_owner": "has no owner", "inactive": "was not used for 90 days",
	"disabled_with_keys": "is switched off, but its keys still work", "owner_left": "belongs to somebody who has left", "default_account": "is a default account with extra rights", "automount": "gets a token it does not need",
	"metadata_v1": "allows the old metadata service", "any_tenant": "accepts sign-ins from every company", "no_auth": "can be called without a sign-in", "classic_token": "is a classic token", "weak_password_hash": "has a weak password hash",
	"guest_user": "is the default guest user, and active", "root_token": "is an active root token",
	"person_no_mfa": "signs in with a password only", "person_inactive": "has not signed in for 90 days", "person_admin": "is an administrator all the time",
}

func code(s string) string { return "`" + strings.ReplaceAll(s, "`", "") + "`" }
func bold(s string) string { return "**" + strings.ReplaceAll(s, "**", "") + "**" }

func each1(list []string, f func(string) string, most int) string {
	out := []string{}
	for i, s := range list {
		if i == most {
			out = append(out, fmt.Sprintf("and %d more", len(list)-most))
			break
		}
		out = append(out, f(s))
	}
	return strings.Join(out, ", ")
}
func codes(list []string) string { return each1(list, code, 8) }
func bolds(list []string) string { return each1(list, bold, 6) }

func texts(ev map[string]any, key string) []string { v, _ := ev[key].([]string); return v }
func text(ev map[string]any, key string) string    { v, _ := ev[key].(string); return v }

// tell writes down one failed control for the person who has to fix it.
func (w *world) tell(s *subject, c result) words {
	var wrong, why, fix []string
	say := func(label, format string, a ...any) { wrong = append(wrong, label+": "+fmt.Sprintf(format, a...)) }
	because := func(tag, format string, a ...any) { why = append(why, tag+": "+fmt.Sprintf(format, a...)) }
	do := func(format string, a ...any) { fix = append(fix, fmt.Sprintf(format, a...)) }
	ev, actions, in := c.evidence, texts(c.evidence, "actions"), texts(c.evidence, "written_in")
	holder := s.name // whoever acts with a credential
	if s.c != nil && s.c.owner != nil {
		holder = s.c.owner.Name
	}
	admin := s.p != nil && len(s.p.admin) > 0 || s.c != nil && s.c.owner != nil && len(s.c.owner.admin) > 0

	switch c.rule.Kind {
	case "admin":
		from := texts(ev, "comes_from")
		say("Granted by", "%s", bolds(from))
		say("Reach", "Every action on everything in %s", bold(w.connName(s)))
		if s.p != nil && s.p.Active != nil {
			say("Last used", "%s", w.since(*s.p.Active))
		}
		because("Escalation", "Whoever gets hold of one of its credentials controls all of %s.", w.connName(s))
		because("Logs", "An administrator can also switch off the logs that would show what happened.")
		do("Look at what it used in the last 90 days. Its Activity tab lists every action.")
		do("Create a role with only those rights, and give it to %s.", bold(s.name))
		do("Take away %s.", bolds(from))
	case "wildcard":
		say("Allowed", "%s on `*`", codes(actions))
		say("Granted by", "%s", bolds(in))
		because("Access", "A mistake or a leak reaches every object of the service, not only the ones it works with.")
		because("Future", "`*` also covers everything that is created later.")
		do("Replace %s with the actions it has used.", codes(actions))
		do("Name the resources it needs, instead of `*`.")
		do("Watch for denied calls for a week, and add back only what is missing.")
	case "escalate":
		say("Can change", "%s", codes(actions))
		say("Granted by", "%s", bolds(in))
		say("On", "Roles, policies or bindings, its own included")
		because("Escalation", "It can make itself an administrator in one step, and nobody has to approve that.")
		because("Access", "Whoever controls %s gets the same way in.", bold(s.name))
		do("Take %s out of %s.", codes(actions), bolds(in))
		do("Move changes to roles and policies to your deployment pipeline.")
	case "pass_role":
		strong := texts(ev, "stronger")
		say("Pass any role", "%s on `*`, from %s", code("iam:PassRole"), bolds(in))
		if len(strong) > 0 {
			say("Stronger roles", "Can hand %s with more rights to compute: %s", plural(len(strong), "role", "roles"), bolds(strong))
		}
		if len(texts(ev, "create")) > 0 {
			say("Create compute", "%s", codes(texts(ev, "create")))
			say("Granted by", "%s", bolds(texts(ev, "create_in")))
		}
		if n, _ := ev["not_usable"].(int); n > 0 {
			say("Not usable", "%s: their trust policy does not trust a compute service", plural(n, "other role", "other roles"))
		}
		first := "a stronger role"
		if len(strong) > 0 {
			first = bold(strong[0])
		}
		if len(texts(ev, "create")) > 0 {
			because("Escalation", "It can start a task or function with %s and run its own code there: a direct path to more rights than it has.", first)
		} else {
			because("Escalation", "With one more right, to create compute, it could run its own code as %s.", first)
		}
		because("Access", "Whoever controls the code on that compute gets the rights of the passed role.")
		because("Future", "`*` also covers any powerful role created later.")
		do("Allow %s only on the exact role ARNs it must pass, not `*`.", code("iam:PassRole"))
		if len(strong) > 0 {
			do("Leave %s out of that list, or change their trust so that compute cannot use them.", bolds(strong))
		}
		if len(texts(ev, "create")) > 0 {
			do("Remove the rights to create compute that it does not need, or move deployments to a separate pipeline role.")
		}
	case "all_secrets":
		say("Allowed", "%s on every secret", code(text(ev, "action")))
		say("Granted by", "%s", bolds(in))
		because("Data", "One leaked credential opens every other system whose password is stored there.")
		because("Future", "Secrets that are added later are readable too.")
		do("List the secrets it reads. Its Activity tab shows them.")
		do("Allow %s only for those, by name.", code(text(ev, "action")))
	case "unused_rights":
		rights := texts(ev, "rights")
		say("Not used", "%s", bolds(rights))
		say("For", "90 days or more, although the identity is active")
		because("Access", "Unused rights help nobody except an attacker.")
		do("Show the list to the owner, and ask what is still needed.")
		do("Remove %s. Keep a copy for a week in case something breaks.", bolds(rights))
	case "rotation":
		say("Age", "%s old, the limit is 90 days", ago(num(ev["age_days"])))
		w.heldBy(s, say)
		because("Access", "The older a secret is, the more copies of it exist: in old laptops, tickets and backups.")
	case "no_expiry":
		say("End date", "None is set")
		w.heldBy(s, say)
		because("Future", "A forgotten copy still opens the door years later.")
	case "expiring":
		say("Ends", "In %s, on %s", ago(num(ev["days_left"])), s.c.Expires.Format("2 January 2006"))
		w.heldBy(s, say)
		because("Outage", "What uses it stops working on that day.")
	case "expired":
		say("Ended", "On %s", s.c.Expires.Format("2 January 2006"))
		w.heldBy(s, say)
		because("Future", "It hides the credentials that matter, and somebody may simply extend it.")
	case "unused_credential":
		say("Last used", "%s", strings.TrimPrefix(c.detail, "Last used "))
		w.heldBy(s, say)
		because("Access", "It still works. If it leaked, nobody would notice.")
	case "leaked":
		for i, at := range texts(ev, "places") {
			if i == 4 {
				say("More", "%d more places", len(texts(ev, "places"))-4)
				break
			}
			say("Found in", "%s", code(at))
		}
		if len(texts(ev, "places")) == 0 {
			say("Found by", "Your secret scanner")
		}
		w.heldBy(s, say)
		because("Access", "Everyone who can read the repository, now or later, can use it.")
		because("Future", "Deleting the line is not enough: the value stays in the history of the code.")
	case "plaintext":
		say("Readable in", "%s", code(strings.ReplaceAll(text(ev, "kept_in"), "_", " ")))
		w.heldBy(s, say)
		because("Access", "Anyone who can see the configuration can copy it.")
		because("Logs", "Nothing records who has read it.")
	case "two_keys":
		say("Active keys", "%s", codes(texts(ev, "keys")))
		because("Access", "A second key often stays behind after a rotation, and nobody remembers it.")
	case "personal_token":
		say("Belongs to", "%s", bold(text(ev, "person")))
		because("Access", "It carries all of that person's rights.")
		because("Outage", "The application stops working on the day they leave.")
	case "unknown_outside":
		say("Trusts", "%s", codes(texts(ev, "accounts")))
		say("Known", "Not on your list of trusted accounts")
		because("Access", "You cannot say who is on the other side, and they can act as %s.", bold(s.name))
	case "no_external_id":
		say("Trusts", "%s", codes(texts(ev, "accounts")))
		say("Missing", "The external ID in the trust policy")
		because("Access", "Another customer of that partner could ask it to use your role.")
	case "open_trust":
		say("Trusts", "`*`, which is everyone")
		say("Condition", "None")
		because("Access", "Any account in the world can take it over.")
	case "wildcard_federation":
		say("Accepts", "%s", codes(texts(ev, "subjects")))
		because("Access", "Every project that fits the pattern can sign in as %s, also ones you never meant.", bold(s.name))
		because("Future", "A new project with a fitting name gets in by itself.")
	case "public_sensitive":
		say("Data", "%s", strings.ToUpper(text(ev, "sensitivity")[:1])+text(ev, "sensitivity")[1:])
		say("Open to", "Everyone on the internet")
		because("Data", "Anyone who finds the address can read it, and nobody will notice.")
	case "shared":
		say("Used by", "%s", bolds(texts(ev, "applications")))
		because("Logs", "You cannot tell which of them did something.")
		because("Access", "Each application has the rights of all of them.")
	case "any_network":
		if n := text(ev, "network"); n != "" {
			say("Accepts", "%s", code(n))
		} else {
			say("Network", "No limit is set")
		}
		because("Access", "A stolen copy works from anywhere.")
	case "no_owner":
		say("Owner", "No team or contact is set, here or as a tag")
		because("Response", "Nobody will react when something is wrong with it.")
	case "owner_left":
		say("Owner", "%s has no active account any more", bold(text(ev, "contact")))
		because("Response", "Alerts about it go to nobody.")
	case "inactive":
		say("Last used", "%s", strings.TrimPrefix(c.detail, "Last active "))
		say("State", "Still switched on")
		because("Access", "Forgotten identities are the easiest way in: nobody watches them.")
		if admin {
			because("Escalation", "It holds administrator rights, so one old credential is enough.")
		}
	case "disabled_with_keys":
		say("State", "The identity is switched off")
		say("Still active", "%s", codes(texts(ev, "credentials")))
		because("Future", "Switching it on again, by mistake or on purpose, brings all of them back.")
	case "default_account":
		say("Holds", "%s", bolds(texts(ev, "roles")))
		say("Used by", "Every pod in the namespace that names no account")
		because("Access", "A new or attacked pod has these rights without anyone deciding so.")
	case "automount":
		say("Setting", "%s", code("automountServiceAccountToken: true"))
		say("Rights", "None in the cluster, so the token has no use")
		because("Access", "Anyone who breaks into the pod can use the token.")
		do("Set `automountServiceAccountToken` to `false` on the account.")
		do("Restart its pods, so that the token goes away.")
	case "metadata_v1":
		say("Setting", "%s is %s", code("HttpTokens"), code("optional"))
		because("Access", "A bug in a web application is enough to read the credentials of the role.")
		do("Check that the software on it uses a current AWS SDK. Old ones cannot ask for a session token.")
		do("Set `HttpTokens` to `required` on the instance.")
	case "any_tenant":
		say("Sign-in audience", "%s", code(text(ev, "sign_in_audience")))
		because("Access", "Strangers can sign in to an internal application.")
		do("Set the sign-in audience to accounts of your own tenant only.")
		do("Look for accounts of other tenants that have signed in before, and remove them.")
	case "no_auth":
		say("Plugins", "No authentication on the service or its routes")
		because("Access", "Everyone who reaches the gateway can call it.")
		do("Give every caller its own consumer and key.")
		do("Add an authentication plugin to the service: key, JWT or OAuth2.")
		do("Watch for refused calls for a day.")
	case "person_no_mfa":
		say("Second step", "Not set up")
		if len(s.p.admin) > 0 {
			say("Rights", "Administrator through %s", bolds(unique(s.p.admin)))
		}
		because("Access", "A stolen or guessed password is all it takes to sign in as %s.", bold(s.name))
		if len(s.p.admin) > 0 {
			because("Escalation", "This person is an administrator, so that password opens everything.")
		}
	case "person_inactive":
		say("Last sign-in", "%s", strings.TrimPrefix(c.detail, "Last signed in "))
		say("State", "The account is still switched on")
		because("Access", "Nobody would notice if somebody else used it.")
	case "person_admin":
		say("Administrator through", "%s", bolds(texts(ev, "comes_from")))
		say("When", "All the time, not only when it is asked for")
		because("Escalation", "One stolen session is enough to control all of %s.", w.connName(s))
	case "root_token":
		say("Policy", "%s", code("root"))
		because("Escalation", "Whoever holds it can read and change every secret, and switch off the audit log.")
		because("Future", "It never ends by itself.")
		do("Check that nothing signs in with it any more.")
		do("Revoke it by its accessor.")
		do("Make a new root token only when one is needed, and revoke it the same day.")
	case "guest_user":
		say("State", "The user %s can sign in", code("guest"))
		because("Access", "Its name and password are in every manual, so it is the first thing an attacker tries.")
		do("Create a user of its own for every application that signs in as guest.")
		do("Delete the user guest.")
	case "weak_password_hash":
		say("Method", "%s", code("md5"))
		because("Access", "MD5 hashes can be broken, and they can be used to sign in as they are.")
		do("Set `password_encryption` to `scram-sha-256` on the server.")
		do("Set the password again, so that it is stored with the new method.")
	case "classic_token":
		say("Kind", "A classic token")
		say("Reach", "Every repository its account can see")
		because("Access", "One leaked token opens all of those repositories.")
		because("Logs", "Its rights cannot be limited to one repository, so the log does not show what was meant.")
	default:
		say("Seen", "%s", c.detail)
		because("Risk", "%s", c.rule.Risk)
	}
	if n := len(s.affected); n > 0 && s.r == nil && !slices.Contains([]string{"shared", "no_owner", "owner_left", "unused_rights", "automount", "expired"}, c.rule.Kind) {
		names := []string{}
		for _, a := range s.affected {
			names = append(names, a.Name)
		}
		if names = unique(names); s.c == nil || len(names) > 1 || names[0] != holder {
			switch {
			case s.c != nil:
				because("Reach", "With it, somebody can act as %s.", bolds(names))
			case len(names) == 1:
				because("Reach", "%s acts through it, so the same is true there.", bolds(names))
			default:
				because("Reach", "%s act through it, so the same is true for them.", bolds(names))
			}
		}
	}
	if s.c != nil && admin && c.rule.Kind != "personal_token" {
		because("Escalation", "%s is an administrator, so this one credential opens everything.", bold(holder))
	}
	if len(fix) == 0 {
		for _, st := range c.rule.Plain {
			line := strings.TrimRight(st.Title, ".") + "."
			if st.Detail != "" {
				line += " " + strings.TrimRight(st.Detail, ".") + "."
			}
			do("%s", line)
		}
	}
	if at := w.where(s, in); at != "" {
		fix = append(fix, "Where: "+at)
	}
	title := s.name + " " + says[c.rule.Kind]
	if says[c.rule.Kind] == "" {
		title = s.name + ": " + c.rule.Name
	}
	return words{title, strings.Join(wrong, "\n"), strings.Join(why, "\n"), strings.Join(fix, "\n")}
}

func (w *world) since(t time.Time) string {
	if d := days(t, w.now); d > 0 {
		return ago(d) + " ago"
	}
	return "Today"
}

func num(v any) int { n, _ := v.(int); return n }

func (w *world) heldBy(s *subject, say func(string, string, ...any)) {
	if s.c != nil && s.c.owner != nil {
		say("Belongs to", "%s", bold(s.c.owner.Name))
	}
}

func (w *world) connName(s *subject) string {
	if c := w.conns[s.conn]; c != nil {
		return c.Name
	}
	return s.platform
}

// where is the way to the setting, as the console of the platform names it.
func (w *world) where(s *subject, in []string) string {
	path := func(parts ...string) string {
		return strings.Join(slices.DeleteFunc(parts, func(x string) bool { return x == "" }), " → ")
	}
	me, owner := bold(s.name), ""
	if s.c != nil && s.c.owner != nil {
		owner = bold(s.c.owner.Name)
	}
	policies := ""
	if len(in) > 0 {
		policies = map[bool]string{true: "policy ", false: "policies "}[len(in) == 1] + bolds(in)
	}
	ns := ""
	if facts := s.facts(); facts != nil {
		if n, _ := facts["namespace"].(string); n != "" {
			ns = "Namespace " + bold(n)
		}
	}
	switch s.nativeType {
	case "aws_iam_role":
		return path("IAM", "Roles", me, policies)
	case "aws_iam_user":
		return path("IAM", "Users", me, policies)
	case "aws_access_key":
		return path("IAM", "Users", owner, "Security credentials", me)
	case "aws_secretsmanager_secret":
		return path("Secrets Manager", "Secrets", me)
	case "aws_ssm_securestring":
		return path("Systems Manager", "Parameter Store", me)
	case "aws_acm_certificate":
		return path("Certificate Manager", "Certificates", me)
	case "aws_lambda":
		return path("Lambda", "Functions", me)
	case "aws_ec2_instance":
		return path("EC2", "Instances", me)
	case "aws_ecs_task":
		return path("ECS", "Task definitions", me)
	case "aws_codebuild_project":
		return path("CodeBuild", "Build projects", me)
	case "aws_s3_bucket":
		return path("S3", "Buckets", me, "Permissions")
	case "entra_app_registration":
		return path("Entra admin center", "App registrations", me)
	case "entra_service_principal":
		return path("Entra admin center", "Enterprise applications", me, "Permissions")
	case "entra_managed_identity":
		return path("Azure portal", "Managed Identities", me, "Azure role assignments")
	case "entra_client_secret", "entra_certificate":
		return path("Entra admin center", "App registrations", owner, "Certificates & secrets", me)
	case "entra_federated_credential":
		return path("Entra admin center", "App registrations", owner, "Certificates & secrets", "Federated credentials")
	case "keyvault_secret", "keyvault_certificate":
		return path("Azure portal", "Key vaults", "Objects", me)
	case "entra_user":
		return path("Entra admin center", "Users", me)
	case "okta_user", "okta_service_user":
		return path("Okta Admin Console", "Directory", "People", me)
	case "okta_service_app", "okta_api_service_integration":
		return path("Okta Admin Console", "Applications", me)
	case "okta_api_token":
		return path("Okta Admin Console", "Security", "API", "Tokens", me)
	case "okta_client_secret", "okta_private_key_jwk":
		return path("Okta Admin Console", "Applications", owner, "Client credentials")
	case "ping_worker_app", "ping_oauth_client":
		return path("PingOne", "Applications", me)
	case "ping_client_secret":
		return path("PingOne", "Applications", owner, "Configuration")
	case "ping_service_user":
		return path("PingOne", "Directory", "Users", me)
	case "kong_consumer":
		return path("Kong Manager", "Consumers", me)
	case "kong_service":
		return path("Kong Manager", "Gateway services", me, "Plugins")
	case "jenkins_user":
		return path("Manage Jenkins", "Users", me)
	case "jenkins_pipeline":
		return path("Dashboard", me, "Configure")
	case "jenkins_credential":
		return path("Manage Jenkins", "Credentials", me)
	case "jenkins_api_token":
		return path("Manage Jenkins", "Users", owner, "Security", me)
	case "vault_approle":
		return path("Access", "Authentication methods", "AppRole", me, policies)
	case "vault_entity":
		return path("Access", "Entities", me, policies)
	case "github_app":
		return path("Organization settings", "GitHub Apps", me)
	case "github_pat", "github_pat_classic":
		return path("Organization settings", "Personal access tokens", "Active tokens", me)
	case "github_deploy_key":
		return path("Repository settings", "Deploy keys", me)
	case "github_machine_user":
		return path("Organization settings", "People", me)
	case "pg_role":
		return path("Server "+bold(w.connName(s)), "Roles", me)
	case "pg_password":
		return path("Server "+bold(w.connName(s)), "Roles", owner)
	case "rmq_user":
		return path("Management", "Admin", "Users", me)
	case "rmq_password":
		return path("Management", "Admin", "Users", owner)
	case "kafka_principal":
		return path("Cluster "+bold(w.connName(s)), "Access lists", me)
	case "kafka_scram":
		return path("Cluster "+bold(w.connName(s)), "SCRAM users", owner)
	}
	kind := s.nativeType
	if p := catalog.ByKey(s.platform); p != nil && p.Types[s.nativeType] != "" {
		kind = p.Types[s.nativeType]
	}
	return path(w.connName(s), ns, kind+" "+me, policies)
}

func (s *subject) facts() map[string]any {
	switch {
	case s.p != nil:
		return s.p.Facts
	case s.c != nil:
		return s.c.Facts
	}
	return nil
}
