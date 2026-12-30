package setup

import (
	"context"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/engine"
	"github.com/deepalgorithms/nhi/internal/monitor"
	"github.com/deepalgorithms/nhi/internal/store"
)

// source is one thing a page needs. sql answers how many rows there are, when
// the newest was written, and optionally a remark.
type source struct {
	page, what, filledBy, sql string
	old                       time.Duration // older than this is a problem
	monitor                   bool
}

var sources = []source{
	{"Integrations", "connected platforms", "the console or discovery", "SELECT count(*), NULL::timestamptz, string_agg(DISTINCT platform, ', ') FROM {platform_connection} WHERE tenant_id = $1 AND deleted_at IS NULL", 0, false},
	{"Integrations", "finished syncs", "discovery", "SELECT count(*), max(finished_at), NULL FROM {sync_run} WHERE tenant_id = $1 AND finished_at IS NOT NULL", 48 * time.Hour, false},
	{"Inventory", "apps and machines", "discovery", "SELECT count(*), max(last_seen), string_agg(DISTINCT platform, ', ') FROM {principal} WHERE tenant_id = $1 AND deleted_at IS NULL AND identity_class <> 'human'", 48 * time.Hour, false},
	{"Inventory", "people", "discovery", "SELECT count(*), max(last_seen), string_agg(DISTINCT platform, ', ') FROM {principal} WHERE tenant_id = $1 AND deleted_at IS NULL AND identity_class = 'human'", 48 * time.Hour, false},
	{"Inventory", "apps and machines with an owner", "discovery or the console", "SELECT count(*), NULL::timestamptz, NULL FROM {principal} WHERE tenant_id = $1 AND deleted_at IS NULL AND identity_class <> 'human' AND owner_team IS NOT NULL", 0, false},
	{"Inventory", "credentials", "discovery", "SELECT count(*), max(created_at_source), string_agg(DISTINCT platform, ', ') FROM {credential} WHERE tenant_id = $1 AND deleted_at IS NULL", 0, false},
	{"Inventory", "roles", "discovery", "SELECT count(*), NULL::timestamptz, string_agg(DISTINCT platform, ', ') FROM {access_role} WHERE tenant_id = $1 AND deleted_at IS NULL", 0, false},
	{"Inventory", "who holds which role", "discovery", "SELECT count(*), NULL::timestamptz, NULL FROM {role_assignment} WHERE tenant_id = $1 AND deleted_at IS NULL", 0, false},
	{"Inventory", "resources", "discovery", "SELECT count(*), NULL::timestamptz, string_agg(DISTINCT platform, ', ') FROM {resource} WHERE tenant_id = $1 AND deleted_at IS NULL", 0, false},
	{"Inventory", "what changed", "discovery", "SELECT count(*), max(detected_at), NULL FROM {object_change} WHERE tenant_id = $1", 0, false},
	{"Access graph", "permissions", "discovery", "SELECT count(*), NULL::timestamptz, NULL FROM {entitlement} WHERE tenant_id = $1 AND deleted_at IS NULL", 0, false},
	{"Access graph", "links between them", "the posture engine", "SELECT count(*), NULL::timestamptz, NULL FROM {ispm_subject_links} WHERE tenant_id = $1", 0, false},
	{"Genome", "sign-ins and changes", "the NHI monitor", "SELECT count(*), max(e.time), string_agg(DISTINCT c.platform, ', ') FROM {events} e JOIN {platform_connection} c ON c.id = e.connection_id WHERE c.tenant_id = $1", time.Hour, true},
	{"Genome", "what is normal, per identity", "the NHI monitor", "SELECT count(*), max(b.last_scored_at)::timestamptz, string_agg(DISTINCT b.state, ', ') FROM {baselines} b JOIN {platform_connection} c ON c.id = b.connection_id WHERE c.tenant_id = $1", 24 * time.Hour, true},
	{"Genome", "last check of the monitor", "the NHI monitor", "SELECT count(*), least(max(m.updated_at), now()), NULL FROM {monitor_state} m JOIN {platform_connection} c ON c.id = m.connection_id WHERE c.tenant_id = $1", 10 * time.Minute, true},
	{"Genome", "activity of the other platforms", "the activity collector", "SELECT count(*), max(day)::timestamptz, string_agg(DISTINCT platform, ', ') FROM {activity_daily} WHERE tenant_id = $1 AND kind = 'all'", 48 * time.Hour, false},
	{"Alerts", "alerts of the monitor", "the NHI monitor", "SELECT count(*), max(a.last_seen), string_agg(DISTINCT a.mode, ', ') FROM {alerts} a JOIN {platform_connection} c ON c.id = a.connection_id WHERE c.tenant_id = $1", 0, true},
	{"Posture", "scored identities", "the posture engine", "SELECT count(*), max(computed_at), NULL FROM {ispm_subject_posture} WHERE tenant_id = $1", 48 * time.Hour, false},
	{"Posture", "days of history", "the posture engine", "SELECT count(DISTINCT snapshot_date), max(snapshot_date)::timestamptz, NULL FROM {ispm_subject_posture_daily} WHERE tenant_id = $1", 48 * time.Hour, false},
	{"Remediation", "open findings", "the posture engine", "SELECT count(*), max(last_seen), NULL FROM {ispm_nhi_findings} WHERE tenant_id = $1 AND status = 'open'", 0, false},
	{"Remediation", "platforms with one-click fix", "the console", "SELECT count(*), NULL::timestamptz, string_agg(DISTINCT platform, ', ') FROM {ispm_connection_settings} WHERE tenant_id = $1 AND one_click_enabled", 0, false},
	{"Credential exposure", "repositories that are searched", "the secret scanner", "SELECT count(*), max(last_scanned_at), string_agg(DISTINCT code_host, ', ') FROM {all_repository} r WHERE tenant_id = $1", 48 * time.Hour, false},
	{"Credential exposure", "secrets found in code", "the secret scanner", "SELECT count(*), max(detected_at), string_agg(DISTINCT code_host, ', ') FROM {all_leak} f WHERE tenant_id = $1", 0, false},
}

