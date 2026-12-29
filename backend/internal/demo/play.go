package demo

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/behaviour"
	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/engine"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/ingest"
	"github.com/deepalgorithms/nhi/internal/store"
)

// owned names the team of an identity, as a person would do with a tag.
func (w *world) owned(c, native, team string) {
	x := w.by[c].idents[native]
	x.OwnerTeam, x.Owner = team, lead[team]
	w.who[native] = "priya.nair@aster.example"
}

func (w *world) rotate(c string, keys ...string) {
	for _, k := range keys {
		x := w.by[c].creds[k]
		x.Rotated = w.ago(0)
		w.who[x.Native] = "viktor.novak@aster.example"
	}
}

func (w *world) remove(c, native string) {
	x := w.by[c]
	delete(x.idents, native)
	for k, v := range x.creds {
		if v.Principal == native {
			delete(x.creds, k)
		}
	}
	w.who[native] = "luca.bianchi@aster.example"
}

// waves are the days on which the security team closed part of the backlog.
var waves = []int{-82, -75, -63, -54, -44, -37, -26, -16, -8}

type debt struct {
	x           *ident
	k           *cred
	team, owner string
}

// backlog is how the company looked before it began: most identities without
// an owner, most credentials never rotated. Each piece is dealt with in one
// of the waves.
func (w *world) backlog() {
	w.debts = map[int][]debt{}
	for _, c := range w.conns {
		for _, n := range c.order {
			if x := c.idents[n]; !x.Human && x.OwnerTeam != "" && num(n+"o")%10 < 7 {
				d := waves[num(n+"w")%len(waves)]
				w.debts[d] = append(w.debts[d], debt{x: x, team: x.OwnerTeam, owner: x.Owner})
				x.OwnerTeam, x.Owner = "", ""
			}
		}
		for _, k := range sorted(c.creds) {
			if x := c.creds[k]; num(k+"r")%10 < 5 && x.Created.Before(w.start.AddDate(0, 0, -95)) && x.live && k != "aws_access_keyAKIAEXAMPLEJENKINS01" {
				x.Rotated = nil
				d := waves[num(k+"w")%len(waves)]
				w.debts[d] = append(w.debts[d], debt{k: x})
			}
		}
	}
}

