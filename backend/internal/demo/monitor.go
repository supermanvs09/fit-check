package demo

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/ingest"
	"github.com/deepalgorithms/nhi/internal/monitor"
	"github.com/deepalgorithms/nhi/internal/store"
)

//go:embed monitor.sql
var monitorTables string

// MonitorTables makes the empty tables of the NHI monitor in a schema. A real
// schema gets them from the monitor.
func MonitorTables(ctx context.Context, db *store.DB, s store.Schema) error {
	if _, err := db.Pool.Exec(ctx, strings.ReplaceAll(monitorTables, "{{schema}}", s.String())); err != nil {
		return err
	}
	return db.LookNow(ctx, s)
}

// signIn is one event of the monitor's log.
type signIn struct {
	id, principal, actor, class, log, category, action, native, outcome, code, reason string
	at                                                                                time.Time
	net                                                                               network
	host                                                                              int
	app, resource, agent, browser, os, trust, method, credential                      string
	target, targetKind, targetID                                                      string
	odd                                                                               string // why it is not learned: pending, suspect
}

type network struct{ prefix, asn, org, kind, country, city string }

var nets = map[string]network{
	"dublin":    {"86.40.12", "5466", "Eircom", "isp", "IE", "Dublin"},
	"amsterdam": {"77.160.8", "1136", "KPN", "isp", "NL", "Amsterdam"},
	"berlin":    {"84.140.31", "3320", "Deutsche Telekom", "isp", "DE", "Berlin"},
	"stockholm": {"90.224.17", "3301", "Telia", "isp", "SE", "Stockholm"},
	"lisbon":    {"85.240.66", "3243", "MEO", "isp", "PT", "Lisbon"},
	"singapore": {"139.180.21", "20473", "The Constant Company", "hosting", "SG", "Singapore"},
	"bucharest": {"146.70.44", "9009", "M247 Europe", "hosting", "RO", "Bucharest"},
	"azure":     {"20.50.18", "8075", "Microsoft", "cloud", "NL", "Amsterdam"},
	"github":    {"140.82.113", "36459", "GitHub", "cloud", "US", "Ashburn"},
	"okta":      {"52.18.90", "16509", "Amazon", "cloud", "IE", "Dublin"},
	"office":    {"185.62.4", "31122", "Digiweb", "business", "IE", "Dublin"},
}

type habit struct {
	name, place string
	apps        []string // what they sign in to, the most used first
	os, browser string
	perDay      int
	state       string
	from        int // the first day with sign-ins
}

// Eight applications and fourteen people of the example company.
var appHabits = []habit{
	{"hr-sync", "azure", []string{"Microsoft Graph"}, "", "", 14, "active", -40},
	{"terraform-azure", "azure", []string{"Azure Resource Manager", "Microsoft Graph"}, "", "", 10, "active", -40},
	{"okta-provisioning", "okta", []string{"Microsoft Graph"}, "", "", 20, "active", -40},
	{"mi-app-secrets", "azure", []string{"Azure Key Vault"}, "", "", 25, "active", -40},
	{"mi-github-deploy", "github", []string{"Azure Resource Manager"}, "", "", 7, "active", -40},
	{"customer-portal", "azure", []string{"Microsoft Graph"}, "", "", 32, "shadow", -18},
	{"invoice-approval", "azure", []string{"SharePoint Online", "Microsoft Graph"}, "", "", 5, "learning", -8},
	{"teams-alert-bot", "azure", []string{"Microsoft Teams"}, "", "", 4, "learning", -6},
}

