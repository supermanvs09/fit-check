package catalog

import (
	"slices"
	"strings"
)

// Attack is one move of an attacker on one kind of platform: what it is, what
// is gained by it, and which moves it opens. The moves of an incident, one
// after the other, are its story; what the last ones open is what may come.
//
// The order comes from what was seen in real cases and published, see
// docs/ATTACKS.md. It says what usually follows and not what will follow.
type Attack struct {
	Key      string `json:"key"`
	Name     string `json:"name"`
	Platform string `json:"platform"`
	Mitre    string `json:"mitre_id"`
	About    string `json:"about"`
	Gain     string `json:"gain"`  // what the attacker has afterwards
	Watch    string `json:"watch"` // where it shows
	Holds    []Hold `json:"holds"` // all of these together hold it back

	Also []string `json:"-"` // further numbers of ATT&CK it is reported with
	Next []string `json:"-"` // what it opens, the usual first
}

// Hold is something that has to be done against an attack. Kind says which
// mitigation of an incident does it, see KindOf; several stand with a |.
type Hold struct {
	Kind string `json:"kind"`
	Text string `json:"text"`
	// Later is true for something the attacker does not have before this
	// attack. What was done earlier to another thing does not hold it back.
	Later bool `json:"later"`
}

var laterKinds = []string{"secrets", "extra", "trust", "workflow", "logs", "rule", "device", "certificate"}

// alike are platforms that are attacked the same way.
var alike = map[string]string{
	"gitlab": "github", "bitbucket": "github", "azure_devops": "github", "codecommit": "github", "jenkins": "github",
	"azure": "entra", "microsoft_365": "entra", "office365": "entra", "ad": "active_directory", "gke": "kubernetes", "eks": "kubernetes", "aks": "kubernetes",
	"mysql": "postgres", "mssql": "postgres", "oracle": "postgres", "mongodb": "postgres", "snowflake": "postgres", "redis": "postgres", "kafka": "postgres", "rabbitmq": "postgres", "kong": "ping",
}

// Alike is the platform whose attacks also fit this one, itself if none does.
func Alike(platform string) string {
	if p := alike[platform]; p != "" {
		return p
	}
	return platform
}

// AttackOf finds the attack that a detection rule reports, by the platform and
// the number of ATT&CK, first the exact one and then its family. Nil if there
// is none.
func AttackOf(platform, technique string) *Attack {
	id := strings.ToUpper(strings.TrimSpace(technique))
	if id == "" {
		return nil
	}
	platform = Alike(platform)
	family, _, _ := strings.Cut(id, ".")
	for _, id := range []string{id, family} {
		for i := range attacks {
			if a := &attacks[i]; a.Platform == platform && slices.Contains(a.Also, id) {
				return a
			}
		}
	}
	return nil
}

// How far an attack brings the attacker. The steps of an incident are put
// together by it, so that a long attack reads as a few chapters.
const (
	In      = 1 + iota // a first account, key or token, and a look around
	Further            // more accounts, keys and machines
	Admin              // the rights of an administrator
	Control            // everything: the domain, the tenant, every application
	Damage             // data taken, changed or destroyed
)

var reach = func() map[string]int {
	m := map[string]int{}
	for far, keys := range map[int]string{
		In:      "ad.spray ad.valid ad.discover entra.spray entra.mfa entra.valid entra.cookie entra.consent entra.device entra.discover entra.logs aws.key aws.explore aws.trail okta.guess okta.mfa okta.valid okta.logs ping.guess ping.token k8s.token k8s.explore gh.token gcp.key gcp.explore gcp.logs vault.token db.valid",
		Further: "ad.kerberoast ad.asrep ad.move ad.pth ad.ptt ad.silver entra.secret entra.keys entra.mailrule aws.newkey aws.user aws.assume aws.meta aws.secrets aws.lambda ping.secret ping.directory ping.reuse k8s.secrets k8s.pod gh.secrets gh.workflow gh.ci gh.oidc gh.key gcp.newkey gcp.impersonate gcp.secrets vault.read",
		Admin:   "ad.lsass ad.group ad.adcs ad.entraconnect entra.approle entra.role entra.policy aws.policy okta.role okta.token okta.reset okta.policy ping.role k8s.binding k8s.node gh.protect gcp.role vault.policy db.role",
		Control: "ad.ntds ad.dcsync ad.golden ad.goldencert ad.adminsd ad.dcshadow ad.sid ad.skeleton ad.gpo entra.fed entra.azure okta.idp okta.apps ping.idp ping.signin k8s.cloud",
		Damage:  "ad.data ad.ransom entra.mail entra.bec entra.files entra.blob entra.destroy aws.s3 aws.share aws.ransom aws.mine okta.data ping.data k8s.mine k8s.destroy gh.clone gh.release gh.publish gcp.bucket gcp.mine gcp.destroy db.copy db.delete",
	} {
		for _, k := range strings.Fields(keys) {
			m[k] = far
		}
	}
	return m
}()

// ReachOf says how far this attack brings the attacker. One that is not in
// the catalogue is judged by its stage.
func ReachOf(key, stage string) int {
	if far := reach[key]; far > 0 {
		return far
	}
	switch stage {
	case "lateral_movement", "persistence", "execution":
		return Further
	case "privilege_escalation":
		return Admin
	case "collection", "exfiltration", "impact":
		return Damage
	}
	return In
}

// Does says whether a mitigation with this name does what is asked for.
func (h Hold) Does(name string) bool {
	k := KindOf(name)
	return k != "" && slices.Contains(strings.Split(h.Kind, "|"), k)
}

// AttackBy is the attack with this key.
func AttackBy(key string) *Attack { return byKey[key] }

var byKey = func() map[string]*Attack {
	m := make(map[string]*Attack, len(attacks))
	for i := range attacks {
		m[attacks[i].Key] = &attacks[i]
	}
	return m
}()

// Attacks lists all of them.
func Attacks() []Attack { return attacks }