// steps is what happened at the company, by day.
func (w *world) step() {
	if w.day == -90 {
		w.backlog()
	}
	for _, d := range w.debts[w.day] {
		if d.x != nil {
			d.x.OwnerTeam, d.x.Owner = d.team, d.owner
			w.who[d.x.Native] = "elena.rossi@aster.example"
		} else {
			d.k.Rotated = w.ago(0)
			w.who[d.k.Native] = "viktor.novak@aster.example"
		}
	}
	a, k := w.by["aws-prod"], w.by["k8s"]
	r := func(n string) string { return arn(prod, "role", n) }
	switch w.day {
	case -80: // the first round of cleaning up
		w.rotate("aws-prod", "aws_secretsmanager_secretarn:aws:secretsmanager:eu-west-1:"+prod+":secret:marketing/mailing-list")
	case -74:
		w.p(a, arn(prod, "user", "svc-old-crm"), "svc-old-crm", "aws_iam_user", "", 1400, 310, nil)
		w.can(a, arn(prod, "user", "svc-old-crm"), "aws_managed_policy", "AdministratorAccess", 310, l("*"), l("*"))
	case -66:
		w.owned("k8s", "system:serviceaccount:batch:default", "Logistics")
		w.owned("aws-prod", arn(prod, "role", "legacy-admin"), "Platform")
	case -61:
		w.remove("aws-prod", arn(prod, "user", "svc-old-crm"))
		delete(a.ents, arn(prod, "user", "svc-old-crm")+"AdministratorAccess")
	case -52:
		w.rotate("ping", "ping_client_secretcs-shop")
		w.rotate("kong", "kong_jwtjwt-mobile")
	case -47:
		w.owned("github", "github_workflow/old-reports/build.yml", "Data")
		w.owned("jenkins", "user/automation", "Platform")
	case -40:
		delete(a.ents, r("order-worker")+"unused")
		w.rotate("vault", "vault_secret_idsid-ops-automation", "vault_static_secretsecret/payments/psp", "vault_static_secretsecret/orders/db")
	case -33: // the batch jobs get rights through the default account
		k.give("edit", "system:serviceaccount:batch:default")
		w.who["edit"] = "marcus.bell@aster.example"
	case -29:
		w.rotate("aws-prod", "aws_secretsmanager_secretarn:aws:secretsmanager:eu-west-1:"+prod+":secret:payments/stripe-key", "aws_secretsmanager_secretarn:aws:secretsmanager:eu-west-1:"+prod+":secret:payments/orders-db")
		w.rotate("aws-data", "aws_secretsmanager_secretarn:aws:secretsmanager:eu-central-1:"+data+":secret:warehouse/snowflake")
	case -24:
		delete(w.by["entra"].idents, guid("spnewsletter-connector"))
		w.who[guid("spnewsletter-connector")] = "aisha.khan@aster.example"
	case -20:
		p := w.p(a, "arn:aws:lambda:eu-west-1:"+prod+":function:returns-portal", "returns-portal", "aws_lambda", "Storefront", 0, 0, ingest.Facts{"runtime": "nodejs22.x"})
		w.app(a, r("platform-shared"), "aws_workload_role", "aws_lambda", p.Native)
	case -17:
		w.rotate("kafka", "kafka_scramscram-orders-producer", "kafka_scramscram-payments-consumer", "kafka_scramscram-connect")
		w.rotate("rabbit", "rmq_passwordpw-invoice-worker", "rmq_passwordpw-mail-worker", "rmq_passwordpw-thumbnailer")
	case -15:
		a.idents["arn:aws:ec2:eu-west-1:"+prod+":instance/i-0a41c9e27b0d3f115"].Facts["imds_v2_required"] = true
	case -12: // a quick fix that stayed
		w.can(a, r("order-worker"), "aws_managed_policy", "AmazonS3FullAccess", 0.5, l("s3:*"), l("*"))
		w.who["AmazonS3FullAccess"], w.who[r("order-worker")] = "marcus.bell@aster.example", "marcus.bell@aster.example"
	case -9:
		w.owned("kafka", "User:connect", "Data")
		w.owned("entra", guid("appteams-alert-bot"), "Security")
	case -6:
		w.leaks = append(w.leaks, leak{cred: "aws_access_keyAKIAEXAMPLEJENKINS01", repo: "aster-retail/web", file: "scripts/release.sh", branch: "main", host: "github", kind: "AWS access key", commit: "8f41c2d9e07b", mail: "ines.duarte@aster.example", line: 14, day: -6, fixed: 1, verification: "live"})
	case -4:
		a.res["aster-open-data"] = ingest.Resource{Native: "arn:aws:s3:::aster-customer-photos", Name: "aster-customer-photos", Type: "aws_s3_bucket", Sensitivity: "confidential", OwnerTeam: "Marketing", Public: true, Region: a.place}
	case -2:
		a.binds["pf"] = ingest.Binding{Principal: r("partner-feed"), Type: "aws_trust", Trust: ingest.Facts{"account": "555019998877", "external_id": false}, Used: w.ago(0.2), Sessions: 4}
		w.who["555019998877"] = "marcus.bell@aster.example"
	}
	if w.day == -40 { // two older leaks, one of them not real
		w.leaks = append(w.leaks,
			leak{cred: "", repo: "aster-retail/infra", file: "ansible/group_vars/all.yml", branch: "main", host: "github", kind: "Private key", commit: "1d9be0337ac2", mail: "nils.berg@aster.example", line: 88, day: -40, fixed: -31, verification: "dead", history: true},
			leak{cred: "", repo: "aster-retail/web", file: "test/fixtures/stripe.json", branch: "main", host: "github", kind: "Stripe secret key", commit: "77c0aa91f35e", mail: "tomas.reyes@aster.example", line: 3, day: -40, fixed: 1, verification: "dead", decision: "false_alarm", note: "Test key from the Stripe documentation"})
	}
	if w.day == -18 {
		w.leaks = append(w.leaks,
			leak{cred: "jenkins_credentialcred/npm-publish", repo: "aster-retail/design-system", file: ".npmrc", branch: "main", host: "github", kind: "npm token", commit: "c4e8812b06fd", mail: "ines.duarte@aster.example", line: 2, day: -18, fixed: -14, verification: "dead"},
			leak{cred: "", repo: "platform/helm-charts", file: "charts/grafana/values.yaml", branch: "main", host: "gitlab", kind: "Password in URL", commit: "0b7dd21e94aa", mail: "viktor.novak@aster.example", line: 41, day: -18, fixed: 1, verification: "unknown"})
	}
	if w.day == -1 {
		w.leaks = append(w.leaks, leak{cred: "kong_key_authkey-price", repo: "aster-retail/web", file: "docs/partners.md", branch: "docs/partner-guide", host: "github", kind: "Generic API key", commit: "e19f7ac05d63", mail: "chloe.martin@aster.example", line: 57, day: -1, fixed: 1, verification: "unknown"})
	}
}