var userHabits = []habit{
	{"Maya Lindqvist", "stockholm", []string{"Microsoft Teams", "Outlook", "Jira", "GitHub Enterprise"}, "macOS", "Safari", 7, "active", -34},
	{"Tomas Reyes", "amsterdam", []string{"Microsoft Teams", "GitHub Enterprise", "Outlook", "Figma"}, "macOS", "Chrome", 8, "active", -34},
	{"Priya Nair", "dublin", []string{"Azure Portal", "Microsoft Teams", "GitHub Enterprise", "Outlook"}, "Windows", "Edge", 11, "active", -34},
	{"Jonas Weber", "berlin", []string{"Databricks", "Microsoft Teams", "Outlook", "Power BI"}, "Windows", "Edge", 8, "active", -34},
	{"Elena Rossi", "dublin", []string{"Microsoft Teams", "Azure Portal", "Outlook", "Microsoft Defender"}, "macOS", "Chrome", 10, "active", -34},
	{"Chloe Martin", "dublin", []string{"Microsoft Teams", "Outlook", "Canva", "SharePoint Online"}, "Windows", "Chrome", 6, "active", -34},
	{"Daniel Osei", "office", []string{"Outlook", "Workday", "Excel Online", "Microsoft Teams"}, "Windows", "Edge", 6, "active", -34},
	{"Hana Suzuki", "dublin", []string{"Microsoft Teams", "Outlook", "Jira", "GitHub Enterprise"}, "macOS", "Chrome", 7, "active", -34},
	{"Marcus Bell", "office", []string{"Microsoft Teams", "Outlook", "SharePoint Online"}, "Windows", "Edge", 5, "active", -34},
	{"Aisha Khan", "dublin", []string{"Microsoft Defender", "Microsoft Teams", "Azure Portal", "Outlook"}, "macOS", "Firefox", 9, "active", -34},
	{"Luca Bianchi", "amsterdam", []string{"Azure Portal", "GitHub Enterprise", "Microsoft Teams"}, "Linux", "Firefox", 8, "shadow", -20},
	{"Ines Duarte", "lisbon", []string{"Microsoft Teams", "Figma", "Outlook"}, "macOS", "Safari", 6, "shadow", -19},
	{"Grace Okafor", "dublin", []string{"Outlook", "Microsoft Teams", "Canva"}, "Windows", "Chrome", 6, "shadow", -17},
	{"Viktor Novak", "berlin", []string{"Azure Portal", "Microsoft Teams", "GitHub Enterprise"}, "Windows", "Edge", 9, "learning", -9},
}

// what the example says each thing the monitor looks for is about
var monitorRules = [][6]string{ // id, title, about, class, kind, severity
	{"NHI-004", "Permission granted to an app", "An app was given a permission that reaches the data of the whole company. A permission nobody asked for is a common way to stay inside after an attack.", "non_human", "rule", "high"},
	{"NHI-007", "Many failed sign-ins of an app", "An app was refused again and again within an hour. Either its secret has expired or somebody is trying secrets.", "non_human", "rule", "medium"},
	{"NHI-011", "New app or service principal created", "Somebody added an app to the directory. Every new app should have an owner and a reason.", "non_human", "rule", "low"},
	{"NHI-021", "App signed in from a new network", "Apps run in the same place for months. A sign-in from another network can mean that its secret is used elsewhere.", "non_human", "baseline", "high"},
	{"NHI-023", "App used a resource for the first time", "An app asked for a token for something it has never used before.", "non_human", "baseline", "medium"},
	{"NHI-026", "App signed in outside its weekly schedule", "Apps on a schedule run at the same hours every week. This one did not.", "non_human", "baseline", "low"},
	{"HI-003", "Admin role given to a user", "A user was given a role that can change the directory.", "human", "rule", "high"},
	{"HI-009", "Sign-ins to a disabled account", "Somebody tried to use an account that is switched off.", "human", "rule", "medium"},
	{"HI-022", "Two countries within an hour", "One user signed in from two countries that nobody can travel between in the time.", "human", "rule", "critical"},
	{"HI-031", "First use of an application", "A user opened an application for the first time since the monitor knows them.", "human", "baseline", "low"},
	{"HI-032", "Sign-in from a new country", "A user signed in from a country they have never signed in from.", "human", "baseline", "medium"},
	{"HI-034", "Sign-in with a new device", "A user signed in with a kind of device they have not used before.", "human", "baseline", "low"},
	{"HI-036", "Sign-in outside the weekly schedule", "A user signed in at an hour at which they are never active.", "human", "baseline", "low"},
}

type finding struct {
	rule, about, title, detail, severity, mode string
	evidence                                   map[string]any
	events                                     []*signIn
}