// Check writes for every page where its data comes from, how much there is and
// what is missing. It only reads.
func Check(ctx context.Context, db *store.DB, t *store.Tenant, out io.Writer) error {
	fmt.Fprintf(out, "%s, schema %s, company %s\n\n", t.Name, t.Schema, t.ID)
	missing := []string{}
	page := ""
	for _, s := range sources {
		if s.page != page {
			page = s.page
			fmt.Fprintln(out, page)
		}
		if s.monitor && !t.Schema.Monitored() {
			fmt.Fprintf(out, "  %-8s %-36s the tables of the NHI monitor are not in this schema\n", "MISSING", s.what)
			missing = append(missing, s.page+": "+s.what+" (from "+s.filledBy+")")
			continue
		}
		var n int64
		var at *time.Time
		var more *string
		if err := db.Pool.QueryRow(ctx, t.Schema.SQL(s.sql), t.ID).Scan(&n, &at, &more); err != nil {
			fmt.Fprintf(out, "  %-8s %-36s %v\n", "ERROR", s.what, err)
			missing = append(missing, s.page+": "+s.what+" could not be read")
			continue
		}
		state, note := "ok", ""
		if more != nil && *more != "" {
			note = "  " + *more
		}
		if at != nil && n > 0 {
			note = "  newest " + at.UTC().Format("2 Jan 2006 15:04") + " UTC" + note
		}
		switch {
		case n == 0:
			state, note = "EMPTY", "  comes from "+s.filledBy
			missing = append(missing, s.page+": "+s.what+" (from "+s.filledBy+")")
		case s.old > 0 && (at == nil || time.Since(*at) > s.old):
			state = "OLD"
			missing = append(missing, s.page+": "+s.what+" is out of date (from "+s.filledBy+")")
		}
		fmt.Fprintf(out, "  %-8s %-36s %d%s\n", state, s.what, n, note)
	}

	// what is there but cannot be shown
	lost := []string{}
	if err := incidents(ctx, db, t, out, &missing, &lost); err != nil {
		return err
	}
	if err := investigations(ctx, db, t, out, &missing); err != nil {
		return err
	}
	if t.Schema.Secrets() {
		var n int
		if err := db.Pool.QueryRow(ctx, t.Schema.SQL("SELECT count(*) FROM {secscan_findings} WHERE client_id NOT IN (SELECT x.client_id FROM "+store.Accounts+" x WHERE x.tenant_id = $1)"), t.ID).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			lost = append(lost, fmt.Sprintf("found by the secret scanner for accounts that are not connected here, and not shown: %d", n))
		}
	}
	for _, q := range []struct{ sql, say string }{
		{"SELECT count(*) FROM {platform_connection} WHERE tenant_id <> $1", "%d connections belong to another company id and are not shown"},
		{"SELECT count(*) FROM {principal} WHERE tenant_id <> $1", "%d identities belong to another company id and are not shown"},
	} {
		var n int
		if err := db.Pool.QueryRow(ctx, t.Schema.SQL(q.sql), t.ID).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			lost = append(lost, fmt.Sprintf(q.say, n))
		}
	}
	if t.Schema.Scanned() {
		var known, unknown int
		if err := db.Pool.QueryRow(ctx, t.Schema.SQL(`SELECT count(*) FILTER (WHERE c.ours IS NOT NULL), count(*) FILTER (WHERE c.ours IS NULL) FROM {scanner_ispm_subject_posture} p LEFT JOIN (`+engine.TheirConnections+`) c ON c.theirs = p.connection_id WHERE p.tenant_id = $1`), t.ID).Scan(&known, &unknown); err != nil {
			return err
		}
		fmt.Fprintf(out, "\nYour own posture scanner scored %d identities. They are shown as it scored them; everything else is scored here.\n", known)
		if unknown > 0 {
			lost = append(lost, fmt.Sprintf("scored by your posture scanner on connections that discovery does not list, and not shown: %d", unknown))
		}
	}
	rows, err := db.Pool.Query(ctx, t.Schema.SQL("SELECT platform, count(*) FROM {platform_connection} WHERE tenant_id = $1 GROUP BY 1 ORDER BY 1"), t.ID)
	if err != nil {
		return err
	}
	var p string
	var n int
	if _, err := pgx.ForEachRow(rows, []any{&p, &n}, func() error {
		if catalog.ByKey(p) == nil {
			lost = append(lost, fmt.Sprintf("%d connections have the platform %q, which this service does not know", n, p))
		}
		return nil
	}); err != nil {
		return err
	}
	if t.Schema.Monitored() {
		gone, err := monitor.MissingColumns(ctx, db, t.Schema)
		if err != nil {
			return err
		}
		if len(gone) > 0 {
			lost = append(lost, "the monitor's tables no longer have "+strings.Join(gone, ", "))
		}
	}
	missing = append(missing, lost...)
	fmt.Fprintln(out)
	if len(missing) == 0 {
		fmt.Fprintln(out, "Every page has its data.")
		return nil
	}
	missing = slices.Compact(missing)
	fmt.Fprintf(out, "To do (%d):\n", len(missing))
	for _, m := range missing {
		fmt.Fprintln(out, "  - "+m)
	}
	return nil
}

