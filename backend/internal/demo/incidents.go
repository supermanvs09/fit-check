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

//go:embed incidents.sql
var incidentTables string

// IncidentTables makes the empty tables of the threat detection in a schema.
// In a real database the detection engine makes them.
func IncidentTables(ctx context.Context, db *store.DB, s store.Schema) error {
	if _, err := db.Pool.Exec(ctx, strings.ReplaceAll(incidentTables, "{{schema}}", s.String())); err != nil {
		return err
	}
	db.ForgetIncidents(s)
	return nil
}

type attack struct {
	id, title, about, priority, status, into string
	start                                    time.Duration // before now
	night                                    time.Duration // or at this time of yesterday
	fired                                    []fired
	todo                                     []measure
	hops                                     [][4]string // from, to, account, how
	near, because                            string      // a related incident
	closed                                   time.Duration
}

type fired struct {
	after                                            time.Duration // since the start
	rule, name, severity, mitre, technique, platform string
	actor, mail                                      string
	entities                                         map[string]any
	about, command                                   string
	times                                            int
	category                                         string
	native, kind                                     string // of the account: user, service_account, computer, app, ip
	victims                                          []string
}

type measure struct {
	name, about, target, kind string
	auto                      bool
	status                    string
	after                     time.Duration
	by, wrong                 string
}

const (
	minute = time.Minute
	sid    = "S-1-5-21-3623811015-3361044348-30300820-"
)

type at = map[string]any

