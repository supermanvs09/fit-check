package catalog

import (
	"fmt"
	"slices"
)

// Pillar is one of the six parts of a posture score.
type Pillar struct {
	Code  string `json:"code"`
	Name  string `json:"name"`
	About string `json:"about"`
}

// Pillars in the order they are shown.
var Pillars = []Pillar{
	{"access", "Least privilege", "Identities hold only the rights they use."},
	{"credentials", "Credential hygiene", "Keys and secrets are young, used, and kept in a secret store."},
	{"trust", "Trust", "Only known systems and partners can act as an identity."},
	{"exposure", "Exposure", "Nothing sensitive can be reached by everybody."},
	{"lifecycle", "Ownership and lifecycle", "Every identity has an owner and goes away when it is no longer needed."},
	{"configuration", "Secure configuration", "Platforms are set up without weak defaults."},
}

// Category groups checks inside a pillar.
type Category struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	Pillar string `json:"pillar"`
	About  string `json:"about"`
}

// Categories of all checks.
var Categories = []Category{
	{"admin_rights", "Administrator rights", "access", "Full control over a platform, or a way to get it."},
	{"broad_rights", "Broad rights", "access", "Rights over far more than one job needs."},
	{"unused_rights", "Unused rights", "access", "Rights nobody has used."},
	{"rotation", "Age and rotation", "credentials", "Credentials that live too long."},
	{"expiry", "Expiry", "credentials", "Credentials that ended or are about to."},
	{"storage", "Leaks and storage", "credentials", "Secrets found in code or kept in plain text."},
	{"outside_trust", "Outside access", "trust", "Other companies and accounts that can sign in."},
	{"federation", "Federation", "trust", "Sign-in passed on from another system."},
	{"public_access", "Public access", "exposure", "Things anyone on the internet can reach."},
	{"shared_identity", "Shared identities", "exposure", "One identity behind several applications."},
	{"sign_in", "Sign-in of people", "credentials", "How people prove who they are."},
	{"ownership", "Ownership", "lifecycle", "Nobody is responsible."},
	{"inactivity", "Inactivity", "lifecycle", "Not used any more, and still there."},
	{"defaults", "Weak defaults", "configuration", "Settings that shipped open."},
}

// PillarOf is the pillar of a category.
func PillarOf(category string) string {
	for _, c := range Categories {
		if c.Code == category {
			return c.Pillar
		}
	}
	return ""
}

// Penalty is how many of the 100 points a failed check costs.
var Penalty = map[string]int{"critical": 30, "high": 16, "medium": 9, "low": 4}

// Band puts a score into words. The limits are the ones the reports used before.
func Band(score float64) string {
	switch {
	case score >= 80:
		return "healthy"
	case score >= 60:
		return "fair"
	case score >= 40:
		return "poor"
	}
	return "critical"
}

// Grade is the letter of a score.
func Grade(score float64) string {
	switch {
	case score >= 90:
		return "A"
	case score >= 80:
		return "B"
	case score >= 70:
		return "C"
	case score >= 60:
		return "D"
	case score >= 40:
		return "E"
	}
	return "F"
}

// Rule is one check on one platform.
type Rule struct {
	ID, Platform, Kind string
	Name               string // the problem: "Holds administrator rights"
	Check              string // the healthy state: "No administrator rights"
	Severity, Category string
	About, Risk, Fix   string
	RiskLevel          string // how careful the fix has to be
	Types              []string
	Tags               []string
	Steps              []Step
	Plain              []Step // the same in words, without the commands of one platform
}

type base struct {
	num                   int
	kind, name, check     string
	severity, category    string
	about, risk, fix, lvl string
	tags                  []string
	on                    map[string][]string // platform -> subject types
	steps                 []Step              // when the platform has no steps of its own
	cmd                   map[string][]Step
}

var prefix = map[string]string{"aws": "AWS", "entra": "ENTRA", "okta": "OKTA", "ping": "PING", "kubernetes": "K8S", "kong": "KONG", "jenkins": "JENKINS",
	"vault": "VAULT", "github": "GH", "kafka": "KAFKA", "postgres": "PG", "rabbitmq": "RMQ"}

// actors are the subject types that act on their own on a platform.
func actors(platform string) []string { return typesFrom(platform, "principal") }

func typesFrom(platform, table string) []string {
	var out []string
	for _, t := range SubjectTypes {
		if t.Platform == platform && t.Table == table && t.NHI && !slices.Contains(out, t.Type) {
			out = append(out, t.Type)
		}
	}
	return out
}

func every(types func(string) []string, without ...string) map[string][]string {
	out := map[string][]string{}
	for _, p := range Platforms {
		if t := types(p.Key); len(t) > 0 && !slices.Contains(without, p.Key) {
			out[p.Key] = t
		}
	}
	return out
}

func credentials(p string) []string { return typesFrom(p, "credential") }

// holders are the actors that hold rights themselves. On AWS a workload acts
// through its role, so its rights are checked there, once.
func holders(p string) []string {
	if p == "aws" {
		return []string{"role", "service_account"}
	}
	return actors(p)
}

func rotatable(p string) []string {
	var out []string
	for _, t := range credentials(p) {
		if t != "certificate" {
			out = append(out, t)
		}
	}
	return out
}

func one(title, command string) []Step { return []Step{{Title: title, Command: command}} }

const (
	nist = "NIST 800-53"
	cis  = "CIS Controls"
	soc  = "SOC 2"
	iso  = "ISO 27001"
	pci  = "PCI DSS 4"
)