// KindOf reads from the words of a mitigation what it does. Detection engines
// name them freely: "Disable the account", "RESET_KRBTGT". Empty if the words
// do not say it; blocking an address is on purpose not among them, because an
// attacker who holds a password comes back from another one.
func KindOf(name string) string {
	s := strings.ToLower(strings.ReplaceAll(name, "_", " "))
	has := func(words ...string) bool {
		return slices.ContainsFunc(words, func(w string) bool { return strings.Contains(s, w) })
	}
	switch {
	case has("krbtgt"):
		return "krbtgt"
	case has("consent"):
		return "consent"
	case has("log stream", "logging", "audit log", "trail", "diagnostic"):
		return "logs"
	case has("mailbox rule", "inbox rule", "mail rule"):
		return "rule"
	case has("backup", "restore"):
		return "backup"
	case has("warn ", "tell the", "inform"):
		return "warn"
	case has("certificate"):
		return "certificate"
	case has("every secret", "all secrets"):
		return "secrets"
	case has("session", "sign out", "signout", "log out"):
		return "sessions"
	case has("isolate", "contain the machine", "contain host", "quarantine"):
		return "machine"
	case has("identity provider", "federat"):
		return "trust"
	case has("workflow", "pipeline"):
		return "workflow"
	case has("role", "administrator right", "permission", "binding", "privilege", "from the group", "policy"):
		return "role"
	case has("token"):
		return "token"
	case has("new secret", "new key", "new access key", "deploy key", "second secret", "second key"): // the one the attacker made
		return "extra"
	case has("secret", "access key", "api key", " key"):
		return "secret"
	case has("all password", "every password", "administrator password"):
		return "passwords"
	case has("password"):
		return "password"
	case has("disable", "suspend", "deactivate", "lock account", "lock the account"):
		return "account"
	}
	return ""
}

func also(ids ...string) []string  { return ids }
func next(keys ...string) []string { return keys }

// holds reads "kind: what to do", with a star behind the kind for Later.
func holds(all ...string) []Hold {
	out := make([]Hold, len(all))
	for i, s := range all {
		k, t, _ := strings.Cut(s, ": ")
		k, later := strings.CutSuffix(k, "*")
		out[i] = Hold{k, t, later || slices.Contains(laterKinds, k)}
	}
	return out
}