// incidents says where the threat detection of the company writes, and which
// of its columns nobody could make sense of.
func incidents(ctx context.Context, db *store.DB, t *store.Tenant, out io.Writer, missing, lost *[]string) error {
	fmt.Fprintln(out, "Incident management")
	if err := db.LookForIncidents(ctx, t); err != nil {
		return err
	}
	id := t.Settings.IncidentTenant
	if id == "" {
		id = t.ID
	}
	for _, x := range [][3]string{{"incident", "incidents", ""}, {"incident_alert", "what fired in them", ""}, {"incident_action", "mitigations", "no tenant"}, {"triggered", "rules that fired", ""}} {
		if !t.Schema.Incidents(x[0]) {
			if x[0] == "triggered" && t.Schema.Incidents("incident_alert") {
				fmt.Fprintf(out, "  %-8s %-36s worked out from what fired. Closing, accepting and assigning need the table itdr_findings\n", "ok", x[1])
				continue
			}
			fmt.Fprintf(out, "  %-8s %-36s its table was not found\n", "MISSING", x[1])
			*missing = append(*missing, "Incident management: "+x[1]+" (from the threat detection)")
			continue
		}
		var mine, other int
		sql := "SELECT count(*) FILTER (WHERE tenant_id IN ($1, '')), count(*) FILTER (WHERE tenant_id NOT IN ($1, '')) FROM {" + x[0] + "} x"
		if x[2] != "" {
			sql = "SELECT count(*) FILTER (WHERE $1 <> ''), 0 FROM {" + x[0] + "} x"
		}
		if err := db.Pool.QueryRow(ctx, t.Schema.SQL(sql), store.Direct([]any{id})...).Scan(&mine, &other); err != nil {
			fmt.Fprintf(out, "  %-8s %-36s %v\n", "ERROR", x[1], err)
			*missing = append(*missing, "Incident management: "+x[1]+" could not be read")
			continue
		}
		state := "ok"
		if mine == 0 {
			state = "EMPTY"
		}
		fmt.Fprintf(out, "  %-8s %-36s %d\n", state, x[1], mine)
		if other > 0 {
			*lost = append(*lost, fmt.Sprintf("%s of another company id, and not shown: %d. If they are yours, set itdr_tenant_id", x[1], other))
		}
	}
	if gone := t.Schema.UnknownIncidentColumns(); len(gone) > 0 {
		*lost = append(*lost, "incident tables: "+strings.Join(gone, "; "))
	}
	return nil
}