var bases = []base{
	{num: 100, kind: "admin", name: "Holds administrator rights", check: "No administrator rights", severity: "critical", category: "admin_rights",
		about: "The identity can do everything on this platform.", risk: "Whoever gets hold of one of its credentials controls the whole platform.", fix: "Replace the administrator rights with the few it uses", lvl: "high",
		tags: []string{nist + " AC-6", cis + " 5.4", soc + " CC6.3", iso + " A.8.2", pci + " 7.2.5"}, on: every(holders),
		steps: []Step{{Title: "List what the identity has used in the last 90 days", Detail: "Its Activity tab shows every action."}, {Title: "Create a role with only those rights and assign it"}, {Title: "Remove the administrator role"}},
		cmd: map[string][]Step{
			"aws":        {{Title: "Generate a policy from what it has used", Command: "aws accessanalyzer start-policy-generation --policy-generation-details principalArn={native_id}"}, {Title: "Attach the generated policy", Command: "aws iam put-role-policy --role-name {name} --policy-name least-privilege --policy-document file://generated.json"}, {Title: "Detach the administrator policy", Command: "aws iam detach-role-policy --role-name {name} --policy-arn arn:aws:iam::aws:policy/AdministratorAccess"}},
			"entra":      {{Title: "Assign a role that covers only what it does", Detail: "Application Administrator is often enough where Global Administrator was used."}, {Title: "Find the current assignment", Command: "az rest --method GET --url \"https://graph.microsoft.com/v1.0/roleManagement/directory/roleAssignments?\\$filter=principalId eq '{native_id}'\""}, {Title: "Remove it", Command: "az rest --method DELETE --url https://graph.microsoft.com/v1.0/roleManagement/directory/roleAssignments/ASSIGNMENT_ID"}},
			"kubernetes": {{Title: "Give it a role in its own namespace", Command: "kubectl create role {name} -n {namespace} --verb=get,list --resource=configmaps\nkubectl create rolebinding {name} -n {namespace} --role={name} --serviceaccount={namespace}:{name}"}, {Title: "Find the binding to cluster-admin", Command: "kubectl get clusterrolebindings -o wide | grep {name}"}, {Title: "Delete that binding", Command: "kubectl delete clusterrolebinding BINDING_NAME"}},
			"postgres":   {{Title: "Grant what the application needs", Command: "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO \"{name}\";"}, {Title: "Take the superuser right away", Command: "ALTER ROLE \"{name}\" NOSUPERUSER NOCREATEROLE NOCREATEDB;"}},
			"rabbitmq":   {{Title: "Limit it to the virtual host it uses", Command: "rabbitmqctl set_permissions -p {scope} {name} '^{name}\\.' '^{name}\\.' '.*'"}, {Title: "Remove the administrator tag", Command: "rabbitmqctl set_user_tags {name}"}},
			"vault":      {{Title: "Write a policy for the paths it reads", Command: "vault policy write {name} {name}.hcl"}, {Title: "Use that policy only", Command: "vault write auth/approle/role/{name} token_policies={name}"}},
			"kafka":      {{Title: "Add access to its own topics", Command: "kafka-acls.sh --bootstrap-server BROKER --add --allow-principal User:{name} --operation Read --operation Write --topic {name}. --resource-pattern-type prefixed"}, {Title: "Take it out of super.users on every broker and restart them one by one"}},
		}},
	{num: 101, kind: "wildcard", name: "Can do everything in a service", check: "Rights name the actions and resources", severity: "high", category: "broad_rights",
		about: "A permission allows all actions of a service, on all of its resources.", risk: "A mistake or a leak reaches every object of the service, not only the ones the application works with.", fix: "Name the actions and resources it needs", lvl: "medium",
		tags: []string{nist + " AC-6", cis + " 6.8", iso + " A.8.3"}, on: every(holders, "okta", "ping", "github", "entra"),
		steps: []Step{{Title: "Look up which actions it has used", Detail: "The Activity tab lists them."}, {Title: "Replace the wildcard with those actions and the names of the resources"}, {Title: "Watch for denied calls for a week"}},
		cmd: map[string][]Step{
			"aws":        {{Title: "See which services it used", Command: "aws iam generate-service-last-accessed-details --arn {native_id}"}, {Title: "Write the narrower policy", Command: "aws iam put-role-policy --role-name {name} --policy-name {policy} --policy-document file://narrow.json"}},
			"kubernetes": one("Replace the wildcard rule", "kubectl edit clusterrole {policy}"),
			"postgres":   one("Grant per table instead of per schema", "REVOKE ALL ON ALL TABLES IN SCHEMA public FROM \"{name}\";\nGRANT SELECT ON orders, order_items TO \"{name}\";"),
		}},
	{num: 102, kind: "escalate", name: "Can give itself more rights", check: "Cannot raise its own rights", severity: "critical", category: "admin_rights",
		about: "It may change roles, policies or bindings, and so make itself an administrator.", risk: "Limited access becomes full control in one step.", fix: "Remove the rights that change rights", lvl: "high",
		tags: []string{nist + " AC-6(1)", cis + " 5.4", soc + " CC6.3"}, on: every(holders, "kong", "kafka", "rabbitmq"),
		steps: []Step{{Title: "Move changes to roles and policies to your deployment pipeline"}, {Title: "Take the listed rights away from this identity"}},
		cmd: map[string][]Step{
			"aws":        {{Title: "Set a permission boundary, which limits it at once", Command: "aws iam put-role-permissions-boundary --role-name {name} --permissions-boundary BOUNDARY_POLICY_ARN"}, {Title: "Take the listed actions out of the policy", Command: "aws iam put-role-policy --role-name {name} --policy-name {policy} --policy-document file://without-iam-write.json"}},
			"kubernetes": one("Remove escalate, bind, impersonate and create on role bindings", "kubectl edit clusterrole {policy}"),
			"postgres":   one("Take the right to manage roles away", "ALTER ROLE \"{name}\" NOCREATEROLE;"),
		}},
	{num: 103, kind: "all_secrets", name: "Can read every secret", check: "Reads only its own secrets", severity: "high", category: "broad_rights",
		about: "It may read all secrets of the platform, not only its own.", risk: "One leaked credential opens every other system whose password is stored there.", fix: "Limit reading to the secrets it uses", lvl: "medium",
		tags: []string{nist + " AC-6", cis + " 3.3", pci + " 8.6.2"}, on: map[string][]string{"aws": {"role", "service_account"}, "entra": actors("entra"), "kubernetes": actors("kubernetes"), "vault": actors("vault"), "jenkins": actors("jenkins")},
		steps: []Step{{Title: "List the secrets it reads"}, {Title: "Allow only those by name"}},
		cmd: map[string][]Step{
			"aws":        one("Name the secrets in the policy", "aws iam put-role-policy --role-name {name} --policy-name read-own-secrets --policy-document file://own-secrets.json"),
			"kubernetes": one("Allow named secrets only", "kubectl create role {name}-secrets -n {namespace} --verb=get --resource=secrets --resource-name=SECRET_NAME"),
			"vault":      one("Narrow the path in the policy", "vault policy write {policy} - <<EOF\npath \"secret/data/{name}/*\" { capabilities = [\"read\"] }\nEOF"),
		}},
	{num: 104, kind: "unused_rights", name: "Holds rights it has not used for 90 days", check: "Uses the rights it holds", severity: "medium", category: "unused_rights",
		about: "The identity is active, but some of its rights have not been used for 90 days or more.", risk: "Unused rights help nobody except an attacker.", fix: "Remove the unused rights", lvl: "low",
		tags: []string{nist + " AC-6(7)", cis + " 6.8", pci + " 7.2.4"}, on: every(holders, "jenkins", "rabbitmq", "ping"),
		steps: []Step{{Title: "Check the list of unused rights with the owner"}, {Title: "Remove them, and keep the old policy for a week in case something breaks"}},
		cmd:   map[string][]Step{"aws": one("Detach the unused policy", "aws iam detach-role-policy --role-name {name} --policy-arn POLICY_ARN")}},

	{num: 105, kind: "pass_role", name: "Can hand stronger roles to compute", check: "Passes only the roles it has to", severity: "critical", category: "admin_rights",
		about: "It may give any role to a function, a task or an instance, and so run code with rights it does not have itself.", risk: "A direct path from limited access to full control of the account.", fix: "Name the roles it may pass", lvl: "medium",
		tags: []string{nist + " AC-6(1)", cis + " 5.4", soc + " CC6.3", iso + " A.8.2"}, on: map[string][]string{"aws": {"role", "service_account"}},
		steps: []Step{{Title: "List the roles it has passed in the last 90 days", Command: "aws cloudtrail lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=RunTask --max-results 50"}, {Title: "Allow iam:PassRole only for those, by their ARN", Detail: "Add the condition iam:PassedToService, so that each role goes only to the service it is for.", Command: "aws iam put-role-policy --role-name {name} --policy-name pass-named-roles --policy-document file://pass-named-roles.json"}, {Title: "Take iam:PassRole on every role out of the old policy", Command: "aws iam list-attached-role-policies --role-name {name}\naws iam list-role-policies --role-name {name}"}, {Title: "Deploy once and watch for denied calls"}}},

	{num: 200, kind: "rotation", name: "Not rotated for more than 90 days", check: "Rotated in the last 90 days", severity: "medium", category: "rotation",
		about: "The credential has had the same value for more than 90 days.", risk: "The older a secret is, the more copies of it exist.", fix: "Rotate it, and set up automatic rotation", lvl: "medium",
		tags: []string{nist + " IA-5(1)", cis + " 5.2", pci + " 8.6.3", soc + " CC6.1"}, on: every(rotatable),
		steps: []Step{{Title: "Create a second credential"}, {Title: "Switch every application over to it"}, {Title: "Check that the old one is no longer used"}, {Title: "Delete the old one"}},
		cmd: map[string][]Step{
			"aws":        {{Title: "Create a second key", Command: "aws iam create-access-key --user-name {owner}"}, {Title: "Switch the applications to the new key"}, {Title: "Switch the old key off and watch for errors", Command: "aws iam update-access-key --user-name {owner} --access-key-id {native_id} --status Inactive"}, {Title: "Delete it after a week", Command: "aws iam delete-access-key --user-name {owner} --access-key-id {native_id}"}},
			"entra":      {{Title: "Add a new secret next to the old one", Command: "az ad app credential reset --id {owner_id} --append --years 1"}, {Title: "Switch the applications to it"}, {Title: "Remove the old one", Command: "az ad app credential delete --id {owner_id} --key-id {native_id}"}},
			"postgres":   one("Set a new password with an end date", "ALTER ROLE \"{owner}\" PASSWORD 'NEW_PASSWORD' VALID UNTIL 'END_DATE';"),
			"rabbitmq":   one("Set a new password", "rabbitmqctl change_password {owner} 'NEW_PASSWORD'"),
			"vault":      one("Make a new secret ID and destroy the old one", "vault write -f auth/approle/role/{owner}/secret-id\nvault write auth/approle/role/{owner}/secret-id-accessor/destroy secret_id_accessor={native_id}"),
			"kubernetes": one("Replace the secret and restart what uses it", "kubectl create secret generic {name} -n {namespace} --from-env-file=new.env --dry-run=client -o yaml | kubectl apply -f -\nkubectl rollout restart deployment -n {namespace}"),
			"kafka":      one("Set a new SCRAM password", "kafka-configs.sh --bootstrap-server BROKER --alter --add-config 'SCRAM-SHA-512=[password=NEW_PASSWORD]' --entity-type users --entity-name {owner}"),
		}},
	{num: 201, kind: "no_expiry", name: "Never expires", check: "Has an end date", severity: "medium", category: "expiry",
		about: "The credential works for ever unless somebody removes it.", risk: "A forgotten copy still opens the door years later.", fix: "Set an end date", lvl: "low",
		tags: []string{nist + " IA-5(1)", cis + " 5.2", iso + " A.5.17"}, on: every(func(p string) []string {
			return map[string][]string{"entra": {"secret"}, "okta": {"token", "secret"}, "ping": {"secret", "token"}, "kubernetes": {"token"}, "kong": {"access_key", "token", "secret"}, "jenkins": {"token"}, "vault": {"token", "secret"}, "github": {"token", "access_key"}, "postgres": {"secret"}, "kafka": {"secret"}, "rabbitmq": {"secret"}, "aws": {"access_key"}}[p]
		}),
		steps: []Step{{Title: "Create a new credential that ends within a year"}, {Title: "Switch the applications over"}, {Title: "Remove the one without an end date"}},
		cmd: map[string][]Step{
			"kubernetes": {{Title: "Use a token that ends", Detail: "Mounted tokens renew themselves. For anything outside the cluster, ask for one with an end date.", Command: "kubectl create token {owner} -n {namespace} --duration=24h"}, {Title: "Delete the permanent token", Command: "kubectl delete secret {name} -n {namespace}"}},
			"postgres":   one("Set an end date", "ALTER ROLE \"{owner}\" VALID UNTIL 'END_DATE';"),
			"aws":        {{Title: "Replace the key with a role", Detail: "Access keys of IAM users cannot expire. Workloads on AWS can use a role, and others IAM Roles Anywhere."}, {Title: "Then delete the key", Command: "aws iam delete-access-key --user-name {owner} --access-key-id {native_id}"}},
			"vault":      one("Limit how long it lives", "vault write auth/approle/role/{owner} secret_id_ttl=720h token_max_ttl=24h"),
		}},
	{num: 202, kind: "expiring", name: "Expires within 30 days", check: "Not about to expire", severity: "low", category: "expiry",
		about: "The credential ends soon.", risk: "The applications that use it stop working on that day.", fix: "Renew it before it ends", lvl: "medium",
		tags: []string{nist + " IA-5", iso + " A.5.17"}, on: every(credentials),
		steps: []Step{{Title: "Create the new one now"}, {Title: "Switch the applications over"}, {Title: "Let the old one end"}},
		cmd: map[string][]Step{
			"aws":   one("For an imported certificate, import the new one under the same name", "aws acm import-certificate --certificate-arn {native_id} --certificate fileb://new.pem --private-key fileb://new.key"),
			"entra": one("Add a new secret next to the old one", "az ad app credential reset --id {owner_id} --append --years 1"),
		}},
	{num: 203, kind: "expired", name: "Expired and still there", check: "Not expired", severity: "low", category: "expiry",
		about: "The credential has ended but was never removed.", risk: "It hides the credentials that matter, and somebody may simply extend it.", fix: "Delete it", lvl: "low",
		tags: []string{nist + " IA-5", cis + " 5.3"}, on: every(credentials),
		steps: []Step{{Title: "Check that nothing asks for it any more"}, {Title: "Delete it"}},
		cmd: map[string][]Step{
			"aws":   one("Delete the certificate", "aws acm delete-certificate --certificate-arn {native_id}"),
			"entra": one("Delete it", "az ad app credential delete --id {owner_id} --key-id {native_id}"),
		}},
	{num: 204, kind: "unused_credential", name: "Not used for 90 days", check: "In use", severity: "medium", category: "inactivity",
		about: "Nobody has used this credential for 90 days or more.", risk: "If it leaked, nobody would notice.", fix: "Switch it off, then delete it", lvl: "low",
		tags: []string{nist + " AC-2(3)", cis + " 5.3", pci + " 8.2.6"}, on: every(rotatable, "rabbitmq", "kafka"),
		steps: []Step{{Title: "Ask the owner whether it is still needed"}, {Title: "Switch it off"}, {Title: "Delete it after 14 days without complaints"}},
		cmd: map[string][]Step{
			"aws": {{Title: "Switch it off", Command: "aws iam update-access-key --user-name {owner} --access-key-id {native_id} --status Inactive"}, {Title: "Delete it after 14 days", Command: "aws iam delete-access-key --user-name {owner} --access-key-id {native_id}"}},
		}},
	{num: 205, kind: "leaked", name: "Found in source code", check: "Not found in source code", severity: "critical", category: "storage",
		about: "The same value was found in a code repository.", risk: "Everyone who can read the repository, now or later, can use it.", fix: "Rotate it now, then remove it from the code", lvl: "high",
		tags: []string{nist + " IA-5(7)", cis + " 16.12", soc + " CC6.1", pci + " 8.6.2"}, on: every(rotatable),
		steps: []Step{{Title: "Create a new credential and switch the applications over"}, {Title: "Delete the leaked one", Detail: "Deleting the line in the code is not enough: it stays in the history."}, {Title: "Check its activity since the day of the leak"}, {Title: "Store the new one in your secret store"}},
		cmd: map[string][]Step{
			"aws":    {{Title: "Switch the leaked key off now", Command: "aws iam update-access-key --user-name {owner} --access-key-id {native_id} --status Inactive"}, {Title: "Create a new one and store it in Secrets Manager", Command: "aws iam create-access-key --user-name {owner}"}, {Title: "Delete the leaked key", Command: "aws iam delete-access-key --user-name {owner} --access-key-id {native_id}"}, {Title: "Check its activity since the day of the leak"}},
			"github": {{Title: "Revoke the token", Detail: "Organization settings, Personal access tokens, Active tokens, Revoke."}, {Title: "Switch on push protection for the repository", Command: "gh api -X PATCH repos/OWNER/REPO -F 'security_and_analysis[secret_scanning_push_protection][status]=enabled'"}},
		}},
	{num: 206, kind: "plaintext", name: "Kept in plain text", check: "Kept in a secret store", severity: "high", category: "storage",
		about: "The value is readable in a file, a variable or a configuration.", risk: "Anyone who can see the configuration can copy it.", fix: "Move it to a secret store", lvl: "medium",
		tags: []string{nist + " IA-5(7)", cis + " 3.11", pci + " 8.6.2"}, on: every(rotatable),
		steps: []Step{{Title: "Rotate the value"}, {Title: "Store the new value in your secret store"}, {Title: "Let the application read it from there"}},
		cmd: map[string][]Step{
			"aws":        one("Store the new value in Secrets Manager", "aws secretsmanager create-secret --name {name} --secret-string file://value.json"),
			"jenkins":    {{Title: "Add it to the credentials store", Detail: "Manage Jenkins, Credentials. Then use withCredentials in the pipeline."}, {Title: "Remove it from the Jenkinsfile and the job configuration"}},
			"kubernetes": {{Title: "Switch on encryption at rest for secrets", Detail: "Set --encryption-provider-config on the API server, or use the key service of your cloud."}, {Title: "Write all secrets again so that they are encrypted", Command: "kubectl get secrets --all-namespaces -o json | kubectl replace -f -"}},
		}},
	{num: 207, kind: "two_keys", name: "Has more than one active key", check: "One active key at a time", severity: "low", category: "rotation",
		about: "Two or more long-lived keys work at the same time.", risk: "A second key often stays behind after a rotation, and nobody remembers it.", fix: "Delete the older key", lvl: "low",
		tags: []string{cis + " 5.2"}, on: map[string][]string{"aws": {"service_account"}, "entra": {"application"}, "kong": {"service_account"}, "github": {"service_account"}},
		steps: []Step{{Title: "See which key was used last"}, {Title: "Switch the other one off, then delete it"}},
		cmd:   map[string][]Step{"aws": one("See when each key was used", "aws iam list-access-keys --user-name {name}\naws iam get-access-key-last-used --access-key-id KEY_ID")}},
	{num: 208, kind: "personal_token", name: "Belongs to a person, not to a service", check: "Belongs to a service identity", severity: "medium", category: "ownership",
		about: "An application signs in with a token of a person.", risk: "It carries all of that person's rights, and stops working on the day they leave.", fix: "Create a service identity for it", lvl: "medium",
		tags: []string{nist + " AC-2", iso + " A.5.16"}, on: map[string][]string{"okta": {"token"}, "github": {"token"}, "jenkins": {"token"}},
		steps: []Step{{Title: "Create a service identity with only the rights the application needs"}, {Title: "Switch the application over"}, {Title: "Revoke the personal token"}}},

	{num: 300, kind: "unknown_outside", name: "Trusts an unknown outside account", check: "Trusts only known accounts", severity: "high", category: "outside_trust",
		about: "An account outside your company, and not on your list of partners, can act as this identity.", risk: "You cannot say who is on the other side.", fix: "Remove the account, or add it to your trusted list", lvl: "medium",
		tags: []string{nist + " AC-3", cis + " 15.1", soc + " CC9.2"}, on: map[string][]string{"aws": {"role"}, "entra": {"service_principal", "application"}, "vault": {"application"}},
		steps: []Step{{Title: "Find out who the account belongs to"}, {Title: "If it is a partner, add it under Settings, Trusted accounts"}, {Title: "If not, remove it from the trust policy"}},
		cmd:   map[string][]Step{"aws": one("Write a trust policy without the account", "aws iam update-assume-role-policy --role-name {name} --policy-document file://trust.json")}},
	{num: 301, kind: "open_trust", name: "Anyone can act as it", check: "Only named systems can act as it", severity: "critical", category: "outside_trust",
		about: "The trust policy has no limit on who may use the identity.", risk: "Any account in the world can take it over.", fix: "Name who may use it", lvl: "high",
		tags: []string{nist + " AC-3", cis + " 6.8", soc + " CC6.1"}, on: map[string][]string{"aws": {"role"}, "kubernetes": {"service_account"}, "vault": {"application"}, "kafka": {"service_account"}},
		steps: []Step{{Title: "Replace the wildcard with the names of the systems that need it"}},
		cmd: map[string][]Step{
			"aws":        one("Write a trust policy that names the accounts", "aws iam update-assume-role-policy --role-name {name} --policy-document file://trust.json"),
			"kubernetes": one("Delete bindings for anonymous callers", "kubectl get clusterrolebindings -o json | jq -r '.items[] | select(.subjects[]?.name==\"system:anonymous\" or .subjects[]?.name==\"system:unauthenticated\") | .metadata.name'\nkubectl delete clusterrolebinding BINDING_NAME"),
		}},
	{num: 302, kind: "wildcard_federation", name: "Federation accepts any subject", check: "Federation names its subjects", severity: "high", category: "federation",
		about: "Sign-in from another system is accepted for every project, branch or account that matches a wildcard.", risk: "Any pipeline in that system, including one an attacker opens, can act as this identity.", fix: "Name the exact subject", lvl: "medium",
		tags: []string{nist + " IA-9", cis + " 6.8"}, on: map[string][]string{"aws": {"role"}, "entra": {"application", "managed_identity"}, "kubernetes": {"service_account"}, "vault": {"application"}, "github": {"application"}},
		steps: []Step{{Title: "Find the repository and branch, or the namespace and account, that need it"}, {Title: "Write that exact subject into the condition"}},
		cmd: map[string][]Step{
			"aws":   {{Title: "Use the full subject in the trust policy", Detail: "For GitHub: repo:OWNER/REPO:environment:production", Command: "aws iam update-assume-role-policy --role-name {name} --policy-document file://trust.json"}},
			"entra": one("Set the exact subject", "az ad app federated-credential update --id {native_id} --federated-credential-id CREDENTIAL_ID --parameters @subject.json"),
		}},
	{num: 303, kind: "no_external_id", name: "Partner signs in without an external ID", check: "Partners use an external ID", severity: "medium", category: "outside_trust",
		about: "A vendor can use the role without the extra ID that ties it to your company.", risk: "Another customer of the vendor could trick it into using your role.", fix: "Ask for an external ID", lvl: "medium",
		tags: []string{nist + " AC-3", cis + " 15.1"}, on: map[string][]string{"aws": {"role"}},
		steps: []Step{{Title: "Get the external ID from the vendor's console"}, {Title: "Add it as a condition", Command: "aws iam update-assume-role-policy --role-name {name} --policy-document file://trust-with-external-id.json"}}},

	{num: 400, kind: "public_sensitive", name: "Sensitive and open to the internet", check: "Not open to the internet", severity: "critical", category: "public_access",
		about: "The resource holds confidential data and anyone can reach it.", risk: "The data can be copied without signing in.", fix: "Close public access", lvl: "medium",
		tags: []string{nist + " AC-3", cis + " 3.3", soc + " CC6.6", pci + " 1.4.1"}, on: every(func(string) []string { return []string{"resource"} }),
		steps: []Step{{Title: "Check who reads it from outside"}, {Title: "Close public access"}},
		cmd: map[string][]Step{
			"aws":    one("Block public access", "aws s3api put-public-access-block --bucket {name} --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"),
			"github": one("Make the repository private", "gh repo edit {name} --visibility private --accept-visibility-change-consequences"),
		}},
	{num: 401, kind: "shared", name: "Shared by several applications", check: "One application per identity", severity: "medium", category: "shared_identity",
		about: "Four or more applications use the same identity.", risk: "You cannot tell which of them did something, and each has the rights of all.", fix: "Give each application its own identity", lvl: "medium",
		tags: []string{nist + " IA-4", cis + " 5.5", pci + " 8.2.2"}, on: every(func(p string) []string {
			return map[string][]string{"aws": {"role"}, "entra": {"managed_identity", "service_principal"}, "okta": {"service_account"}, "ping": {"service_account"}, "kubernetes": {"service_account"}, "kong": {"service_account"}, "vault": {"application"}, "kafka": {"service_account"}, "postgres": {"service_account"}, "rabbitmq": {"service_account"}}[p]
		}),
		steps: []Step{{Title: "Create one identity for each application"}, {Title: "Switch them over one at a time"}, {Title: "Remove the shared one"}}},
	{num: 402, kind: "any_network", name: "Works from any network", check: "Limited to known networks", severity: "low", category: "public_access",
		about: "The credential can be used from every address on the internet.", risk: "A stolen copy works from anywhere.", fix: "Limit it to your networks", lvl: "low",
		tags: []string{nist + " SC-7", cis + " 13.4"}, on: map[string][]string{"okta": {"token"}, "vault": {"application"}, "postgres": {"service_account"}, "kafka": {"service_account"}, "kong": {"service_account"}, "rabbitmq": {"service_account"}},
		steps: []Step{{Title: "List the addresses it is used from", Detail: "The Activity tab shows them."}, {Title: "Allow only those"}},
		cmd: map[string][]Step{
			"vault":    one("Bind the role to your networks", "vault write auth/approle/role/{name} secret_id_bound_cidrs=10.0.0.0/8 token_bound_cidrs=10.0.0.0/8"),
			"postgres": {{Title: "Name the network in pg_hba.conf", Command: "hostssl all \"{name}\" 10.0.0.0/8 scram-sha-256"}, {Title: "Load the change", Command: "SELECT pg_reload_conf();"}},
		}},

	{num: 500, kind: "no_owner", name: "Has no owner", check: "Has an owner", severity: "medium", category: "ownership",
		about: "No team is named as responsible.", risk: "Nobody will react when something is wrong with it.", fix: "Set an owner", lvl: "low",
		tags: []string{nist + " AC-2", cis + " 5.5", iso + " A.5.9"}, on: every(actors),
		steps: []Step{{Title: "Ask the team that uses it", Detail: "The Connections tab shows who does."}, {Title: "Set the owner here, or as a tag on the platform"}},
		cmd: map[string][]Step{
			"aws":        one("Tag it on AWS", "aws iam tag-role --role-name {name} --tags Key=owner,Value=TEAM"),
			"kubernetes": one("Label it in the cluster", "kubectl label serviceaccount {name} -n {namespace} owner=TEAM"),
		}},
	{num: 501, kind: "inactive", name: "Not used for 90 days", check: "In use", severity: "medium", category: "inactivity",
		about: "The identity still works but has done nothing for 90 days or more.", risk: "Forgotten identities are the easiest way in: nobody watches them.", fix: "Switch it off, then delete it", lvl: "low",
		tags: []string{nist + " AC-2(3)", cis + " 5.3", soc + " CC6.2", pci + " 8.2.6"}, on: every(actors),
		steps: []Step{{Title: "Ask the owner whether it is still needed"}, {Title: "Switch it off"}, {Title: "Delete it after 30 days without complaints"}},
		cmd: map[string][]Step{
			"aws":        {{Title: "Block it without deleting it", Command: "aws iam put-role-policy --role-name {name} --policy-name deny-all --policy-document '{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Deny\",\"Action\":\"*\",\"Resource\":\"*\"}]}'"}, {Title: "Delete it after 30 days", Command: "aws iam delete-role --role-name {name}"}},
			"entra":      {{Title: "Switch it off", Command: "az ad sp update --id {native_id} --set accountEnabled=false"}, {Title: "Delete it after 30 days", Command: "az ad sp delete --id {native_id}"}},
			"postgres":   {{Title: "Switch it off", Command: "ALTER ROLE \"{name}\" NOLOGIN;"}, {Title: "Delete it after 30 days", Command: "DROP ROLE \"{name}\";"}},
			"kubernetes": one("Delete it when nothing mounts it", "kubectl get pods -A -o json | jq -r '.items[] | select(.spec.serviceAccountName==\"{name}\") | .metadata.name'\nkubectl delete serviceaccount {name} -n {namespace}"),
			"rabbitmq":   one("Delete it", "rabbitmqctl delete_user {name}"),
			"jenkins":    {{Title: "Disable the job or the user", Detail: "Manage Jenkins, Users, or the Disable button of the pipeline."}, {Title: "Delete it after 30 days"}},
		}},
	{num: 502, kind: "disabled_with_keys", name: "Switched off, but its keys still work", check: "Switched off completely", severity: "medium", category: "inactivity",
		about: "The identity is disabled while some of its credentials are still active.", risk: "Enabling it again, by mistake or on purpose, brings all of them back.", fix: "Delete the credentials", lvl: "low",
		tags: []string{nist + " AC-2(3)"}, on: every(actors, "aws"),
		steps: []Step{{Title: "Delete its credentials"}, {Title: "Delete the identity"}}},
	{num: 503, kind: "owner_left", name: "Its owner has left", check: "Its owner is still here", severity: "medium", category: "ownership",
		about: "The person named as owner no longer has an active account.", risk: "Alerts about it go to nobody.", fix: "Name a new owner", lvl: "low",
		tags: []string{nist + " AC-2", iso + " A.5.11"}, on: every(actors),
		steps: []Step{{Title: "Ask the team of the former owner"}, {Title: "Set the new owner"}}},

	{num: 700, kind: "person_no_mfa", name: "Signs in with a password only", check: "Has a second step", severity: "high", category: "sign_in",
		about: "The person signs in with a password and nothing else.", risk: "A stolen password is all it takes.", fix: "Set up a second step", lvl: "low",
		tags: []string{nist + " IA-2(1)", cis + " 6.3", iso + " A.8.5", pci + " 8.4.2", soc + " CC6.1"}, on: map[string][]string{"entra": {"person"}, "okta": {"person"}},
		steps: []Step{{Title: "Ask the person to set up a second step", Detail: "A passkey or an authenticator app. A code by text message is the weakest choice"}, {Title: "Make it required", Detail: "In Entra with a Conditional Access policy, in Okta with a sign-on policy"}, {Title: "Look at the last sign-ins for places that do not fit"}}},
	{num: 701, kind: "person_inactive", name: "Has not signed in for 90 days", check: "Signs in regularly", severity: "medium", category: "inactivity",
		about: "The account of this person still works, but nobody has used it for 90 days or more.", risk: "Nobody would notice if somebody else used it.", fix: "Switch the account off", lvl: "low",
		tags: []string{nist + " AC-2(3)", cis + " 5.3", iso + " A.5.18", pci + " 8.2.6"}, on: map[string][]string{"entra": {"person"}, "okta": {"person"}},
		steps: []Step{{Title: "Ask their manager whether they still work here"}, {Title: "Switch the account off"}, {Title: "Name a new owner for the machine identities they own"}}},
	{num: 702, kind: "person_admin", name: "Administrator all the time", check: "Administrator only when needed", severity: "medium", category: "admin_rights",
		about: "The person holds administrator rights day and night, not only when a task needs them.", risk: "One stolen session is enough to control the directory.", fix: "Give the rights only when they are needed", lvl: "medium",
		tags: []string{nist + " AC-6(2)", cis + " 5.4", iso + " A.8.2", soc + " CC6.3"}, on: map[string][]string{"entra": {"person"}, "okta": {"person"}},
		steps: []Step{{Title: "Keep two emergency administrators, and count who else needs the role"}, {Title: "Change the assignment from permanent to on request", Detail: "In Entra with Privileged Identity Management, in Okta with Access Requests"}, {Title: "Remove the permanent assignment"}}},

	{num: 600, kind: "default_account", name: "Default account with extra rights", check: "Default account has no rights", severity: "high", category: "defaults",
		about: "Every pod that names no account gets this one, together with its rights.", risk: "A new or attacked pod has these rights without anyone deciding so.", fix: "Move the rights to an account of their own", lvl: "medium",
		tags: []string{"CIS Kubernetes 5.1.5", nist + " AC-6"}, on: map[string][]string{"kubernetes": {"service_account"}},
		steps: []Step{{Title: "Create an account for the application", Command: "kubectl create serviceaccount APP -n {namespace}"}, {Title: "Use it in the deployment", Command: "kubectl set serviceaccount deployment/APP APP -n {namespace}"}, {Title: "Take the rights away from the default account", Command: "kubectl delete rolebinding BINDING_NAME -n {namespace}"}}},
	{num: 601, kind: "automount", name: "Mounts a token it does not need", check: "Mounts no unneeded token", severity: "low", category: "defaults",
		about: "The pods get a token for the cluster API although the application never calls it.", risk: "Anyone who breaks into the pod can use the token.", fix: "Switch the mount off", lvl: "low",
		tags: []string{"CIS Kubernetes 5.1.6"}, on: map[string][]string{"kubernetes": {"service_account"}},
		steps: one("Switch it off", "kubectl patch serviceaccount {name} -n {namespace} -p '{\"automountServiceAccountToken\": false}'")},
	{num: 602, kind: "metadata_v1", name: "Allows the old metadata service", check: "Requires IMDSv2", severity: "medium", category: "defaults",
		about: "The instance answers IMDSv1 requests, which need no session token.", risk: "A bug in a web application is enough to read the credentials of the role.", fix: "Require IMDSv2", lvl: "low",
		tags: []string{"CIS AWS 5.6"}, on: map[string][]string{"aws": {"application"}},
		steps: one("Require session tokens", "aws ec2 modify-instance-metadata-options --instance-id {instance_id} --http-tokens required --http-endpoint enabled")},
	{num: 603, kind: "any_tenant", name: "Accepts sign-ins from every company", check: "Accepts only your own tenant", severity: "medium", category: "outside_trust",
		about: "The app registration allows accounts of any Entra tenant.", risk: "Strangers can sign in to an internal application.", fix: "Limit it to your tenant", lvl: "medium",
		tags: []string{nist + " AC-3", cis + " 6.8"}, on: map[string][]string{"entra": {"application"}},
		steps: one("Limit it", "az ad app update --id {native_id} --sign-in-audience AzureADMyOrg")},
	{num: 604, kind: "no_auth", name: "Service without sign-in", check: "Asks callers to sign in", severity: "high", category: "public_access",
		about: "No authentication plugin is active on the service or its routes.", risk: "Everyone who reaches the gateway can call it.", fix: "Add an authentication plugin", lvl: "medium",
		tags: []string{nist + " IA-2", cis + " 6.8", "OWASP API2"}, on: map[string][]string{"kong": {"application"}},
		steps: one("Ask for a key", "curl -X POST https://KONG_ADMIN/services/{name}/plugins --data name=key-auth")},
	{num: 605, kind: "classic_token", name: "Classic token with account-wide rights", check: "Fine-grained token", severity: "medium", category: "broad_rights",
		about: "Classic tokens cannot be limited to single repositories.", risk: "One leaked token opens every repository the account can see.", fix: "Replace it with a fine-grained token or a GitHub App", lvl: "low",
		tags: []string{cis + " 6.8", nist + " AC-6"}, on: map[string][]string{"github": {"token"}},
		steps: []Step{{Title: "Create a fine-grained token for the repositories it needs"}, {Title: "Switch the workflow over"}, {Title: "Revoke the classic token"}}},
	{num: 606, kind: "weak_password_hash", name: "Password stored with MD5", check: "Password stored with SCRAM", severity: "medium", category: "defaults",
		about: "The server keeps an MD5 hash of the password.", risk: "MD5 hashes can be broken, and used to sign in as they are.", fix: "Move to SCRAM", lvl: "low",
		tags: []string{nist + " IA-5(1)", cis + " 3.11"}, on: map[string][]string{"postgres": {"secret"}},
		steps: one("Switch to SCRAM and set the password again", "ALTER SYSTEM SET password_encryption = 'scram-sha-256';\nSELECT pg_reload_conf();\nALTER ROLE \"{owner}\" PASSWORD 'NEW_PASSWORD';")},
	{num: 607, kind: "guest_user", name: "Default guest user is active", check: "No default guest user", severity: "high", category: "defaults",
		about: "The user guest with the password guest ships with RabbitMQ.", risk: "It is the first thing an attacker tries.", fix: "Delete it", lvl: "low",
		tags: []string{cis + " 4.7", nist + " IA-5"}, on: map[string][]string{"rabbitmq": {"service_account"}},
		steps: one("Delete it", "rabbitmqctl delete_user guest")},
	{num: 608, kind: "root_token", name: "Root token is active", check: "No root token in use", severity: "critical", category: "admin_rights",
		about: "A token with the root policy exists. It can do everything and never ends.", risk: "Whoever holds it can read and change every secret.", fix: "Revoke it", lvl: "medium",
		tags: []string{nist + " AC-6(5)", cis + " 5.4"}, on: map[string][]string{"vault": {"token"}},
		steps: one("Revoke it by its accessor", "vault token revoke -accessor {native_id}")},
}

// Rules is every check on every platform it applies to.
var Rules = func() []Rule {
	var out []Rule
	for _, p := range Platforms {
		for _, b := range bases {
			types := b.on[p.Key]
			if len(types) == 0 {
				continue
			}
			steps := b.cmd[p.Key]
			if steps == nil {
				steps = b.steps
			}
			plain := b.steps
			if plain == nil {
				plain = steps
			}
			out = append(out, Rule{ID: fmt.Sprintf("%s-%d", prefix[p.Key], b.num), Platform: p.Key, Kind: b.kind, Name: b.name, Check: b.check, Severity: b.severity, Category: b.category,
				About: b.about, Risk: b.risk, Fix: b.fix, RiskLevel: b.lvl, Types: types, Tags: b.tags, Steps: steps, Plain: plain})
		}
	}
	return out
}()

var byID = func() map[string]*Rule {
	m := map[string]*Rule{}
	for i := range Rules {
		m[Rules[i].ID] = &Rules[i]
	}
	return m
}()

// RuleByID finds a check.
func RuleByID(id string) *Rule { return byID[id] }