var attacks = []Attack{
	// ── Active Directory ──────────────────────────────────────────────────
	{"ad.spray", "Password spray", "active_directory", "T1110.003", "A few common passwords are tried on many accounts, so that none of them is locked.", "The password of one account", "Many failed sign-ins (4625, 4771) from one address on many accounts", holds("password: New password for the account that was hit", "account: Lock-out and banned passwords for everybody"), also("T1110.003", "T1110", "T1110.001", "T1110.004"), next("ad.valid", "ad.discover", "ad.kerberoast")},
	{"ad.valid", "Stolen account used", "active_directory", "T1078.002", "Somebody signs in with a password that is not theirs.", "A place inside the domain", "A successful sign-in (4624) right after failures, from an unusual machine", holds("account: Disable the account", "sessions: End its sessions"), also("T1078.002", "T1078", "T1133"), next("ad.discover", "ad.kerberoast", "ad.asrep")},
	{"ad.discover", "Domain mapped", "active_directory", "T1087.002", "All accounts, groups and rights are read, which every account may do.", "A map of who may do what", "Large LDAP queries from a workstation (1644 on domain controllers)", holds("account: Disable the account that asks", "machine: Isolate the machine it asks from"), also("T1087.002", "T1087", "T1069.002", "T1069", "T1482", "T1018", "T1615"), next("ad.kerberoast", "ad.adcs", "ad.asrep")},
	{"ad.kerberoast", "Kerberoasting", "active_directory", "T1558.003", "Tickets for service accounts are asked for and their passwords cracked somewhere else, unseen.", "The password of a service account", "Many ticket requests (4769) with the old RC4 encryption", holds("password*: New long password for the service account", "account: Disable the account that asked"), also("T1558.003", "T1558"), next("ad.move", "ad.silver", "ad.dcsync")},
	{"ad.asrep", "AS-REP roasting", "active_directory", "T1558.004", "Accounts without pre-authentication give away something that can be cracked.", "The password of an account", "Ticket requests (4768) without pre-authentication", holds("password*: New password for the account", "policy: Switch pre-authentication on"), also("T1558.004"), next("ad.valid", "ad.move")},
	{"ad.move", "Lateral movement", "active_directory", "T1021.002", "The account opens the next server over the network.", "Administrator on a further server", "Network sign-ins (4624 type 3, 5140) of an account on machines it never used", holds("account: Disable the account", "machine: Isolate the machine"), also("T1021.002", "T1021", "T1021.001", "T1021.006", "T1021.003", "T1570", "T1047", "T1569", "T1563"), next("ad.lsass", "ad.pth", "ad.dcsync")},
	{"ad.lsass", "Password hashes from memory", "active_directory", "T1003.001", "The memory of a server is read for the passwords of everybody who is signed in there.", "Password hashes of an administrator", "Access to the LSASS process, a dump file, rundll32 with comsvcs.dll", holds("machine: Isolate the machine", "password: New passwords for everybody who was signed in there"), also("T1003.001", "T1003", "T1003.002", "T1003.004", "T1003.005", "T1555"), next("ad.pth", "ad.dcsync", "ad.ntds")},
	{"ad.pth", "Pass the Hash", "active_directory", "T1550.002", "The hash is used in place of the password. It does not have to be cracked.", "Everything the owner of the hash may do", "NTLM sign-ins (4624 type 3 or 9) where Kerberos is usual", holds("password: New passwords for the accounts whose hashes were taken", "machine: Isolate the machine it comes from"), also("T1550.002", "T1550"), next("ad.dcsync", "ad.ntds", "ad.move")},
	{"ad.ptt", "Pass the Ticket", "active_directory", "T1550.003", "A Kerberos ticket is taken from one machine and used on another.", "The session of somebody else", "One ticket used from two addresses", holds("sessions: End the sessions of the account", "machine: Isolate the machine"), also("T1550.003"), next("ad.move", "ad.dcsync")},
	{"ad.group", "Rights over the domain added", "active_directory", "T1098", "An account is put into a powerful group.", "The right to read every password", "A change of a sensitive group (4728, 4732, 4756)", holds("role: Take the account out of the group", "account: Disable the account that did it"), also("T1098", "T1098.007", "T1136.002", "T1136"), next("ad.dcsync", "ad.ntds", "ad.gpo")},
	{"ad.ntds", "Password database copied", "active_directory", "T1003.003", "The file with all passwords is copied from a domain controller or its backup.", "Every password hash of the domain", "ntdsutil or a shadow copy on a domain controller", holds("krbtgt: Reset krbtgt twice", "passwords: New passwords for all administrators"), also("T1003.003"), next("ad.golden", "ad.pth", "ad.entraconnect")},
	{"ad.dcsync", "DCSync", "active_directory", "T1003.006", "A machine pretends to be a domain controller and asks a real one for all password hashes.", "Every password hash of the domain, krbtgt too", "Replication rights used (4662) by something that is no domain controller", holds("account: Disable the account that did it", "role: Take away its replication rights"), also("T1003.006"), next("ad.golden", "ad.pth", "ad.silver", "ad.entraconnect")},
	{"ad.golden", "Golden Ticket", "active_directory", "T1558.001", "With the hash of krbtgt the attacker writes tickets for anybody, without asking a domain controller.", "Signs in as anybody in the domain", "Tickets (4769) without a request before them (4768), or valid for years", holds("krbtgt: Reset krbtgt twice", "passwords: New passwords for all administrators"), also("T1558.001"), next("ad.entraconnect", "ad.adminsd", "ad.gpo", "ad.goldencert")},
	{"ad.silver", "Silver Ticket", "active_directory", "T1558.002", "With the hash of one service a ticket for this service is written. No domain controller sees it.", "Any right on that service", "Sign-ins on the server without a ticket request on a domain controller", holds("password*: New password for the service account"), also("T1558.002"), next("ad.data", "ad.move")},
	{"ad.adcs", "Certificate of an administrator", "active_directory", "T1649", "A certificate template that is too open hands out a certificate in the name of an administrator.", "Signs in as that administrator, even after a new password", "Certificates issued (4886, 4887) for somebody other than who asked", holds("certificate: Revoke the certificate", "policy: Close the open certificate templates"), also("T1649"), next("ad.dcsync", "ad.group")},
	{"ad.goldencert", "Golden Certificate", "active_directory", "T1649", "The private key of the certificate authority is taken, and certificates for anybody are made with it.", "Signs in as anybody, for as long as the authority is valid", "Backup of the authority's key (4876), sign-ins with certificates nobody issued", holds("certificate: New key for the certificate authority", "machine*: Isolate the certificate server"), nil, next("ad.dcsync", "ad.gpo")},
	{"ad.adminsd", "Hidden administrator", "active_directory", "T1098", "A right is written into AdminSDHolder. The domain itself puts it back every hour when somebody removes it.", "A way back that survives the clean-up", "A change of AdminSDHolder (5136)", holds("role: Clean AdminSDHolder of foreign rights", "krbtgt: Reset krbtgt twice"), nil, next("ad.gpo", "ad.data")},
	{"ad.dcshadow", "DCShadow", "active_directory", "T1207", "A false domain controller pushes changes into the directory, past the usual logs.", "Changes that nobody sees", "A new server object in the configuration (4742, 5137)", holds("krbtgt: Reset krbtgt twice", "machine: Isolate the machine"), also("T1207"), next("ad.adminsd", "ad.gpo")},
	{"ad.sid", "SID history written", "active_directory", "T1134.005", "An account gets the number of an administrator in its history.", "The rights of an administrator, without being in a group", "SID history added (4765, 4766)", holds("role: Remove the history from the account"), also("T1134.005", "T1134"), next("ad.dcsync", "ad.gpo")},
	{"ad.skeleton", "Skeleton key", "active_directory", "T1556.001", "The domain controller is changed so that one more password works for everybody.", "One password for every account", "A driver or a patched LSASS on a domain controller", holds("machine*: Rebuild the domain controller", "krbtgt: Reset krbtgt twice"), also("T1556.001", "T1556"), next("ad.data", "ad.gpo")},
	{"ad.gpo", "Group policy on every machine", "active_directory", "T1484.001", "A group policy runs something on all machines at once. Ransomware is usually spread like this.", "Control over every machine", "A changed policy (5136) and new files in SYSVOL", holds("passwords: New passwords for all administrators", "role: Few people who may change policies"), also("T1484.001", "T1484", "T1484.002"), next("ad.ransom", "ad.data")},
	{"ad.data", "File shares copied", "active_directory", "T1039", "Files of the company are collected and taken away, often to threaten with.", "Something to blackmail you with", "Much reading on file shares, large uploads", holds("account: Disable the account", "machine: Isolate the machine"), also("T1039", "T1005", "T1560", "T1041", "T1048"), next("ad.ransom")},
	{"ad.ransom", "Ransomware", "active_directory", "T1486", "Backups are deleted first, then every machine is encrypted.", "Your business stands still", "Shadow copies deleted, backup jobs stopped", holds("machine: Isolate the machines", "backup: Backups that the domain cannot delete"), also("T1486", "T1490", "T1485", "T1489"), nil},
	{"ad.entraconnect", "Entra Connect taken over", "active_directory", "T1556.007", "The server that copies accounts to the cloud can set passwords there. It is the bridge from the domain to Entra.", "Accounts in Entra, past the domain", "Sign-ins of the sync account from a new address, password resets by it", holds("password*: New password for the sync account", "machine*: Isolate the Entra Connect server"), also("T1556.007"), next("entra.role", "entra.discover")},

	// ── Entra ID, Microsoft 365 and Azure ─────────────────────────────────
	{"entra.spray", "Password spray", "entra", "T1110.003", "A few common passwords are tried on many accounts.", "The password of one account", "Failed sign-ins (50126) on many accounts from few addresses", holds("password: New password for the account that was hit", "policy: A second step for everybody"), also("T1110.003", "T1110", "T1110.001", "T1110.004"), next("entra.valid", "entra.mfa")},
	{"entra.mfa", "Push requests until one is accepted", "entra", "T1621", "The attacker has the password and sends requests until the person gives in.", "A full session of the person", "Many denied requests, then one that is accepted", holds("sessions: End all sessions", "password: New password for the person"), also("T1621"), next("entra.device", "entra.mail", "entra.discover")},
	{"entra.valid", "Stolen account used", "entra", "T1078.004", "Somebody signs in with an account that is not theirs.", "Everything this account can open", "A sign-in from a new country, network or device", holds("sessions: End all sessions", "password: New password or secret for the account"), also("T1078.004", "T1078"), next("entra.discover", "entra.mail", "entra.device")},
	{"entra.cookie", "Stolen session used", "entra", "T1550.004", "The cookie of a signed-in browser is used somewhere else. No password and no second step is asked for.", "The session of the person", "One session from two countries or devices", holds("sessions: End all sessions", "password: New password for the person"), also("T1550.004", "T1550", "T1539", "T1550.001"), next("entra.mailrule", "entra.device", "entra.mail")},
	{"entra.consent", "Consent phishing", "entra", "T1528", "A person agrees to an app of the attacker. The app may then read in their name.", "A token that survives a new password", "\"Consent to application\" for an app from an unknown publisher", holds("consent: Remove the consent", "policy: Only administrators agree to new apps"), also("T1528", "T1566", "T1566.002"), next("entra.mail", "entra.secret", "entra.files")},
	{"entra.device", "Device registered", "entra", "T1098.005", "The attacker registers a device of their own, which then counts as known.", "A trusted device and long sessions", "\"Register device\", \"User registered security info\"", holds("device: Remove the device and the new sign-in method", "sessions: End all sessions"), also("T1098.005"), next("entra.discover", "entra.mail", "entra.role")},
	{"entra.discover", "Directory mapped", "entra", "T1087.004", "People, apps, roles and subscriptions are listed to find the way up.", "A map of who may do what", "Many reads of Microsoft Graph by one account", holds("sessions: End the sessions of the account", "account: Disable the account"), also("T1087.004", "T1087", "T1526", "T1069.003", "T1069", "T1580"), next("entra.secret", "entra.role", "entra.keys")},
	{"entra.secret", "Secret added to an application", "entra", "T1098.001", "An app that already has rights gets one more secret, which only the attacker knows.", "The rights of the application, day and night", "\"Update application – Certificates and secrets management\"", holds("extra: Remove the new secret", "sessions: End the sessions of whoever added it"), also("T1098.001", "T1098"), next("entra.approle", "entra.mail", "entra.files", "entra.keys")},
	{"entra.approle", "Application gives itself more rights", "entra", "T1098.003", "An app that may hand out rights hands them to itself. This was the way in the Midnight Blizzard case.", "Any right in the directory", "\"Add app role assignment to service principal\"", holds("secret|extra: Remove the new secret", "role: Take away the right to hand out rights"), nil, next("entra.role", "entra.mail")},
	{"entra.role", "Global administrator", "entra", "T1098.003", "An account of the attacker gets the highest role.", "Everything in the tenant", "\"Add member to role\"", holds("role: Take away the role", "sessions: End all sessions of the account"), also("T1098.003", "T1136.003", "T1136"), next("entra.fed", "entra.azure", "entra.policy")},
	{"entra.policy", "Sign-in rules weakened", "entra", "T1556.009", "An exception is written into Conditional Access, or the second step is switched off.", "Signs in without a second step", "\"Update conditional access policy\"", holds("policy: Put the rules back", "role: Take away the role that changed them"), also("T1556.009", "T1556.006", "T1556", "T1556.007"), next("entra.fed", "entra.azure")},
	{"entra.fed", "Federated domain added", "entra", "T1484.002", "A domain of the attacker is trusted for sign-in. They then write the sign-in tokens themselves.", "Signs in as anybody, without password or second step", "\"Set domain authentication\", \"Set federation settings on domain\"", holds("trust: Remove the foreign domain", "role: Take away the role that added it"), also("T1484.002", "T1484", "T1606.002", "T1606"), next("entra.azure", "entra.files")},
	{"entra.azure", "Azure subscriptions taken over", "entra", "T1548.005", "A global administrator gives themselves access to every subscription with one switch.", "Owner of all servers and stores in Azure", "Microsoft.Authorization/elevateAccess/action", holds("role: Take away the role on the subscriptions", "sessions: End all sessions of the account"), also("T1548.005", "T1548"), next("entra.keys", "entra.blob", "entra.destroy")},
	{"entra.keys", "Keys and secrets read", "entra", "T1555.006", "Key Vault and the keys of storage accounts are read.", "Passwords and keys of other systems", "Secret reads in Key Vault, storageAccounts/listKeys", holds("secret*: Change the keys that were read", "role: Take away the role on the vaults"), also("T1555.006", "T1555", "T1552"), next("entra.blob", "entra.destroy")},
	{"entra.mail", "Mailboxes read", "entra", "T1114.002", "Mail is read through the interface, not in a mail program.", "Contracts, invoices and passwords in mails", "MailItemsAccessed by an app or a new address", holds("secret|extra|consent: Remove the secret or the consent it reads with", "sessions: End all sessions of the person"), also("T1114.002", "T1114"), next("entra.bec", "entra.files", "entra.mailrule")},
	{"entra.mailrule", "Rule that hides mail", "entra", "T1564.008", "A rule in the mailbox moves or forwards mail, so the person sees nothing.", "Time, while the owner notices nothing", "New-InboxRule, Set-Mailbox with a forwarding address", holds("rule: Delete the rule", "sessions: End all sessions"), also("T1564.008", "T1564", "T1114.003"), next("entra.bec", "entra.mail")},
	{"entra.bec", "Mail in the name of the person", "entra", "T1534", "Colleagues and customers get a mail from a real mailbox, often with a new bank account in it.", "Money, or the next account", "Many mails with the same link or a changed invoice", holds("password: New password for the person", "warn: Warn the people who got a mail"), also("T1534"), next("entra.valid", "entra.files")},
	{"entra.files", "SharePoint and OneDrive copied", "entra", "T1213.002", "Files are downloaded in bulk through Microsoft Graph.", "Documents of the company", "FileDownloaded in large numbers", holds("secret|extra|consent: Remove the secret or the consent it reads with", "sessions: End all sessions"), also("T1213.002", "T1213", "T1567"), next("entra.bec")},
	{"entra.blob", "Storage copied out", "entra", "T1530", "Storage accounts are opened to the internet or read with their keys.", "All data in Azure storage", "Large reads, public access switched on", holds("secret*: Change the storage keys", "role: Take away the role on the storage"), also("T1530", "T1537"), next("entra.destroy")},
	{"entra.destroy", "Data and backups deleted", "entra", "T1485", "Snapshots, stores and backups are deleted, the rest is encrypted. Storm-0501 worked like this.", "Your data only against money", "Many delete calls, resource locks removed", holds("backup: Backups that cannot be deleted", "role: Take away the role on the subscriptions"), also("T1485", "T1486", "T1490"), nil},
	{"entra.logs", "Logs switched off", "entra", "T1685.002", "Diagnostic settings are removed, so nobody sees the next steps.", "Works unseen from now on", "Delete diagnostic setting", holds("logs: Switch the logs on again", "role: Take away the role that did it"), also("T1562.008", "T1562", "T1685.002", "T1685"), next("entra.fed", "entra.keys")},

	// ── AWS ───────────────────────────────────────────────────────────────
	{"aws.key", "Leaked access key used", "aws", "T1078.004", "A long-lived key from code, a build or a laptop is used from outside.", "Everything the owner of the key may do", "GetCallerIdentity from a new network or tool", holds("secret: Deactivate the access key", "policy: Roles in place of long-lived keys"), also("T1078.004", "T1078", "T1552.001", "T1552", "T1110", "T1110.001"), next("aws.explore", "aws.newkey", "aws.s3")},
	{"aws.explore", "Account explored", "aws", "T1580", "Users, roles, buckets and mail limits are listed to see what the key is good for.", "A map of the account", "ListUsers, ListBuckets, GetAccountAuthorizationDetails in a row", holds("secret: Deactivate the access key"), also("T1580", "T1526", "T1087.004", "T1087", "T1069.003", "T1069", "T1538"), next("aws.policy", "aws.secrets", "aws.newkey")},
	{"aws.newkey", "Second access key made", "aws", "T1098.001", "A further key or a console password is made, for the day the first one is closed.", "A way back that you do not know", "CreateAccessKey, CreateLoginProfile, GetFederationToken", holds("extra: Delete the new key", "sessions: End sessions made with it"), also("T1098.001", "T1098"), next("aws.policy", "aws.secrets", "aws.lambda")},
	{"aws.user", "New IAM user", "aws", "T1136.003", "A user is made with a harmless name.", "An account of their own", "CreateUser outside of your pipeline", holds("account: Delete the user", "secret: Deactivate the key that made it"), also("T1136.003", "T1136"), next("aws.policy", "aws.lambda")},
	{"aws.policy", "Administrator policy attached", "aws", "T1098.003", "A policy or role with all rights is attached to what the attacker holds.", "Administrator of the account", "AttachUserPolicy or AttachRolePolicy with AdministratorAccess, CreatePolicyVersion", holds("role: Detach the policy", "secret: Deactivate the access key"), also("T1098.003", "T1484", "T1548"), next("aws.assume", "aws.trail", "aws.lambda", "aws.s3")},
	{"aws.assume", "Role in another account taken on", "aws", "T1548.005", "Trust between your accounts is used to go to the next one.", "The rights of a role in a further account", "AssumeRole across accounts from a new caller", holds("role: Narrow the trust of the role", "sessions: End sessions of the role"), also("T1548.005", "T1550.001", "T1550", "T1021.007", "T1021", "T1199"), next("aws.secrets", "aws.s3", "aws.trail")},
	{"aws.meta", "Role of a server taken", "aws", "T1552.005", "A server is made to give away the short-lived keys of its role.", "The rights of the server", "Keys of an instance used from outside of AWS", holds("sessions: End sessions of the role", "machine*: Isolate the server"), also("T1552.005"), next("aws.explore", "aws.s3", "aws.secrets")},
	{"aws.secrets", "Secrets read", "aws", "T1555.006", "Secrets Manager and Parameter Store are read out.", "Passwords of databases and other services", "GetSecretValue on many secrets in a row", holds("secrets: Change every secret that was read", "role: Take away the right to read secrets"), also("T1555.006", "T1555"), next("db.valid", "aws.s3", "gh.token")},
	{"aws.trail", "Logs switched off", "aws", "T1685.002", "CloudTrail or GuardDuty is stopped, so nobody sees the next steps.", "Works unseen from now on", "StopLogging, DeleteTrail, DeleteDetector", holds("logs: Switch the trail on again", "role: A rule of the organization that forbids stopping it"), also("T1685.002", "T1685", "T1562.008", "T1562"), next("aws.s3", "aws.ransom", "aws.lambda")},
	{"aws.lambda", "Function that makes new keys", "aws", "T1648", "A small function outside of any server makes new users or keys whenever it is called.", "A way back that survives the clean-up", "CreateFunction and CreateApi from a person, CreateUser from a function", holds("function: Delete the function and its address", "secret: Deactivate the access key"), also("T1648", "T1059"), next("aws.user", "aws.mine")},
	{"aws.s3", "Buckets copied", "aws", "T1530", "Files are read from S3 in bulk.", "Your data, outside of your account", "GetObject in large numbers from a new network", holds("secret: Deactivate the access key", "role: Take away the right to read the buckets"), also("T1530", "T1567", "T1213"), next("aws.ransom", "aws.share")},
	{"aws.share", "Snapshot shared with a foreign account", "aws", "T1537", "A copy of a disk or a database is shared with an account of the attacker.", "Whole databases, without a download", "ModifySnapshotAttribute, ModifyDBSnapshotAttribute", holds("role: Take the share back", "policy: Forbid sharing outside of the organization"), also("T1537"), next("aws.ransom")},
	{"aws.ransom", "Buckets encrypted or emptied", "aws", "T1486", "Objects are overwritten with a key only the attacker has, or deleted, and a note is left.", "Your data only against money", "PutObject with a customer key (SSE-C), new lifecycle rules, DeleteObject", holds("backup: Versions and object lock on the buckets", "secret: Deactivate the access key"), also("T1486", "T1485", "T1490"), nil},
	{"aws.mine", "Servers started for mining", "aws", "T1496", "Large servers are started in every region, on your bill.", "Computing time you pay for", "RunInstances in regions you do not use", holds("role: Take away the right to start servers", "secret: Deactivate the access key"), also("T1496", "T1578"), nil},

	// ── Okta ──────────────────────────────────────────────────────────────
	{"okta.guess", "Passwords tried", "okta", "T1110", "Known or common passwords are tried.", "The password of one account", "Many failed user.session.start", holds("password: New password for the account", "policy: A second step that cannot be passed on"), also("T1110", "T1110.001", "T1110.003", "T1110.004"), next("okta.mfa", "okta.valid")},
	{"okta.mfa", "Push requests until one is accepted", "okta", "T1621", "The attacker has the password and sends requests until the person gives in.", "A full session of the person", "Many user.mfa.okta_verify.deny_push, then a success", holds("sessions: End all sessions", "password: New password for the person"), also("T1621"), next("okta.valid", "okta.role", "okta.apps")},
	{"okta.valid", "Stolen account used", "okta", "T1078.004", "Somebody signs in with an account that is not theirs.", "Every app this account can open", "user.session.start from a new country, network or proxy", holds("sessions: End all sessions", "password: New password or secret for the account"), also("T1078.004", "T1078", "T1550.004", "T1550", "T1539"), next("okta.role", "okta.apps", "okta.reset")},
	{"okta.role", "Super administrator", "okta", "T1098.003", "An account of the attacker gets the highest role.", "Everything in the Okta organization", "user.account.privilege.grant", holds("role: Take away the administrator role", "sessions: End all sessions of who gave it"), also("T1098.003", "T1136.003", "T1136"), next("okta.idp", "okta.reset", "okta.token")},
	{"okta.token", "API token made", "okta", "T1098.001", "A token keeps the rights of its owner and asks for no second step.", "Administrator rights without signing in", "system.api_token.create", holds("token: Revoke the API token", "role: Take away the administrator role"), also("T1098.001", "T1098", "T1528"), next("okta.idp", "okta.reset", "okta.logs")},
	{"okta.reset", "Second step of other people reset", "okta", "T1556.006", "The second step of administrators is removed, then set up again on a phone of the attacker.", "The accounts of other administrators", "user.mfa.factor.reset_all, user.mfa.factor.deactivate", holds("role: Take away the administrator role", "token: Revoke the API token"), also("T1556.006", "T1556", "T1098.005"), next("okta.idp", "okta.apps")},
	{"okta.policy", "Sign-in rules weakened", "okta", "T1556.009", "A rule that asks for no second step is put on top.", "Signs in without a second step", "policy.rule.update, policy.rule.create", holds("policy: Put the rules back", "role: Take away the administrator role"), also("T1556.009"), next("okta.apps", "okta.idp")},
	{"okta.logs", "Log stream switched off", "okta", "T1685.002", "Your monitoring gets no more events.", "Works unseen from now on", "system.log_stream.lifecycle.deactivate", holds("logs: Switch the log stream on again", "role: Take away the administrator role"), also("T1685.002", "T1685", "T1562.008", "T1562"), next("okta.idp", "okta.reset", "okta.apps")},
	{"okta.idp", "Second identity provider added", "okta", "T1484.002", "A provider of the attacker is trusted for sign-in. It then says who somebody is. Okta warned about this in 2023.", "Signs in as anybody, without their password", "system.idp.lifecycle.create, user.authentication.auth_via_IDP", holds("role: Take away the administrator role", "token: Revoke the API token"), also("T1484.002", "T1484"), next("okta.apps", "aws.assume")},
	{"okta.apps", "Apps behind Okta opened", "okta", "T1021.007", "Mail, code, customer data: everything that signs in through Okta stands open.", "The data in every connected app", "user.authentication.sso to apps the person never used", holds("sessions: End all sessions", "role: Take away the administrator role"), also("T1021.007", "T1021", "T1550.001"), next("okta.data", "aws.assume", "gh.clone")},
	{"okta.data", "Data of the apps copied", "okta", "T1213", "Files, customer lists and tickets are downloaded, often to threaten with.", "Something to blackmail you with", "Large downloads in the apps themselves", holds("sessions: End all sessions, in the apps too"), also("T1213", "T1530", "T1567", "T1114", "T1114.002"), nil},

	// ── Ping ──────────────────────────────────────────────────────────────
	{"ping.guess", "Client secret guessed", "ping", "T1110.001", "Secrets are tried on an application until one works.", "The secret of the application", "Many failed token requests of one application", holds("secret: Change the client secret", "policy: Signed keys in place of secrets"), also("T1110.001", "T1110", "T1110.003", "T1110.004"), next("ping.token", "ping.directory")},
	{"ping.token", "Token issued to a stranger", "ping", "T1078.004", "The application gets a token, but it is not your application that asks.", "The rights of the application", "Tokens issued to a new network", holds("secret: Change the client secret", "token: Revoke its tokens"), also("T1078.004", "T1078", "T1528", "T1550", "T1550.001"), next("ping.directory", "ping.role", "ping.secret")},
	{"ping.secret", "Second secret or application made", "ping", "T1098.001", "A further application is made, for the day the first one is closed.", "A way back that you do not know", "A new application or secret outside of your pipeline", holds("extra: Delete the new application or secret"), also("T1098.001", "T1098", "T1136.003", "T1136"), next("ping.role", "ping.directory")},
	{"ping.role", "Environment administrator", "ping", "T1098.003", "The application gets an administrator role.", "Everything in the environment", "A role given to an application", holds("role: Take away the administrator role", "secret: Change the client secret"), also("T1098.003"), next("ping.idp", "ping.signin", "ping.directory")},
	{"ping.idp", "Second identity provider added", "ping", "T1484.002", "A provider of the attacker is trusted for sign-in.", "Signs in as any of your customers", "A new external identity provider", holds("trust: Remove the identity provider", "role: Take away the administrator role"), also("T1484.002", "T1484"), next("ping.data")},
	{"ping.signin", "Sign-in page redirected", "ping", "T1556", "A redirect address is added, so that codes and tokens go to the attacker.", "The sessions of your customers", "A changed redirect address of an application", holds("policy: Put the redirect addresses back", "role: Take away the administrator role"), also("T1556", "T1556.006", "T1557"), next("ping.data")},
	{"ping.directory", "Customer directory read", "ping", "T1087.004", "All customers are listed, with address and phone number.", "Personal data of your customers", "Large reads of users by one application", holds("secret: Change the client secret", "role: Take away the right to read all users"), also("T1087.004", "T1087", "T1213", "T1530"), next("ping.data", "ping.reuse")},
	{"ping.reuse", "Customers phished", "ping", "T1566", "With real names and addresses the next mail to your customers looks true.", "The passwords of customers", "Complaints, and many sign-ins from new networks", holds("warn: Warn the customers", "policy: A second step for customers"), also("T1566", "T1534"), next("ping.data")},
	{"ping.data", "Customer data copied out", "ping", "T1567", "What was read is taken away and sold or used to threaten.", "Something to blackmail you with", "Exports, large answers to one network", holds("secret: Change the client secret"), also("T1567", "T1041"), nil},

	// ── Kubernetes ────────────────────────────────────────────────────────
	{"k8s.token", "Service account token used", "kubernetes", "T1078.004", "The token that lies in every pod is used from somewhere else.", "Everything this service account may do", "Requests of a service account from outside of the cluster", holds("token: Revoke the token of the service account", "role: Take away roles it does not need"), also("T1078.004", "T1078", "T1528", "T1550", "T1550.001", "T1190"), next("k8s.explore", "k8s.secrets", "k8s.pod")},
	{"k8s.explore", "Cluster explored", "kubernetes", "T1613", "What may I do? Namespaces, pods and rights are listed.", "A map of the cluster", "SelfSubjectRulesReview, then lists over all namespaces", holds("token: Revoke the token of the service account"), also("T1613", "T1087", "T1069", "T1526"), next("k8s.secrets", "k8s.binding", "k8s.pod")},
	{"k8s.secrets", "Secrets of the cluster read", "kubernetes", "T1552.007", "All secrets are listed, with the tokens and passwords of other services.", "Passwords and tokens of other services", "list or get on secrets over many namespaces", holds("secrets: Change every secret that was read", "role: Take away the right to read secrets"), also("T1552.007", "T1552", "T1552.001", "T1555"), next("k8s.binding", "db.valid", "aws.key")},
	{"k8s.binding", "cluster-admin bound", "kubernetes", "T1098.006", "An account of the attacker is bound to the highest role.", "Everything in the cluster", "create on clusterrolebindings with cluster-admin", holds("role*: Delete the binding", "token: Revoke the token of the service account"), also("T1098.006", "T1098", "T1098.003", "T1098.001"), next("k8s.pod", "k8s.secrets", "k8s.destroy")},
	{"k8s.pod", "Privileged pod started", "kubernetes", "T1610", "A pod is started that may touch the machine below it.", "A foot on the machine below", "create on pods with privileged, hostPath or hostPID", holds("policy: Forbid privileged pods", "token: Revoke the token of the service account"), also("T1610", "T1609", "T1059"), next("k8s.node", "k8s.mine")},
	{"k8s.node", "Out of the container, on the node", "kubernetes", "T1611", "The attacker leaves the container and is on the server itself.", "Every pod on that server and its tokens", "Processes on the node that belong to no pod", holds("machine*: Drain and replace the node", "policy: Forbid privileged pods"), also("T1611"), next("k8s.cloud", "k8s.secrets")},
	{"k8s.cloud", "Cloud role of the node taken", "kubernetes", "T1552.005", "The node gives away the keys of its role in the cloud.", "Rights in the cloud account", "Requests to 169.254.169.254 from a pod, keys of a node used from outside", holds("role: Narrow the role of the nodes", "policy: Close the metadata address for pods"), also("T1552.005"), next("aws.explore", "aws.s3")},
	{"k8s.mine", "Mining in your cluster", "kubernetes", "T1496", "Containers that compute for somebody else, on your bill.", "Computing time you pay for", "Unknown images and full processors", holds("policy: Only images from your registry", "role*: Delete the binding"), also("T1496"), nil},
	{"k8s.destroy", "Workloads deleted", "kubernetes", "T1485", "Namespaces and volumes are deleted.", "Your services stand still", "delete on namespaces and persistent volumes", holds("role*: Delete the binding", "backup: Backups outside of the cluster"), also("T1485", "T1486", "T1490"), nil},

	// ── GitHub and other code hosts ───────────────────────────────────────
	{"gh.token", "Stolen access token used", "github", "T1078.004", "The token of a developer or a bot is used from outside.", "Every repository the token can open", "git.clone or API calls with a token from a new network", holds("token: Revoke the token", "policy: Tokens with few rights and an end date"), also("T1078.004", "T1078", "T1528", "T1550.001", "T1550", "T1550.004"), next("gh.clone", "gh.workflow", "gh.key")},
	{"gh.clone", "Private code copied", "github", "T1213.003", "All repositories are cloned within minutes.", "Your code and the secrets left in it", "Many git.clone of one account in a short time", holds("token: Revoke the token", "secrets: Change the secrets that are in the code"), also("T1213.003", "T1213", "T1530"), next("gh.secrets", "gh.workflow", "gh.publish")},
	{"gh.secrets", "Secrets found in the code", "github", "T1552.001", "Old commits are searched for keys that still work.", "Keys of cloud accounts and databases", "The keys are tried: GetCallerIdentity from the same network", holds("secrets: Change the secrets that are in the code"), also("T1552.001", "T1552"), next("aws.key", "db.valid")},
	{"gh.workflow", "Build workflow changed", "github", "T1677", "A few lines in a workflow run on every build and may read what the build may read.", "Everything the build can read", "A push to .github/workflows, a new run on a new branch", holds("workflow: Take back the change of the workflow", "token: Revoke the token"), also("T1677", "T1195.002", "T1195", "T1059", "T1072"), next("gh.oidc", "gh.ci", "gh.release")},
	{"gh.ci", "Secrets of the build read", "github", "T1552", "The build prints or sends away its secrets.", "Keys for production", "Workflow logs with encoded text, calls to unknown addresses", holds("secrets: Change the secrets of the build", "workflow: Take back the change of the workflow"), also("T1555"), next("aws.key", "gh.release")},
	{"gh.oidc", "Cloud role taken through the build", "github", "T1550.001", "The build may sign in to the cloud. A trust that names no repository or branch lets any build in.", "The role your releases use in the cloud", "AssumeRoleWithWebIdentity from an unusual branch", holds("role: Let the cloud role trust one repository and branch only", "workflow: Take back the change of the workflow"), also("T1548.005", "T1199", "T1606", "T1606.001"), next("aws.policy", "aws.s3")},
	{"gh.key", "Deploy key or app added", "github", "T1098.001", "A key that belongs to a repository and to no person stays when the token is revoked.", "A way back that you do not know", "public_key.create, integration_installation.create", holds("extra: Delete the deploy key", "token: Revoke the token"), also("T1098.001", "T1098", "T1098.004", "T1136", "T1136.003", "T1098.003"), next("gh.workflow", "gh.release")},
	{"gh.protect", "Branch protection switched off", "github", "T1685", "Changes no longer need a second pair of eyes.", "Writes to the main branch alone", "protected_branch.destroy, protected_branch.policy_override", holds("policy: Switch the protection on again", "role: Take away the administrator role"), also("T1685", "T1562", "T1685.002", "T1562.001", "T1562.008"), next("gh.workflow", "gh.release")},
	{"gh.release", "Release poisoned", "github", "T1195.002", "Your next version carries code of the attacker to everybody who uses it.", "Everybody who installs your software", "A release or tag that no build of yours made", holds("workflow: Take back the change of the workflow", "warn: Withdraw the release and warn the users"), nil, nil},
	{"gh.publish", "Private code made public", "github", "T1567.001", "Repositories are switched to public or pushed somewhere else.", "Something to blackmail you with", "repo.access from private to public", holds("token: Revoke the token", "policy: Forbid public repositories"), also("T1567.001", "T1567", "T1537"), nil},

	// ── Google Cloud ──────────────────────────────────────────────────────
	{"gcp.key", "Leaked service account key used", "gcp", "T1078.004", "The key file of a service account is used from outside.", "Everything the service account may do", "Calls with a key from a new network", holds("secret: Delete the key", "policy: Forbid key files for service accounts"), also("T1078.004", "T1078", "T1552.001", "T1552", "T1528"), next("gcp.explore", "gcp.newkey", "gcp.bucket")},
	{"gcp.explore", "Projects explored", "gcp", "T1580", "Projects, roles and buckets are listed.", "A map of the organization", "testIamPermissions and getIamPolicy in a row", holds("secret: Delete the key"), also("T1580", "T1526", "T1087.004", "T1087", "T1069"), next("gcp.impersonate", "gcp.role", "gcp.secrets")},
	{"gcp.newkey", "Second key made", "gcp", "T1098.001", "A further key is made for a service account with more rights.", "A way back that you do not know", "CreateServiceAccountKey", holds("extra: Delete the new key"), also("T1098.001", "T1098", "T1136.003", "T1136"), next("gcp.role", "gcp.secrets")},
	{"gcp.impersonate", "Acts as another service account", "gcp", "T1548.005", "Who may make tokens for a stronger account becomes that account.", "The rights of a stronger account", "GenerateAccessToken for an account it never used", holds("role: Take away the token creator role", "secret: Delete the key"), also("T1548.005", "T1550.001", "T1550"), next("gcp.role", "gcp.secrets", "gcp.bucket")},
	{"gcp.role", "Owner of a project", "gcp", "T1098.003", "The highest role is given to an account of the attacker.", "Everything in the project", "SetIamPolicy with owner or editor", holds("role: Take away the role", "secret: Delete the key"), also("T1098.003", "T1484"), next("gcp.logs", "gcp.bucket", "gcp.mine")},
	{"gcp.secrets", "Secrets read", "gcp", "T1555.006", "Secret Manager is read out.", "Passwords of databases and other services", "AccessSecretVersion on many secrets", holds("secrets: Change every secret that was read"), also("T1555.006", "T1555", "T1552.005"), next("db.valid", "gcp.bucket")},
	{"gcp.logs", "Logs switched off", "gcp", "T1685.002", "A log sink is deleted, so nobody sees the next steps.", "Works unseen from now on", "DeleteSink, UpdateSink", holds("logs: Put the sink back", "role: Take away the role"), also("T1685.002", "T1685", "T1562.008", "T1562"), next("gcp.bucket", "gcp.destroy")},
	{"gcp.bucket", "Buckets copied", "gcp", "T1530", "Files are read from Cloud Storage and BigQuery in bulk.", "Your data, outside of your account", "storage.objects.get in large numbers", holds("secret: Delete the key", "policy: Keep data inside a perimeter"), also("T1530", "T1537", "T1567"), next("gcp.destroy")},
	{"gcp.mine", "Servers started for mining", "gcp", "T1496", "Large servers are started, on your bill.", "Computing time you pay for", "compute.instances.insert in new regions", holds("role: Take away the role"), also("T1496"), nil},
	{"gcp.destroy", "Data deleted", "gcp", "T1485", "Buckets, disks and backups are deleted.", "Your data only against money", "Many delete calls", holds("backup: Backups that cannot be deleted", "role: Take away the role"), also("T1485", "T1486", "T1490"), nil},

	// ── Secret stores and databases ───────────────────────────────────────
	{"vault.token", "Vault token used by a stranger", "vault", "T1078", "The token of an app or an administrator is used from outside.", "Every secret this token may read", "Requests of a token from a new network", holds("token: Revoke the token", "policy: Short-lived tokens, bound to an address"), also("T1078", "T1078.004", "T1528", "T1550"), next("vault.read", "vault.policy")},
	{"vault.policy", "Vault rules widened", "vault", "T1098.003", "A policy is changed so that it covers every path.", "Every secret in the vault", "A write to sys/policies", holds("role: Put the policy back", "token: Revoke the token"), also("T1098", "T1098.003", "T1098.001", "T1484"), next("vault.read")},
	{"vault.read", "Secrets read in bulk", "vault", "T1555", "One path after the other is read.", "Passwords and keys of your services", "Many reads of one token in a short time", holds("secrets: Change every secret that was read", "token: Revoke the token"), also("T1555", "T1555.006", "T1552"), next("db.valid", "aws.key")},
	{"db.valid", "Database account used by a stranger", "postgres", "T1078", "A password of an application is used from somewhere else.", "What the application can read and write", "A sign-in of an application account from a new address", holds("password*: New password for the database account", "policy: Only the servers of the application may connect"), also("T1078", "T1078.004", "T1110", "T1110.001", "T1110.003"), next("db.copy", "db.role")},
	{"db.role", "More rights in the database", "postgres", "T1098", "The account gets the rights of an owner.", "Every table", "GRANT, ALTER ROLE", holds("role: Take away the role", "password: New password for the database account"), also("T1098", "T1098.003", "T1068"), next("db.copy", "db.delete")},
	{"db.copy", "Tables copied", "postgres", "T1213.006", "Whole tables are read out.", "Records of your customers", "Large reads by an account that usually reads single rows", holds("password: New password for the database account"), also("T1213.006", "T1213", "T1005", "T1530", "T1567"), next("db.delete")},
	{"db.delete", "Tables deleted", "postgres", "T1485", "Data is deleted and a note is left.", "Your data only against money", "DROP and TRUNCATE outside of a release", holds("backup: Backups that the account cannot reach"), also("T1485", "T1486", "T1490"), nil},
}