func (w *world) batch(c *conn) *ingest.Batch {
	b := &ingest.Batch{Actors: w.who}
	b.Principals = make([]ingest.Principal, 0, len(c.idents))
	for _, n := range c.order {
		x := c.idents[n]
		if x == nil {
			continue
		}
		if x.live && !(x.profile == nil && !slices.Contains([]string{"aws", "entra", "okta", "ping", "github", "jenkins"}, c.platform)) {
			x.Active = w.ago(float64(1+num(n)%40) / 60)
		}
		b.Principals = append(b.Principals, x.Principal)
	}
	for _, k := range sorted(c.creds) {
		x := c.creds[k]
		if x.live {
			x.Used = w.ago(float64(1+num(k)%50) / 60)
			if o := c.idents[x.Principal]; o != nil && o.profile != nil && o.profile.net != "" {
				x.UsedFrom = o.profile.net + ".18"
			}
		}
		b.Credentials = append(b.Credentials, x.Credential)
	}
	for _, k := range sorted(c.roles) {
		b.Roles = append(b.Roles, *c.roles[k])
	}
	for _, k := range sorted(c.groups) {
		b.Groups = append(b.Groups, *c.groups[k])
	}
	for _, k := range sorted(c.assign) {
		b.Assignments = append(b.Assignments, c.assign[k])
	}
	for _, k := range sorted(c.ents) {
		e := c.ents[k]
		if e.Used != nil && w.start.Sub(*e.Used) < 24*time.Hour { // in use at the start, so in use since
			e.Used = w.ago(0.2)
		}
		b.Entitlements = append(b.Entitlements, e)
	}
	for _, k := range sorted(c.binds) {
		x := c.binds[k]
		x.Used = w.ago(0.1)
		x.Sessions += int64((w.day + 90) * (1 + num(k)%9))
		b.Bindings = append(b.Bindings, x)
	}
	for _, k := range sorted(c.res) {
		b.Resources = append(b.Resources, c.res[k])
	}
	return b
}

func sorted[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}

const activityDays = 40