// watch plays the part of the NHI monitor for the Entra directory of the
// example company: forty days of sign-ins and changes, what is normal for each
// identity, and what was not.
func (w *world) watch(ctx context.Context, db *store.DB, t *store.Tenant) error {
	c := w.by["entra"]
	if c == nil {
		return nil
	}
	rng := rand.New(rand.NewPCG(19, 23))
	named := map[string]string{} // name -> native id
	for _, n := range c.order {
		if x := c.idents[n]; x != nil && (named[x.Name] == "" || x.Human) {
			named[x.Name] = n
		}
	}
	oid := func(name string) string { return ingest.ObjectID(c.id, "principal", named[name]) }
	mail := map[string]string{}
	for _, p := range people {
		mail[p.name] = p.mail
	}
	var log []*signIn
	put := func(e signIn) *signIn {
		if e.at.After(w.today) {
			return nil
		}
		e.id = fmt.Sprintf("ev-%016x%04x", rng.Uint64(), len(log)&0xffff)
		if e.outcome == "" {
			e.outcome = "success"
		}
		if e.host == 0 {
			e.host = 10 + rng.IntN(12)
		}
		log = append(log, &e)
		return &e
	}
	midnight := time.Date(w.today.Year(), w.today.Month(), w.today.Day(), 0, 0, 0, 0, time.UTC)
	at := func(day int, h float64) time.Time {
		return midnight.AddDate(0, 0, day).Add(time.Duration(h * float64(time.Hour)))
	}
	app := func(h habit, when time.Time, to string) signIn {
		method := map[bool]string{true: "federated credential", false: "client secret"}[h.name == "mi-github-deploy"]
		if strings.HasPrefix(h.name, "mi-app") {
			method = "managed identity"
		}
		if h.name == "terraform-azure" {
			method = "certificate"
		}
		return signIn{at: when, principal: oid(h.name), actor: h.name, class: "non_human", log: "signin_sp", category: "authentication", action: "sign_in", native: "Service principal sign-in", net: nets[h.place], resource: to, credential: method, method: method, target: to, targetKind: "resource"}
	}
	user := func(h habit, when time.Time, to string) signIn {
		return signIn{at: when, principal: oid(h.name), actor: mail[h.name], class: "human", log: "signin_user", category: "authentication", action: "sign_in", native: "User sign-in", net: nets[h.place], app: to, target: to, targetKind: "application",
			agent: h.browser + " on " + h.os, browser: h.browser, os: h.os, trust: "compliant", method: "password and app", credential: "password"}
	}
	of := func(list []habit, name string) habit {
		return list[slices.IndexFunc(list, func(h habit) bool { return h.name == name })]
	}
	for day := -40; day <= 0; day++ {
		d := at(day, 0).Weekday()
		weekend := d == time.Saturday || d == time.Sunday
		for _, h := range appHabits {
			if day < h.from {
				continue
			}
			for i := range h.perDay {
				hour := float64(i)*24/float64(h.perDay) + rng.Float64()*0.4
				if h.name == "hr-sync" || h.name == "mi-github-deploy" || h.name == "invoice-approval" {
					if weekend {
						break
					}
					hour = 7 + float64(i)*11/float64(h.perDay) + rng.Float64()*0.5
				}
				e := app(h, at(day, hour), h.apps[min(rng.IntN(len(h.apps)+1), len(h.apps)-1)])
				if rng.IntN(90) == 0 {
					e.outcome, e.code, e.reason = "failure", "90033", "A short fault at Microsoft. The next try worked"
				}
				put(e)
			}
		}
		for _, h := range userHabits {
			if day < h.from || weekend {
				continue
			}
			for range h.perDay - 2 + rng.IntN(4) {
				i := min(rng.IntN(len(h.apps)), rng.IntN(len(h.apps)))
				if day == h.from { // so that everybody has used all of theirs
					i = rng.IntN(len(h.apps))
				}
				e := user(h, at(day, 7+rng.Float64()*10.5), h.apps[i])
				if rng.IntN(34) == 0 {
					e.outcome, e.code, e.reason = "failure", "50126", "The password was wrong"
				}
				if rng.IntN(60) == 0 {
					e.outcome, e.code, e.reason = "failure", "50074", "The second factor was not confirmed"
				}
				put(e)
			}
		}
	}

	// ── what changed in the directory ───────────────────────────────────
	alter := func(day int, h float64, who, action, native, kind, target string) *signIn {
		e := signIn{at: at(day, h), actor: who, class: "human", log: "audit", category: "change", action: action, native: native, target: target, targetKind: kind, targetID: oidOf(named, oid, mail, target), net: nets["dublin"]}
		for n, m := range mail {
			if m == who {
				e.principal = oid(n)
			}
		}
		if e.principal == "" {
			e.class = "unknown"
			e.net = network{}
		}
		return put(e)
	}
	alter(-38, 9.2, "priya.nair@aster.example", "credential_add", "Update application – Certificates and secrets management", "application", "invoice-approval")
	alter(-33, 10.4, "elena.rossi@aster.example", "role_revoke", "Remove member from role", "user", "nils.berg@aster.example")
	alter(-29, 14.1, "priya.nair@aster.example", "identity_create", "Add service principal", "servicePrincipal", "invoice-approval")
	alter(-26, 8.8, "Microsoft password reset service", "password_reset", "Self-service password reset", "user", "chloe.martin@aster.example")
	alter(-22, 15.3, "elena.rossi@aster.example", "mfa_change", "User registered security info", "user", "grace.okafor@aster.example")
	alter(-19, 11.7, "viktor.novak@aster.example", "config_change", "Update conditional access policy", "policy", "Require a compliant device")
	alter(-15, 9.9, "luca.bianchi@aster.example", "credential_add", "Update application – Certificates and secrets management", "application", "customer-portal")
	alter(-13, 16.2, "priya.nair@aster.example", "identity_delete", "Delete application", "application", "old-reporting-app")
	alter(-9, 10.1, "elena.rossi@aster.example", "session_revoke", "Revoke sign-in sessions", "user", "omar.haddad@aster.example")
	alter(-8, 13.4, "viktor.novak@aster.example", "role_grant", "Add eligible member to role", "user", "ines.duarte@aster.example")
	alter(-4, 12.6, "Microsoft password reset service", "password_reset", "Self-service password reset", "user", "marcus.bell@aster.example")

	// ── what was not normal ─────────────────────────────────────────────
	var found []finding
	raise := func(rule, about, title, detail, mode string, ev map[string]any, events ...*signIn) {
		events = slices.DeleteFunc(events, func(e *signIn) bool { return e == nil })
		if len(events) == 0 {
			return
		}
		sev := ""
		for _, r := range monitorRules {
			if r[0] == rule {
				sev = r[5]
				if r[4] == "baseline" {
					ev["kind"] = "baseline"
				} else {
					ev["kind"] = "rule"
				}
			}
		}
		found = append(found, finding{rule, about, title, detail, sev, mode, ev, events})
	}
	odd := func(e signIn, state string) *signIn { e.odd = state; return put(e) }
	days := func(v string, n int) map[string]any { return map[string]any{"value": v, "days": n} }

	grant := alter(-2, 16.4, "viktor.novak@aster.example", "role_grant", "Add app role assignment to service principal", "servicePrincipal", "hr-sync")
	raise("NHI-004", "hr-sync", "viktor.novak@aster.example gave hr-sync the permission User.ReadWrite.All", "The app can now change every user account in the directory. It could only read them before.", "live", map[string]any{"permission": "User.ReadWrite.All", "api": "Microsoft Graph", "granted_by": "viktor.novak@aster.example", "consent": "for the whole company"}, grant)

	bot := of(appHabits, "teams-alert-bot")
	var refused []*signIn
	for i := range 38 {
		e := app(bot, at(-1, 14+float64(i)*0.024), "Microsoft Teams")
		e.outcome, e.code, e.reason, e.odd = "failure", "7000215", "The client secret is wrong", "pending"
		refused = append(refused, put(e))
	}
	raise("NHI-007", bot.name, "teams-alert-bot was refused 38 times within an hour", "Every try used a wrong client secret. The app signs in 4 times on a normal day.", "live", map[string]any{"failures": 38, "within": "55 minutes", "reason": "The client secret is wrong"}, refused...)

	raise("NHI-011", "old-reporting-app", "New app created: invoice-approval-test", "priya.nair@aster.example added it from the Azure Portal.", "live", map[string]any{"created_by": "priya.nair@aster.example", "sign_in_audience": "This company only", "owner": "none"}, alter(-3, 11.2, "priya.nair@aster.example", "identity_create", "Add application", "application", "invoice-approval-test"))

	gh := of(appHabits, "mi-github-deploy")
	var away []*signIn
	for i := range 5 {
		e := app(gh, at(-1, 2.6+float64(i)*0.13), "Azure Resource Manager")
		e.net = nets["bucharest"]
		away = append(away, odd(e, "suspect"))
	}
	raise("NHI-021", gh.name, "mi-github-deploy signed in from a network it has not used before", "The five sign-ins came from a hosting company in Bucharest within half an hour. The app has only ever run on GitHub.", "live", map[string]any{"score": 0.93, "value": "9009", "normal": []any{days("36459", 24)}}, away...)

	okta := of(appHabits, "okta-provisioning")
	raise("NHI-023", okta.name, "okta-provisioning asked for Azure Key Vault for the first time", "Until now it has only used Microsoft Graph.", "live", map[string]any{"score": 0.61, "value": "Azure Key Vault", "normal": []any{days("Microsoft Graph", 40)}}, odd(app(okta, at(-2, 5.3), "Azure Key Vault"), "pending"), odd(app(okta, at(-2, 5.4), "Azure Key Vault"), "pending"))

	sunday := -1
	for at(sunday, 0).Weekday() != time.Sunday {
		sunday--
	}
	hr := of(appHabits, "hr-sync")
	raise("NHI-026", hr.name, "hr-sync signed in outside its weekly schedule", "It ran on Sunday at 02:14. It works Monday to Friday between 07:00 and 18:00.", "live", map[string]any{"score": 0.38, "value": "Sunday 02:00", "normal": []any{days("Monday to Friday, 07:00 to 18:00", 28)}}, odd(app(hr, at(sunday, 2.23), "Microsoft Graph"), "pending"), odd(app(hr, at(sunday, 2.26), "Microsoft Graph"), "pending"))

	tomas := of(userHabits, "Tomas Reyes")
	near := put(user(tomas, at(-1, 9.1), "Microsoft Teams"))
	far := user(tomas, at(-1, 9.78), "Outlook")
	far.net, far.os, far.browser, far.agent, far.trust = nets["singapore"], "Windows", "Chrome", "Chrome on Windows", "unknown"
	far2 := far
	far2.at, far2.app, far2.target = at(-1, 9.86), "SharePoint Online", "SharePoint Online"
	raise("HI-022", tomas.name, "tomas.reyes@aster.example signed in from NL and SG within an hour", "Amsterdam at 09:06, Singapore at 09:47. The second sign-in used another kind of device and passed the second factor.", "live", map[string]any{"countries": []string{"NL", "SG"}, "minutes_apart": 41, "distance_km": 10510, "second_factor": "confirmed"}, near, odd(far, "suspect"), odd(far2, "suspect"))

	raise("HI-003", "Hana Suzuki", "Admin role Application Administrator given to hana.suzuki@aster.example", "viktor.novak@aster.example gave the role without an end date.", "live", map[string]any{"role": "Application Administrator", "given_by": "viktor.novak@aster.example", "ends": "never"}, alter(0, 0.4, "viktor.novak@aster.example", "role_grant", "Add member to role", "user", "hana.suzuki@aster.example"))

	var shut []*signIn
	for i := range 9 {
		e := user(habit{name: "Nils Berg", place: "berlin", os: "Windows", browser: "Chrome"}, at(-3, 22+float64(i)*0.05), "Outlook")
		e.outcome, e.code, e.reason, e.trust, e.odd = "failure", "50057", "The account is disabled", "unknown", "pending"
		shut = append(shut, put(e))
	}
	raise("HI-009", "Nils Berg", "9 sign-ins to the disabled account nils.berg@aster.example", "All were refused. They came from one address in Berlin within half an hour.", "live", map[string]any{"attempts": 9, "address": "84.140.31.0/24", "result": "all refused"}, shut...)

	chloe := of(userHabits, "Chloe Martin")
	first := func(h habit, mode string, day int, hour float64, name string, normal ...any) {
		raise("HI-031", h.name, mail[h.name]+" opened "+name+" for the first time", "", mode, map[string]any{"score": 0.4, "value": name, "normal": normal}, odd(user(h, at(day, hour), name), "pending"))
	}
	first(chloe, "live", -1, 13.2, "HostedCalendar", days("Microsoft Teams", 24), days("Outlook", 23), days("Canva", 19), days("SharePoint Online", 11))
	first(chloe, "live", -2, 10.6, "Power Automate", days("Microsoft Teams", 24), days("Outlook", 23), days("Canva", 19), days("SharePoint Online", 11))
	first(of(userHabits, "Daniel Osei"), "live", -3, 9.4, "Power BI", days("Outlook", 24), days("Workday", 22), days("Excel Online", 20))
	jonas := of(userHabits, "Jonas Weber")
	trip := user(jonas, at(-2, 8.3), "Microsoft Teams")
	trip.net = nets["lisbon"]
	trip2 := user(jonas, at(-2, 14.9), "Databricks")
	trip2.net = nets["lisbon"]
	raise("HI-032", jonas.name, "jonas.weber@aster.example signed in from a new country, Portugal", "", "live", map[string]any{"score": 0.66, "value": "PT", "normal": []any{days("DE", 24)}}, odd(trip, "pending"), odd(trip2, "pending"))
	aisha := of(userHabits, "Aisha Khan")
	dev := user(aisha, at(-1, 11.1), "Microsoft Defender")
	dev.os, dev.agent = "Linux", "Firefox on Linux"
	raise("HI-034", aisha.name, "aisha.khan@aster.example signed in with Linux for the first time", "", "live", map[string]any{"score": 0.35, "value": "Linux", "normal": []any{days("macOS", 24)}}, odd(dev, "pending"))
	marcus := of(userHabits, "Marcus Bell")
	raise("HI-036", marcus.name, "marcus.bell@aster.example signed in outside the weekly schedule", "", "live", map[string]any{"score": 0.31, "value": "Sunday 03:00", "normal": []any{days("Monday to Friday, 07:00 to 18:00", 24)}}, odd(user(marcus, at(sunday, 3.3), "Outlook"), "pending"))

	// from pictures that are still on trial
	first(of(userHabits, "Luca Bianchi"), "shadow", -2, 15.1, "Grafana", days("Azure Portal", 13), days("GitHub Enterprise", 12), days("Microsoft Teams", 10))
	first(of(userHabits, "Ines Duarte"), "shadow", -1, 12.9, "Miro", days("Microsoft Teams", 12), days("Figma", 11), days("Outlook", 9))
	first(of(userHabits, "Grace Okafor"), "shadow", -4, 9.7, "LinkedIn", days("Outlook", 11), days("Microsoft Teams", 10), days("Canva", 8))
	portal := of(appHabits, "customer-portal")
	raise("NHI-023", portal.name, "customer-portal asked for SharePoint Online for the first time", "", "shadow", map[string]any{"score": 0.44, "value": "SharePoint Online", "normal": []any{days("Microsoft Graph", 18)}}, odd(app(portal, at(-1, 6.6), "SharePoint Online"), "pending"))

	return w.keepWatch(ctx, db, t, c, log, found, oid)
}