// investigations looks at the tables of the assessment service. All nine are
// made together, with the first case.
func investigations(ctx context.Context, db *store.DB, t *store.Tenant, out io.Writer, missing *[]string) error {
	fmt.Fprintln(out, "Threat investigation")
	var gone, closed *string
	if err := db.Pool.QueryRow(ctx, `SELECT string_agg(x, ', ') FILTER (WHERE to_regclass($1 || '.' || x) IS NULL), string_agg(x, ', ') FILTER (WHERE to_regclass($1 || '.' || x) IS NOT NULL AND NOT has_table_privilege(to_regclass($1 || '.' || x), 'SELECT'))
		FROM unnest(ARRAY['awsca_cases','awsca_events','awsca_files','awsca_digests','awsca_findings','awsca_stories','awsca_identities','awsca_review','awsca_allowlist']) x`, t.Schema.String()).Scan(&gone, &closed); err != nil {
		return err
	}
	switch {
	case gone != nil:
		fmt.Fprintf(out, "  %-8s %-36s not found: %s\n", "MISSING", "cases", *gone)
		*missing = append(*missing, "Threat investigation: the tables "+*gone+" (from the assessment service, with the first case)")
	case closed != nil:
		fmt.Fprintf(out, "  %-8s %-36s this login may not read %s\n", "ERROR", "cases", *closed)
		*missing = append(*missing, "Threat investigation: GRANT SELECT on "+*closed)
	default:
		return db.Tx(ctx, func(tx pgx.Tx) error {
			var n, analysed int
			if _, err := tx.Exec(ctx, "SELECT set_config('awsca.case_id', '*', true)"); err != nil {
				return err
			}
			if err := tx.QueryRow(ctx, t.Schema.SQL("SELECT count(*), count(*) FILTER (WHERE settings ? 'analysis') FROM {awsca_cases}")).Scan(&n, &analysed); err != nil {
				return err
			}
			state := "ok"
			if n == 0 {
				state = "EMPTY"
			}
			fmt.Fprintf(out, "  %-8s %-36s %d, %d analysed\n", state, "cases", n, analysed)
			return nil
		})
	}
	return nil
}