var attacks = []attack{
	{id: "INC-2041", priority: "P1", status: "OPEN", start: 5*time.Hour + 20*minute, title: "Domain passwords copied from DC01 with a cracked service account",
		about: "One address tried a few passwords on many accounts until one let it in. From there a service account was cracked, used to move to two servers, and every password hash of the domain was copied. A ticket forged with them was used soon after.",
		fired: []fired{
			{0, "AD-SPRAY-01", "Password spray against many accounts", "high", "T1110.003", "Password Spraying", "active_directory", "10.20.8.114", "", at{"source_ip": "10.20.8.114", "source_host": "WS-0114", "target_host": "DC01"}, "46 accounts, 3 passwords each, within nine minutes. All failed but one.", "", 138, "Active Directory: Credential Attacks", "", "ip", []string{"a.khan", "c.martin", "d.osei", "g.okafor", "h.suzuki", "i.duarte", "j.weber", "l.bianchi", "m.bell", "p.devries"}},
			{11 * minute, "AD-LOGON-07", "Sign-in right after many failures", "high", "T1078.002", "Domain Accounts", "active_directory", sid + "1184#j.weber", "jonas.weber@aster.example", at{"source_ip": "10.20.8.114", "source_host": "WS-0114", "target_host": "DC01"}, "The first success from an address that had failed 138 times.", "", 1, "Active Directory: Credential Attacks", "7c1b0e52-6a0f-4a6e-9f0b-d2c1a9f0e114", "user", nil},
			{26 * minute, "AD-LDAP-03", "All accounts and groups listed over LDAP", "medium", "T1087.002", "Domain Account Discovery", "active_directory", sid + "1184#j.weber", "jonas.weber@aster.example", at{"source_host": "WS-0114", "target_host": "DC01"}, "4,210 objects read in one query, asking for accounts that have a service name.", "", 6, "Active Directory: Discovery", "7c1b0e52-6a0f-4a6e-9f0b-d2c1a9f0e114", "user", nil},
			{34 * minute, "AD-KERB-02", "Kerberoasting", "critical", "T1558.003", "Kerberoasting", "active_directory", sid + "1184#j.weber", "jonas.weber@aster.example", at{"source_host": "WS-0114", "target_host": "DC01", "target_user": "svc-backup"}, "Tickets for 12 service accounts asked for in a row, with the old RC4 encryption that can be cracked offline.", "Rubeus.exe kerberoast /rc4opsec /outfile:t.txt", 12, "Active Directory: Credential Attacks", "7c1b0e52-6a0f-4a6e-9f0b-d2c1a9f0e114", "user", nil},
			{97 * minute, "AD-LAT-04", "Service account signs in at a new machine", "high", "T1021.002", "SMB/Windows Admin Shares", "active_directory", sid + "2210#svc-backup", "", at{"source_host": "WS-0114", "source_ip": "10.20.8.114", "target_host": "FS-02"}, "svc-backup has only ever signed in from BKP-01.", "", 2, "Active Directory: Lateral Movement", "f2aa7d10-22be-4a08-8a5a-5b7b1f6d2210", "service_account", nil},
			{109 * minute, "AD-LAT-04", "Service account signs in at a new machine", "high", "T1021.002", "SMB/Windows Admin Shares", "active_directory", sid + "2210#svc-backup", "", at{"source_host": "FS-02", "target_host": "SQL-01"}, "", "", 1, "Active Directory: Lateral Movement", "f2aa7d10-22be-4a08-8a5a-5b7b1f6d2210", "service_account", nil},
			{118 * minute, "AD-CRED-05", "Memory of LSASS read", "critical", "T1003.001", "LSASS Memory", "active_directory", sid + "2210#svc-backup", "", at{"source_host": "SQL-01", "target_host": "SQL-01"}, "The process that holds the passwords of signed-in people was dumped to a file.", `rundll32.exe comsvcs.dll, MiniDump 668 C:\Windows\Temp\s.dmp full`, 1, "Active Directory: Credential Attacks", "f2aa7d10-22be-4a08-8a5a-5b7b1f6d2210", "service_account", nil},
			{131 * minute, "AD-PRIV-02", "Account added to Backup Operators", "high", "T1098", "Account Manipulation", "active_directory", sid + "1120#adm.novak", "viktor.novak@aster.example", at{"source_host": "SQL-01", "target_host": "DC01", "target_user": "svc-backup"}, "Done with an administrator account that was signed in on SQL-01.", "", 1, "Active Directory: Privilege Escalation", "0b6ce02a-31d6-4b2f-8c41-90a7ffb11120", "user", nil},
			{146 * minute, "AD-REPL-01", "Passwords of the domain replicated (DCSync)", "critical", "T1003.006", "DCSync", "active_directory", sid + "2210#svc-backup", "", at{"source_host": "SQL-01", "source_ip": "10.20.4.31", "target_host": "DC01"}, "A machine that is no domain controller asked for a copy of all password hashes.", "lsadump::dcsync /domain:aster.example /all", 3, "Active Directory: Credential Attacks", "f2aa7d10-22be-4a08-8a5a-5b7b1f6d2210", "service_account", nil},
			{158 * minute, "AD-KRB-07", "Ticket that no domain controller gave out", "critical", "T1558.001", "Golden Ticket", "active_directory", sid + "500#Administrator", "", at{"source_host": "SQL-01", "source_ip": "10.20.4.31", "target_host": "DC01"}, "A ticket for Administrator, valid for ten years. It was made with the hash of krbtgt.", "", 2, "Active Directory: Persistence", "3f0a1c77-0b0e-4a52-9a53-1f1f8d6b0500", "user", nil},
		},
		todo: []measure{
			{"Block the address", "Every sign-in from 10.20.8.114 is refused.", "10.20.8.114", "ip", true, "EXECUTED", 12 * minute, "engine", ""},
			{"Disable the account", "Nobody can sign in with it until it is enabled again.", "j.weber", "user", true, "EXECUTED", 35 * minute, "engine", ""},
			{"Disable the account", "The nightly backup stops until it has a new password.", "svc-backup", "service_account", false, "PENDING", 0, "", ""},
			{"Isolate the machine", "Only the security team can reach it.", "SQL-01", "computer", false, "FAILED", 150 * minute, "aisha.khan@aster.example", "The agent on SQL-01 did not answer"},
			{"Reset krbtgt twice", "Ends every ticket that was made with the copied hashes.", "krbtgt", "user", false, "PENDING", 0, "", ""},
		},
		hops: [][4]string{{"WS-0114", "DC01", "j.weber", "LDAP"}, {"WS-0114", "FS-02", "svc-backup", "SMB"}, {"FS-02", "SQL-01", "svc-backup", "SMB"}, {"SQL-01", "DC01", "svc-backup", "DRSUAPI"}},
		near: "INC-2043", because: "both touch the account viktor.novak"},
	{id: "INC-2043", priority: "P1", status: "OPEN", start: 2*time.Hour + 5*minute, title: "Okta administrator made after repeated push requests",
		about: "Someone who knew the password kept sending push requests until one was accepted. Fourteen minutes later a service account had administrator rights and a new token.",
		fired: []fired{
			{0, "OKTA-MFA-02", "Many push requests in a row", "high", "T1621", "Multi-Factor Authentication Request Generation", "okta", "Viktor Novak", "viktor.novak@aster.example", at{"source_ip": "185.220.101.47", "country": "NL", "target": "Okta Verify"}, "31 requests in twelve minutes, 30 refused, the last one accepted.", "", 31, "Okta: Credential Attacks", "0395cd6a-user", "user", nil},
			{12 * minute, "OKTA-GEO-01", "First sign-in from a country", "high", "T1078.004", "Cloud Accounts", "okta", "Viktor Novak", "viktor.novak@aster.example", at{"source_ip": "185.220.101.47", "country": "NL", "target": "Okta admin console"}, "Never seen from the Netherlands or from this network before.", "", 1, "Okta: Initial Access", "0395cd6a-user", "user", nil},
			{26 * minute, "OKTA-PRIV-01", "Super administrator granted", "critical", "T1098.003", "Additional Cloud Roles", "okta", "Viktor Novak", "viktor.novak@aster.example", at{"source_ip": "185.220.101.47", "country": "NL", "target_user": "svc-okta-terraform"}, "The role was given to a service account outside of the change window.", "", 1, "Okta: Privilege Escalation", "0395cd6a-user", "user", nil},
			{29 * minute, "OKTA-TOK-01", "API token made for a service account", "high", "T1098.001", "Additional Cloud Credentials", "okta", "svc-okta-terraform", "", at{"source_ip": "185.220.101.47", "country": "NL", "target": "API token ci-sync"}, "", "", 1, "Okta: Persistence", "00u9svc", "service_account", nil},
			{41 * minute, "OKTA-LOG-03", "Log streaming switched off", "critical", "T1562.008", "Disable or Modify Cloud Logs", "okta", "svc-okta-terraform", "", at{"source_ip": "185.220.101.47", "country": "NL", "target": "Log stream to siem-log-reader"}, "Your log reader stops receiving events of this organization.", "", 1, "Okta: Defense Evasion", "00u9svc", "service_account", nil},
		},
		todo: []measure{
			{"End all sessions", "Signed out on every device.", "Viktor Novak", "user", true, "EXECUTED", 27 * minute, "engine", ""},
			{"Take away the administrator role", "Back to the rights it had this morning.", "svc-okta-terraform", "service_account", false, "PENDING", 0, "", ""},
			{"Revoke the API token", "Token ci-sync stops working at once.", "svc-okta-terraform", "service_account", false, "PENDING", 0, "", ""},
		}},
	{id: "INC-2038", priority: "P2", status: "OPEN", start: 27 * time.Hour, title: "Consent to an unknown app, then mail read through it",
		about: "A person agreed to what looked like a document viewer. The app got a secret of its own and read mail with it.",
		fired: []fired{
			{0, "ENTRA-CONSENT-01", "Consent to an app nobody knows", "high", "T1528", "Steal Application Access Token", "entra", "Chloe Martin", "chloe.martin@aster.example", at{"source_ip": "88.99.14.20", "country": "DE", "target": "Docu Viewer Pro"}, "Mail.Read and offline access, from an app that was registered yesterday.", "", 1, "Entra: Credential Attacks", "46de77e5-user", "user", nil},
			{52 * minute, "ENTRA-APP-04", "Secret added to an application", "critical", "T1098.001", "Additional Cloud Credentials", "entra", "invoice-approval", "", at{"source_ip": "45.83.220.9", "country": "RO", "target": "invoice-approval"}, "A second secret, valid for two years, beside the one your pipeline uses.", "", 1, "Entra: Persistence", "5b7a13aa-f69a-48b4-9fea-0007b8fd4a1d", "app", nil},
			{70 * minute, "ENTRA-MAIL-02", "Mailboxes read by an application", "high", "T1114.002", "Remote Email Collection", "entra", "invoice-approval", "", at{"source_ip": "45.83.220.9", "country": "RO", "target": "Mailbox of finance"}, "1,840 messages in twenty minutes.", "", 9, "Entra: Collection", "5b7a13aa-f69a-48b4-9fea-0007b8fd4a1d", "app", nil},
		},
		todo: []measure{
			{"Remove the consent", "Docu Viewer Pro loses its access.", "Chloe Martin", "user", true, "EXECUTED", 3 * minute, "engine", ""},
			{"Remove the new secret", "The secret of your pipeline stays.", "invoice-approval", "app", false, "EXECUTED", 180 * minute, "aisha.khan@aster.example", ""},
			{"Tell the owners of the mailboxes", "Finance has to know what was read.", "finance", "user", false, "PENDING", 0, "", ""},
		}},
	{id: "INC-2035", priority: "P3", status: "OPEN", start: 52 * time.Hour, title: "Client secret of a Ping application guessed",
		about: "Many wrong secrets for one application, then a right one from the same network.",
		fired: []fired{
			{0, "PING-BRUTE-01", "Many wrong client secrets", "medium", "T1110.001", "Password Guessing", "ping", "customer-export", "", at{"source_ip": "91.219.236.12", "country": "UA"}, "612 tries in one hour.", "", 612, "Ping: Credential Attacks", "2c791a31-f47f-4841-910b-0001b25001a5", "app", nil},
			{64 * minute, "PING-TOK-02", "Token issued after many failures", "critical", "T1078.004", "Cloud Accounts", "ping", "customer-export", "", at{"source_ip": "91.219.236.12", "country": "UA", "target": "Customer directory"}, "", "", 2, "Ping: Initial Access", "2c791a31-f47f-4841-910b-0001b25001a5", "app", nil},
		},
		todo: []measure{{"Change the client secret", "Your export job needs the new one.", "customer-export", "app", false, "EXECUTED", 95 * minute, "priya.nair@aster.example", ""}, {"Block the address", "Refused for every application.", "91.219.236.12", "ip", true, "EXECUTED", 65 * minute, "engine", ""}}},
	{id: "INC-2019", priority: "P2", status: "RESOLVED", start: 9 * 24 * time.Hour, closed: 9*24*time.Hour - 6*time.Hour, title: "Sign-in from two countries, then rules in the mailbox",
		about: "The session of a person was taken over with a stolen cookie.",
		fired: []fired{
			{0, "ENTRA-GEO-02", "Two countries within an hour", "critical", "T1550.004", "Web Session Cookie", "entra", "Tomas Reyes", "tomas.reyes@aster.example", at{"source_ip": "103.21.244.8", "country": "SG"}, "", "", 1, "Entra: Initial Access", "717a468c-user", "user", nil},
			{18 * minute, "ENTRA-MAIL-01", "Rule that hides mail", "high", "T1564.008", "Email Hiding Rules", "entra", "Tomas Reyes", "tomas.reyes@aster.example", at{"source_ip": "103.21.244.8", "country": "SG", "target": "Mailbox"}, "", "", 1, "Entra: Defense Evasion", "717a468c-user", "user", nil},
		},
		todo: []measure{{"End all sessions", "", "Tomas Reyes", "user", true, "EXECUTED", 2 * minute, "engine", ""}, {"Ask for a new password", "", "Tomas Reyes", "user", false, "EXECUTED", 70 * minute, "aisha.khan@aster.example", ""}}},
	{id: "INC-2007", priority: "P3", status: "RESOLVED", start: 17 * 24 * time.Hour, closed: 16 * 24 * time.Hour, title: "Old helpdesk app used from a new network",
		fired: []fired{{0, "OKTA-APP-02", "Service app signs in from a new network", "critical", "T1078.004", "Cloud Accounts", "okta", "helpdesk-automation", "", at{"source_ip": "52.17.90.3", "country": "IE"}, "It turned out to be the new address of the vendor.", "", 4, "Okta: Initial Access", "0oa3old", "app", nil}},
		todo:  []measure{{"Suspend the app", "", "helpdesk-automation", "app", false, "EXECUTED", 200 * minute, "aisha.khan@aster.example", ""}}},
	{id: "INC-2040", priority: "P1", status: "OPEN", night: 2*time.Hour + 14*minute, title: "Leaked key of svc-jenkins-deploy used from Brazil",
		about: "A key that still stands in the code of aster-retail/web was used from a network nobody knows. It listed what it may open and read the key of your payment service. A second key was asked for and refused.",
		fired: []fired{
			{0, "AWS-KEY-01", "Access key used from a new country", "critical", "T1078.004", "Cloud Accounts", "aws", "svc-jenkins-deploy", "", at{"source_ip": "102.129.145.7", "country": "BR", "target": "Account Production"}, "This key has only ever been used from your build server.", "", 2, "AWS: Initial Access", "svc-jenkins-deploy", "service_account", nil},
			{3 * minute, "AWS-DISC-02", "Secrets listed by an account that never did", "medium", "T1580", "Cloud Infrastructure Discovery", "aws", "svc-jenkins-deploy", "", at{"source_ip": "102.129.145.7", "country": "BR", "target": "Secrets Manager"}, "", "", 2, "AWS: Discovery", "svc-jenkins-deploy", "service_account", nil},
			{6 * minute, "AWS-SEC-03", "Secret read from an unknown network", "critical", "T1555.006", "Cloud Secrets Management Stores", "aws", "svc-jenkins-deploy", "", at{"source_ip": "102.129.145.7", "country": "BR", "target": "payments/stripe-key"}, "The key of your payment service. Nobody but payments-api reads it.", "", 1, "AWS: Credential Attacks", "svc-jenkins-deploy", "service_account", nil},
		},
		todo: []measure{
			{"Block the address", "Refused by the policy of your organization.", "102.129.145.7", "ip", true, "EXECUTED", 20 * minute, "engine", ""},
			{"Deactivate the access key", "Your build server needs a new one first.", "svc-jenkins-deploy", "service_account", false, "PENDING", 0, "", ""},
			{"Change every secret that was read", "Make a new key at the payment service, then store it.", "payments/stripe-key", "secret", false, "PENDING", 0, "", ""},
		}},
	{id: "INC-2036", priority: "P2", status: "OPEN", start: 3*24*time.Hour + 5*time.Hour, title: "Token of a pod used from outside of prod-eks-1",
		about: "The token of external-secrets was used from another network. It read the secrets of all namespaces, among them the token of argocd-controller, and with that a privileged pod was started.",
		fired: []fired{
			{0, "K8S-SA-01", "Service account token used from outside", "high", "T1078.004", "Cloud Accounts", "kubernetes", "external-secrets", "", at{"source_ip": "45.140.17.61", "country": "NL", "target": "prod-eks-1"}, "Until now this token was only used inside of the cluster.", "", 4, "Kubernetes: Initial Access", "external-secrets", "service_account", nil},
			{4 * minute, "K8S-DISC-01", "Rights and namespaces listed", "medium", "T1613", "Container and Resource Discovery", "kubernetes", "external-secrets", "", at{"source_ip": "45.140.17.61", "country": "NL", "target": "All namespaces"}, "", "", 11, "Kubernetes: Discovery", "external-secrets", "service_account", nil},
			{9 * minute, "K8S-SEC-02", "Secrets of all namespaces read", "critical", "T1552.007", "Container API", "kubernetes", "external-secrets", "", at{"source_ip": "45.140.17.61", "country": "NL", "target": "argocd-token-x7k2p and 5 more"}, "Six secrets, one of them the token of an administrator.", "", 6, "Kubernetes: Credential Attacks", "external-secrets", "service_account", nil},
			{26 * minute, "K8S-POD-04", "Privileged pod started", "critical", "T1610", "Deploy Container", "kubernetes", "argocd-controller", "", at{"source_ip": "45.140.17.61", "country": "NL", "target": "Namespace batch"}, "The pod may use the disk and the processes of the server below it.", "", 1, "Kubernetes: Execution", "argocd-controller", "service_account", nil},
		},
		todo: []measure{
			{"Delete the pod", "", "Namespace batch", "workload", true, "EXECUTED", 28 * minute, "engine", ""},
			{"Revoke the token", "The pod gets a new one by itself.", "external-secrets", "service_account", false, "EXECUTED", 90 * minute, "daniel.osei@aster.example", ""},
			{"Revoke the token", "Releases stop until Argo CD has a new one.", "argocd-controller", "service_account", false, "PENDING", 0, "", ""},
		}},
	{id: "INC-2031", priority: "P2", status: "RESOLVED", start: 6*24*time.Hour + 4*time.Hour, closed: 5*24*time.Hour + 20*time.Hour, title: "Build of the web shop changed with the token of aster-bot",
		about: "The classic token of aster-bot cloned the private code and changed a workflow. The build then took the release role in AWS. Nothing was released.",
		fired: []fired{
			{0, "GH-TOK-01", "Token used from a new network", "high", "T1078.004", "Cloud Accounts", "github", "aster-bot", "", at{"source_ip": "193.32.162.40", "country": "RO", "target": "aster-bot classic token"}, "", "", 3, "GitHub: Initial Access", "aster-bot", "service_account", nil},
			{5 * minute, "GH-CLONE-02", "All repositories cloned", "high", "T1213.003", "Code Repositories", "github", "aster-bot", "", at{"source_ip": "193.32.162.40", "country": "RO", "target": "4 repositories"}, "Four repositories within three minutes.", "", 4, "GitHub: Collection", "aster-bot", "service_account", nil},
			{31 * minute, "GH-WF-03", "Workflow changed on a new branch", "critical", "T1677", "Poisoned Pipeline Execution", "github", "aster-bot", "", at{"source_ip": "193.32.162.40", "country": "RO", "target": "web/deploy.yml"}, "A step was added that sends what the build knows to another address.", "", 1, "GitHub: Execution", "aster-bot", "service_account", nil},
			{34 * minute, "GH-OIDC-01", "Cloud role taken from an unusual branch", "critical", "T1199", "Trusted Relationship", "github", "web/deploy.yml", "", at{"target": "github-actions-deploy"}, "The role in AWS trusts every branch of the repository.", "", 1, "GitHub: Privilege Escalation", "web/deploy.yml", "app", nil},
		},
		todo: []measure{
			{"Revoke the token", "", "aster-bot", "service_account", true, "EXECUTED", 36 * minute, "engine", ""},
			{"Take back the change of the workflow", "", "web/deploy.yml", "app", false, "EXECUTED", 70 * minute, "daniel.osei@aster.example", ""},
			{"End all sessions", "Of the role in AWS.", "github-actions-deploy", "app", false, "EXECUTED", 75 * minute, "daniel.osei@aster.example", ""},
		}},
	{id: "INC-2042", priority: "P2", status: "MERGED", into: "INC-2041", start: 4 * time.Hour, title: "LSASS read on SQL-01"},
	{id: "INC-2044", priority: "P4", status: "OPEN", start: 80 * minute, title: "Wrong passwords for one person",
		fired: []fired{{0, "OKTA-BRUTE-01", "Many wrong passwords", "low", "T1110.001", "Password Guessing", "okta", "Grace Okafor", "grace.okafor@aster.example", at{"source_ip": "10.20.9.77", "country": "DE"}, "From the office, after a holiday.", "", 9, "Okta: Credential Attacks", "01785701-user", "user", nil}}},
}