func oidOf(named map[string]string, oid func(string) string, mail map[string]string, target string) string {
	if named[target] != "" {
		return oid(target)
	}
	for n, m := range mail {
		if m == target && named[n] != "" {
			return oid(n)
		}
	}
	return ""
}

func null(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// keepWatch stores all of it in the tables of the monitor.
func (w *world) keepWatch(ctx context.Context, db *store.DB, t *store.Tenant, c *conn, log []*signIn, found []finding, oid func(string) string) error {
	if err := MonitorTables(ctx, db, t.Schema); err != nil {
		return err
	}
	sort.Slice(log, func(i, j int) bool { return log[i].at.Before(log[j].at) })
	schema := t.Schema.String()
	err := db.Tx(ctx, func(tx pgx.Tx) error {
		cols := []string{"event_id", "tenant_id", "connection_id", "native_event_id", "time", "ingested_at", "log_type", "category", "identity_class", "principal_id", "actor_name", "action", "native_action", "outcome", "failure_code", "failure_reason", "ip", "country", "city", "asn", "asn_org", "network_class",
			"client_app_name", "user_agent", "browser", "device_os", "device_trust", "auth_method", "credential_type", "interactive", "target_type", "target_name", "target_principal_id", "flag"}
		if _, err := tx.CopyFrom(ctx, pgx.Identifier{schema, "events"}, cols, pgx.CopyFromSlice(len(log), func(i int) ([]any, error) {
			e := log[i]
			ip := ""
			if e.net.prefix != "" {
				ip = fmt.Sprintf("%s.%d", e.net.prefix, e.host)
			}
			return []any{e.id, c.scope, c.id, "native-" + e.id, e.at, e.at.Add(40 * time.Second), e.log, e.category, e.class, null(e.principal), e.actor, e.action, e.native, e.outcome, null(e.code), null(e.reason), null(ip), null(e.net.country), null(e.net.city), null(e.net.asn), null(e.net.org), null(e.net.kind),
				null(e.app), null(e.agent), null(e.browser), null(e.os), null(e.trust), null(e.method), null(e.credential), e.log == "signin_user", null(e.targetKind), null(e.target), null(e.targetID), map[bool]any{true: "held"}[e.odd != ""]}, nil
		})); err != nil {
			return err
		}
		for _, r := range monitorRules {
			if _, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {rules} (rule_id, title, description, identity_class, kind, default_severity, source) VALUES ($1,$2,$3,$4,$5,$6,'example')"), r[0], r[1], r[2], r[3], r[4], r[5]); err != nil {
				return err
			}
		}
		for _, f := range found {
			from, to := f.events[0].at, f.events[0].at
			for _, e := range f.events {
				if e.at.Before(from) {
					from = e.at
				}
				if e.at.After(to) {
					to = e.at
				}
			}
			class, who := "human", null(oid(f.about))
			if strings.HasPrefix(f.rule, "NHI") {
				class = "non_human"
			}
			if f.about == "old-reporting-app" { // an app discovery has not read yet
				who = nil
			}
			id := f.rule + "-" + ids.Hash(f.title)[:12]
			ev, _ := json.Marshal(f.evidence)
			if _, err := tx.Exec(ctx, t.Schema.SQL(`INSERT INTO {alerts} (alert_id, connection_id, rule_id, principal_id, identity_class, severity, mode, title, detail, first_seen, last_seen, event_count, evidence, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$11,$11)`),
				id, c.id, f.rule, who, class, f.severity, f.mode, f.title, f.detail, from, to, len(f.events), ev); err != nil {
				return err
			}
			for _, e := range f.events {
				if _, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {alert_events} VALUES ($1,$2)"), id, e.id); err != nil {
					return err
				}
			}
		}
		for i, list := range [][]habit{appHabits, userHabits} {
			for _, h := range list {
				if err := w.learned(ctx, tx, t, c, h, []string{"non_human", "human"}[i], oid(h.name), log); err != nil {
					return err
				}
			}
		}
		// nobody runs the monitor for the example, so its last check never gets old
		_, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {monitor_state} (connection_id, updated_at) VALUES ($1, now() + interval '10 years')"), c.id)
		return err
	})
	if err != nil {
		return err
	}
	_, err = monitor.Count(ctx, db, t)
	return err
}