// events is one day of activity up to the given moment.
func (w *world) events(from, to time.Time) []behaviour.Event {
	var out []behaviour.Event
	weekend := from.Weekday() == time.Saturday || from.Weekday() == time.Sunday
	for _, c := range w.conns {
		if c.key == "entra" {
			continue // the NHI monitor watches it, see monitor.go
		}
		for _, n := range c.order {
			x := c.idents[n]
			if x == nil || x.profile == nil || len(x.profile.actions) == 0 {
				continue
			}
			p := x.profile
			calls := p.calls + int(float64(p.calls)*0.3*(w.rng.Float64()-0.5))
			if p.office && weekend {
				calls = 0
			}
			add := func(at time.Time, action, resource, ip, land, result, code string) {
				if at.Before(from) || !at.Before(to) {
					return
				}
				svc := c.platform
				if c.platform == "aws" {
					for i := range action {
						if action[i] == ':' {
							svc = action[:i]
							break
						}
					}
				}
				out = append(out, behaviour.Event{ID: fmt.Sprintf("evt-%016x", w.rng.Uint64()), Connection: c.id, Platform: c.platform, Principal: ingest.ObjectID(c.id, "principal", n), Actor: x.Name, At: at,
					Service: svc, Action: action, Resource: resource, Result: result, Error: code, Write: isWrite(action), IP: ip, Country: land, Agent: p.agent})
			}
			for range calls {
				h := w.rng.Float64() * 24
				if p.office {
					h = 7 + w.rng.Float64()*10
				}
				at := from.Add(time.Duration(h * float64(time.Hour)))
				i := w.rng.IntN(len(p.actions))
				if w.rng.IntN(3) == 0 {
					i = 0
				}
				res := ""
				if len(p.resources) > 0 {
					res = p.resources[w.rng.IntN(len(p.resources))]
				}
				result, code := "success", ""
				if w.rng.IntN(70) == 0 {
					result, code = "error", "ThrottlingException"
				}
				add(at, p.actions[i], res, fmt.Sprintf("%s.%d", p.net, 10+w.rng.IntN(12)), p.land, result, code)
			}
			// what does not fit
			day := func(h, m int) time.Time { return from.Add(time.Duration(h)*time.Hour + time.Duration(m)*time.Minute) }
			switch {
			case x.Name == "svc-jenkins-deploy" && w.day == -1:
				for i := range 6 {
					add(day(2, 14+i*3), []string{"sts:GetCallerIdentity", "secretsmanager:ListSecrets", "secretsmanager:GetSecretValue", "iam:CreateAccessKey"}[i%4], map[bool]string{true: "payments/stripe-key"}[i%4 == 2], "102.129.145.7", "BR", map[bool]string{true: "denied", false: "success"}[i%4 == 3], map[bool]string{true: "AccessDenied"}[i%4 == 3])
				}
			case x.Name == "partner-feed" && w.day == -1:
				for i := range 90 {
					add(day(3, i%50), "s3:GetObject", "arn:aws:s3:::aster-partner-feed", "34.250.7.14", "IE", "success", "")
				}
			case x.Name == "customer-export" && w.day == -3:
				for i := range 70 {
					add(day(21, i%55), "USER.READ", "customers", "10.61.2.11", "IE", "success", "")
				}
			case x.Name == "code-review-assistant" && w.day == -5:
				add(day(11, 20), "repo.update_branch_protection", "aster-retail/payments", "52.7.80.12", "US", "success", "")
			case x.Name == "payments-api" && c.platform == "aws" && w.day == 0:
				add(day(1, 12), "kms:DescribeKey", "", "10.20.4.12", "IE", "success", "")
			}
		}
	}
	return out
}

func isWrite(a string) bool {
	for _, w := range []string{"Put", "Create", "Update", "Delete", "Send", "Publish", "Pass", "Register", "POST", "PATCH", "push", "INSERT", "UPDATE", "PRODUCE", "update", "create", "publish", "Attach", "/write"} {
		if len(a) >= len(w) {
			for i := 0; i+len(w) <= len(a); i++ {
				if a[i:i+len(w)] == w {
					return true
				}
			}
		}
	}
	return false
}