// alone are rules that fired and belong to no incident.
var alone = []fired{
	{31 * time.Hour, "AD-CFG-02", "Password that never ends was set", "medium", "T1098", "Account Manipulation", "active_directory", "svc-print", "", at{"source_host": "ADM-03", "target_host": "DC02"}, "", "", 1, "Active Directory: Persistence", "aa0e9f43-0d1c-4f1e-b7de-61e7d30c2231", "service_account", nil},
	{44 * time.Hour, "OKTA-APP-05", "App may do more than before", "medium", "T1098.003", "Additional Cloud Roles", "okta", "workday-sync", "", at{"target": "okta.users.manage"}, "", "", 1, "Okta: Privilege Escalation", "0oa2hr", "app", nil},
	{70 * time.Hour, "ENTRA-SP-03", "Service principal signs in at night", "low", "T1078.004", "Cloud Accounts", "entra", "hr-sync", "", at{"source_ip": "20.50.2.14", "country": "NL"}, "", "", 3, "Entra: Initial Access", "55f113c4-a8e7-4315-9bde-0013673a8fda", "app", nil},
	{6 * 24 * time.Hour, "PING-ADM-01", "New administrator in the environment", "high", "T1098.003", "Additional Cloud Roles", "ping", "fraud-check", "", at{"target": "Environment admin"}, "", "", 1, "Ping: Privilege Escalation", "2af917d4-a60c-485d-9f93-0003cc5014df", "app", nil},
}