// learned stores what is normal for one identity: every value of every signal
// with how often and on which days it was seen.
func (w *world) learned(ctx context.Context, tx pgx.Tx, t *store.Tenant, c *conn, h habit, class, id string, log []*signIn) error {
	type value struct {
		n           int
		days        map[string]bool
		state       string
		first, last time.Time
	}
	seen := map[[2]string]*value{}
	active, n := map[string]bool{}, 0
	var from, to time.Time
	for _, e := range log {
		if e.principal != id || e.category != "authentication" {
			continue
		}
		day := e.at.Format("2006-01-02")
		if e.odd == "" {
			active[day] = true
			n++
		}
		if from.IsZero() {
			from = e.at
		}
		to = e.at
		note := func(signal, v string) {
			if v == "" || v == "|" {
				return
			}
			x := seen[[2]string{signal, v}]
			if x == nil {
				x = &value{days: map[string]bool{}, state: "learned", first: e.at}
				if e.odd != "" {
					x.state = e.odd
				}
				seen[[2]string{signal, v}] = x
			}
			if e.odd == "" {
				x.state = "learned"
			}
			x.n++
			x.days[day], x.last = true, e.at
		}
		note("country", e.net.country)
		note("asn", e.net.asn)
		note("network_class", e.net.kind)
		note("app", e.app)
		note("resource", e.resource)
		note("device_os", e.os)
		note("browser", e.browser)
		note("device_trust", e.trust)
		note("auth_method", e.method)
		note("credential_type", e.credential)
		note("failure_code", e.code)
		if e.os != "" {
			note("country|device_os", e.net.country+"|"+e.os)
		}
	}
	since := w.today.AddDate(0, 0, max(h.from+14, -26))
	if h.state == "learning" {
		since = from
	}
	if _, err := tx.Exec(ctx, t.Schema.SQL(`INSERT INTO {baselines} (principal_id, connection_id, identity_class, state, state_since, events_learned, active_days, history_from, history_to, last_scored_at, model, stats) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'{}')`),
		id, c.id, class, h.state, since, n, len(active), from, to, w.today.Add(-2*time.Minute), map[string]string{"human": "entra-human/v1", "non_human": "entra-nhi/v1"}[class]); err != nil {
		return err
	}
	keys := make([][2]string, 0, len(seen))
	for k := range seen {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool { return keys[i][0]+keys[i][1] < keys[j][0]+keys[j][1] })
	for _, k := range keys {
		x := seen[k]
		days := make([]string, 0, len(x.days))
		for d := range x.days {
			days = append(days, d)
		}
		sort.Strings(days)
		raw, _ := json.Marshal(days)
		if _, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {baseline_values} (principal_id, signal, value, status, count, first_seen, last_seen, days) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)"), id, k[0], k[1], x.state, x.n, x.first, x.last, raw); err != nil {
			return err
		}
	}
	return nil
}