func (w *world) storeLeaks(ctx context.Context, db *store.DB, t *store.Tenant) error {
	return db.Tx(ctx, func(tx pgx.Tx) error {
		for _, x := range w.leaks {
			fp := ids.Hash("example leak", x.commit)
			for _, c := range w.conns {
				if k := c.creds[x.cred]; k != nil && x.cred != "" {
					fp = k.Fingerprint
				}
			}
			at := w.today.AddDate(0, 0, x.day).Add(-3 * time.Hour)
			status, fixed := "active", any(nil)
			if x.fixed <= w.day {
				status, fixed = "remediated", w.today.AddDate(0, 0, x.fixed)
			}
			var by, decided any
			if x.decision != "" {
				by, decided = "aisha.khan@aster.example", at.Add(26*time.Hour)
			}
			if _, err := tx.Exec(ctx, t.Schema.SQL(`INSERT INTO {secret_finding} (id, tenant_id, scanner_name, fingerprint, repository_path, file_path, line_number, commit_hash, committer_email, detection_status, detected_at, remediated_at,
					code_host, branch, secret_type, severity, redacted, verification, in_history, confidence, decision, decision_note, decided_by, decided_at)
				VALUES ($1,$2,'gitleaks',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,nullif($20,''),nullif($21,''),$22,$23)
				ON CONFLICT (id) DO UPDATE SET detection_status = excluded.detection_status, remediated_at = excluded.remediated_at`),
				"sec-"+ids.Hash(x.commit)[:24], t.ID, fp, x.repo, x.file, x.line, x.commit, x.mail, status, at, fixed, x.host, x.branch, x.kind, map[bool]string{true: "critical", false: "medium"}[x.verification == "live"],
				"••••"+x.commit[:4], x.verification, x.history, 0.6+float64(num(x.commit)%40)/100, x.decision, x.note, by, decided); err != nil {
				return err
			}
		}
		return nil
	})
}