// answer is how soon the example wants an incident looked at.
var answer = map[string]time.Duration{"P1": 4 * time.Hour, "P2": 8 * time.Hour, "P3": 24 * time.Hour, "P4": 72 * time.Hour}

var worth = map[string]int{"critical": 100, "high": 75, "medium": 50, "low": 25}

// incidents stores what the detection engine of the example found.
func (w *world) incidents(ctx context.Context, db *store.DB, t *store.Tenant) error {
	if err := IncidentTables(ctx, db, t.Schema); err != nil {
		return err
	}
	now := w.today
	return db.Tx(ctx, func(tx pgx.Tx) error {
		put := func(table, cols string, args ...any) error {
			marks := make([]string, len(args))
			for i := range args {
				marks[i] = fmt.Sprintf("$%d", i+1)
			}
			_, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {"+table+"} ("+cols+") VALUES ("+strings.Join(marks, ",")+")"), args...)
			if err != nil {
				return fmt.Errorf("%s: %w", table, err)
			}
			return nil
		}
		type row struct {
			fired
			first, last time.Time
			times       int
			incidents   []string
			alerts      []string
			open        bool
			closed      any
		}
		found, order := map[string]*row{}, []string{}
		fire := func(f fired, at time.Time, incident any, open bool, closed any) error {
			id := "ALR-" + strings.ToUpper(ids.Hash(f.rule, f.actor, at.Format(time.RFC3339))[:8])
			if err := put("itdr_alerts", "alert_id, tenant_id, session_id, incident_id, rule_id, rule_name, severity, mitre_id, technique_name, is_critical_activity, actor_name, actor_email, entities, command_line, occurrence_count, first_seen, last_seen, category_id, log_source",
				id, t.ID, "SES-"+id[4:], incident, f.rule, f.name, strings.ToUpper(f.severity), f.mitre, f.technique, f.severity == "critical", f.actor, f.mail, f.entities, f.command, f.times, at, at.Add(time.Duration(min(f.times-1, 9))*minute), f.category, f.category); err != nil {
				return err
			}
			key := f.platform + f.rule + f.actor
			r := found[key]
			if r == nil {
				r = &row{fired: f, first: at, last: at, closed: closed}
				found[key], order = r, append(order, key)
			}
			r.times, r.open, r.alerts = r.times+f.times, r.open || open, append(r.alerts, id)
			if at.After(r.last) {
				r.last = at
			}
			if s, ok := incident.(string); ok {
				r.incidents = append(r.incidents, s)
			}
			return nil
		}
		for _, a := range attacks {
			start, critical := now.Add(-a.start), 0
			if a.night > 0 {
				start = now.UTC().Truncate(24*time.Hour).AddDate(0, 0, -1).Add(a.night)
			}
			last := start
			for _, f := range a.fired {
				last = start.Add(f.after)
				if f.severity == "critical" {
					critical++
				}
			}
			var closed, by, into any
			if a.closed > 0 {
				closed, by = now.Add(-a.closed), "aisha.khan@aster.example"
			}
			if a.into != "" {
				into, critical = a.into, 1
			}
			if err := put("itdr_correlated_incidents", "tenant_id, incident_id, title, priority, status, first_seen, last_seen, critical_activity_count, merged_into, resolved_at, resolved_by, sla_due_at", t.ID, a.id, a.title, a.priority, a.status, start, last, critical, into, closed, by, start.Add(answer[a.priority])); err != nil {
				return err
			}
			for _, f := range a.fired {
				if err := fire(f, start.Add(f.after), a.id, a.status == "OPEN", closed); err != nil {
					return err
				}
			}
			state := "COMPLETED"
			say := func(kind, text string, who any, at time.Time) error {
				return put("itdr_incident_activity", "incident_id, kind, title, actor, at, status", a.id, kind, text, who, at, state)
			}
			told := []string{"Incident opened"}
			if a.into == "" && a.priority != "P4" {
				told = []string{"Critical alert raised", "Security team told", "Ticket made for " + a.id, "Analyst on duty called", "Owners of the accounts told", "Threat hunting asked to look for more"}
			}
			for i, x := range told {
				if state = "COMPLETED"; i > 3 && a.closed == 0 {
					state = "IN_PROGRESS"
				}
				if err := say("NOTIFICATION", x, "engine", start.Add(time.Duration(30+20*i)*time.Second)); err != nil {
					return err
				}
			}
			state = "COMPLETED"
			if a.into != "" {
				if err := say("MERGED", "Same attack as "+a.into, "engine", start.Add(10*minute)); err != nil {
					return err
				}
			}
			for i, m := range a.todo {
				var at, who, wrong any
				if m.after > 0 {
					at, who = start.Add(m.after), m.by
					text := m.name + ": " + m.target
					if state = "COMPLETED"; m.wrong != "" {
						wrong, text, state = m.wrong, text+" failed. "+m.wrong, "FAILED"
					}
					if err := say(map[bool]string{true: "AUTO_MITIGATION", false: "MITIGATION"}[m.auto], text, m.by, start.Add(m.after)); err != nil {
						return err
					}
				}
				if err := put("itdr_incident_mitigations", "incident_id, technique_id, technique_key, action, label, detail, targets, mode, step_order, status, executed_at, executed_by, error", a.id, i+1, fmt.Sprintf("step-%d", i+1), strings.ToUpper(strings.ReplaceAll(m.name, " ", "_")), m.name, m.about,
					[]map[string]string{{"type": m.kind, "value": m.target}}, map[bool]string{true: "AUTO", false: "MANUAL"}[m.auto], i+1, m.status, at, who, wrong); err != nil {
					return err
				}
			}
			state = "COMPLETED"
			if a.closed > 0 {
				if err := say("RESOLVED", "Incident resolved", by, now.Add(-a.closed)); err != nil {
					return err
				}
			}
			for i, h := range a.hops {
				if err := put("itdr_movement_hops", "hop_id, incident_id, source_host, target_host, account, protocol, occurred_at", fmt.Sprintf("%s-H%d", a.id, i+1), a.id, h[0], h[1], h[2], h[3], start.Add([]time.Duration{26, 97, 109, 146}[i%4]*minute)); err != nil {
					return err
				}
			}
			if a.near != "" {
				if err := put("itdr_incident_relations", "relation_id, tenant_id, incident_a, incident_b, shared_key, reason", "REL-"+a.id, t.ID, a.id, a.near, a.id+"/"+a.near, a.because); err != nil {
					return err
				}
			}
		}
		for _, f := range alone {
			if err := fire(f, now.Add(-f.after), nil, true, nil); err != nil {
				return err
			}
		}
		for _, k := range order {
			r := found[k]
			name := r.actor
			if _, after, ok := strings.Cut(name, "#"); ok {
				name = after
			}
			status, closed, class := "OPEN", any(nil), "NHI"
			if !r.open {
				status, closed = "RESOLVED", r.closed
			}
			if r.kind == "user" {
				class = "HI"
			}
			var victims, number, native any
			if r.victims != nil {
				victims, number = r.victims, 46
			}
			if r.native != "" {
				native = r.native
			}
			if err := put("itdr_findings", "finding_key, tenant_id, platform, scope_id, native_id, subject_name, subject_type, principal_type, identity_class, rule_id, rule_name, rule_category, severity, risk_score, title, description, status, first_seen, last_seen, resolved_at, scan_count, evidence, affected_subjects, affected_count",
				ids.Hash(t.ID, k), t.ID, r.platform, map[string]string{"active_directory": "aster.example", "okta": "aster.okta.example", "aws": "111122223333", "kubernetes": "prod-eks-1", "github": "aster-retail", "entra": "7b1f0c52-3f0e-4a57-9d3e-0c9f3f7d2a11", "ping": "b4d2a7c1-55f3-4f0a-8a77-6f0d5b1f9e23"}[r.platform], native, name, r.kind, r.kind, class, r.rule, r.name, r.category,
				strings.ToUpper(r.severity[:1])+r.severity[1:], worth[r.severity], r.name, r.about, status, r.first, r.last, closed, r.times, map[string]any{"incident_ids": r.incidents, "alert_ids": r.alerts, "mitre_id": r.mitre, "technique": r.technique, "command_line": r.command, "entities": r.entities}, victims, number); err != nil {
				return err
			}
		}
		return nil
	})
}