// Directory fills a tenant with the Entra directory of the example company and
// what the NHI monitor knows about it, without the ninety days before. Tests
// use it.
func Directory(ctx context.Context, db *store.DB, t *store.Tenant, now time.Time) (connection string, err error) {
	w := newWorld(now.UTC().Truncate(time.Minute))
	c := w.by["entra"]
	c.id = "con-" + ids.Hash(t.ID, c.key)[:20]
	w.conns, w.day, w.now = []*conn{c}, 0, w.today
	if _, err := db.Pool.Exec(ctx, t.Schema.SQL(`INSERT INTO {platform_connection} (id, tenant_id, platform, scope_type, scope_id, display_name, endpoint_url, credential_ref, capabilities, status, settings, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'{}','active','{}','test')`),
		c.id, t.ID, c.platform, c.scopeType, c.scope, c.name, c.endpoint, c.access); err != nil {
		return "", err
	}
	run, err := ingest.Start(ctx, db, t, c.id, "schedule", w.now)
	if err != nil {
		return "", err
	}
	res, err := ingest.Apply(ctx, db, ingest.Run{ID: run, Tenant: t, Connection: c.id, Platform: c.platform, At: w.now, Complete: true}, w.batch(c))
	if err != nil {
		return "", err
	}
	if err := ingest.Finish(ctx, db, t, run, "complete", res, ingest.Problem{}, w.now); err != nil {
		return "", err
	}
	return c.id, w.watch(ctx, db, t)
}