// Play fills a tenant with the example company, one day after the other from
// day -90 to day 0, and tells after each.
func Play(ctx context.Context, db *store.DB, t *store.Tenant, now time.Time, told func(day int, sum *engine.Summary)) error {
	w := newWorld(now.UTC().Truncate(time.Minute))
	s := t.Schema
	for _, c := range w.conns {
		c.id = "con-" + ids.Hash(t.ID, c.key)[:20]
		p := catalog.ByKey(c.platform)
		if _, err := db.Pool.Exec(ctx, s.SQL(`INSERT INTO {platform_connection} (id, tenant_id, platform, scope_type, scope_id, display_name, datacenter_location, endpoint_url, credential_ref, capabilities, status, environment, settings, created_by, created_at)
			VALUES ($1,$2,$3,$4,$5,$6,nullif($7,''),$8,$9,$10,'active',nullif($11,''),'{"example": true}','elena.rossi@aster.example',$12)`),
			c.id, t.ID, c.platform, c.scopeType, c.scope, c.name, c.place, c.endpoint, c.access, p.Reads, c.env, w.start); err != nil {
			return err
		}
		quick := []string{} // what may be fixed with one click
		for _, q := range catalog.QuicksOf(c.platform) {
			quick = append(quick, q.Key)
		}
		approvals := map[string]int{"low": 1, "medium": 1, "high": 1}
		if c.platform == "kubernetes" {
			approvals["low"] = 0
		}
		if _, err := db.Pool.Exec(ctx, s.SQL(`INSERT INTO {ispm_connection_settings} (tenant_id, connection_id, platform, one_click_enabled, allowed_actions, required_approvals, updated_by) VALUES ($1,$2,$3,$4,$5,$6,'elena.rossi@aster.example')`), t.ID, c.id, c.platform, len(quick) > 0, quick, approvals); err != nil {
			return err
		}
	}
	for _, x := range [][4]string{{"aws", "555010000001", "vendor", "Datadog"}, {"aws", "555010000002", "vendor", "Snowflake"}} {
		if _, err := db.Pool.Exec(ctx, s.SQL(`INSERT INTO {ispm_scope_registry} (platform, scope_id, scope_type, scope_name, notes) VALUES ($1,$2,$3,$4,'Contract on file')`), x[0], x[1], x[2], x[3]); err != nil {
			return err
		}
	}
	for i, r := range [][3]string{{"github", "aster-retail/web", "done"}, {"github", "aster-retail/payments", "done"}, {"github", "aster-retail/infra", "done"}, {"github", "aster-retail/design-system", "none"}, {"gitlab", "platform/helm-charts", "none"}, {"bitbucket", "legacy/warehouse-app", "none"}} {
		var hist any
		if r[2] == "done" {
			hist = w.today.AddDate(0, 0, -39)
		}
		if _, err := db.Pool.Exec(ctx, s.SQL(`INSERT INTO {code_repository} (id, tenant_id, code_host, path, is_private, last_scanned_at, last_commit, history_status, history_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`),
			"rep-"+ids.Hash(t.ID, r[1])[:20], t.ID, r[0], r[1], r[1] != "aster-retail/design-system", w.today.Add(-time.Duration(40+i*7)*time.Minute), ids.Hash(r[1])[:12], r[2], hist); err != nil {
			return err
		}
	}
	for ; w.day <= 0; w.day++ {
		w.now = w.today.AddDate(0, 0, w.day)
		w.who = map[string]string{}
		w.step()
		if err := w.storeLeaks(ctx, db, t); err != nil {
			return err
		}
		for i, c := range w.conns {
			at := w.now.Add(-time.Duration(20-i) * time.Minute)
			run, err := ingest.Start(ctx, db, t, c.id, "schedule", at)
			if err != nil {
				return err
			}
			if c.key == "ping" && w.day == 0 { // one sign-in that no longer works
				if err := ingest.Finish(ctx, db, t, run, "failed", ingest.Result{}, ingest.Problem{Message: "PingOne answered 401: the client secret of the reader has expired", SignIn: true}, at.Add(4*time.Second)); err != nil {
					return err
				}
				if _, err := db.Pool.Exec(ctx, s.SQL(`INSERT INTO {alert} (id, tenant_id, kind, severity, platform, connection_id, subject_name, title, detail, ref_type, ref_id, dedupe_key, created_at)
					VALUES ($1,$2,'sync_failed','medium','ping',$3,$4,'Customer sign-in could not be read','PingOne answered 401: the client secret of the reader has expired','connection',$3,$5,$6)`), ids.New("alr"), t.ID, c.id, c.name, "sync:"+run, at); err != nil {
					return err
				}
				continue
			}
			complete := !(c.key == "kong" && w.day == 0)
			res, err := ingest.Apply(ctx, db, ingest.Run{ID: run, Tenant: t, Connection: c.id, Platform: c.platform, At: at, Complete: complete}, w.batch(c))
			if err != nil {
				return fmt.Errorf("%s, day %d: %w", c.key, w.day, err)
			}
			status, problem := "complete", ingest.Problem{}
			if !complete {
				status, problem.Message = "partial", "The list of plugins could not be read: 403 from /plugins"
			}
			if err := ingest.Finish(ctx, db, t, run, status, res, problem, at.Add(time.Duration(6+num(c.key)%40)*time.Second)); err != nil {
				return err
			}
		}
		if w.day >= -activityDays {
			from := time.Date(w.now.Year(), w.now.Month(), w.now.Day(), 0, 0, 0, 0, time.UTC)
			to := from.AddDate(0, 0, 1)
			if to.After(w.today) {
				to = w.today
			}
			if err := db.Tx(ctx, func(tx pgx.Tx) error { return behaviour.Add(ctx, tx, t, w.events(from, to)) }); err != nil {
				return err
			}
			if w.day >= -8 {
				if err := behaviour.Learn(ctx, db, t, from); err != nil {
					return err
				}
				if _, err := behaviour.Detect(ctx, db, t, to.Add(-time.Second)); err != nil {
					return err
				}
			}
		}
		if w.day == 0 {
			if err := w.watch(ctx, db, t); err != nil {
				return fmt.Errorf("monitor: %w", err)
			}
		}
		sum, err := engine.Run(ctx, db, t, "schedule", w.now)
		if err != nil {
			return err
		}
		told(w.day, sum)
	}
	return nil
}
