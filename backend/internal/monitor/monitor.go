// Package monitor adds up what the NHI monitor stored, so that the pages about
// ninety days do not read every event. It reads the tables of the monitor and
// writes only to tables of this service.
package monitor

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/store"
)

// keptDays is how far back a day is counted again. The monitor deletes the
// events of people after 35 days: a day it has begun to delete must keep the
// numbers it had.
const keptDays = 30

// habitsEvery is how often the hours of the week are worked out again.
const habitsEvery = 6 * time.Hour

// Count brings the daily numbers up to date with the events that came in since
// the last time, and reports whether there were any.
func Count(ctx context.Context, db *store.DB, t *store.Tenant) (bool, error) {
	if !t.Schema.Monitored() {
		return false, nil
	}
	rows, err := db.Pool.Query(ctx, t.Schema.SQL(`SELECT c.id, c.platform, s.stored_to, s.habits_at FROM {platform_connection} c LEFT JOIN {monitor_seen} s ON s.connection_id = c.id
		WHERE c.tenant_id = $1 AND c.id IN (SELECT connection_id FROM {monitor_state})`), t.ID)
	if err != nil {
		return false, err
	}
	type conn struct {
		ID, Platform string
		To, Habits   *time.Time
	}
	conns, err := pgx.CollectRows(rows, pgx.RowToStructByPos[conn])
	if err != nil {
		return false, err
	}
	any := false
	for _, c := range conns {
		news := false
		err := db.Tx(ctx, func(tx pgx.Tx) error {
			// two workers must not count the same day at the same time
			var mine bool
			if err := tx.QueryRow(ctx, "SELECT pg_try_advisory_xact_lock(hashtext($1))", "nhi-monitor-"+t.Schema.String()+c.ID).Scan(&mine); err != nil || !mine {
				return err
			}
			if _, err := tx.Exec(ctx, "SET LOCAL statement_timeout = '10min'"); err != nil {
				return err
			}
			// The first time every day, afterwards the days of the new events. Five
			// minutes are read again, for what was stored but not visible yet.
			var to *time.Time
			var days []time.Time
			if err := tx.QueryRow(ctx, t.Schema.SQL(`SELECT max(ingested_at), coalesce(array_agg(DISTINCT (time AT TIME ZONE 'UTC')::date) FILTER (WHERE $2::timestamptz IS NULL OR time > now() - make_interval(days => $3)), '{}')
				FROM {events} WHERE connection_id = $1 AND ingested_at > coalesce($2::timestamptz - interval '5 minutes', '-infinity')`), c.ID, c.To, keptDays).Scan(&to, &days); err != nil {
				return err
			}
			if to != nil && len(days) > 0 && (c.To == nil || to.After(*c.To)) {
				if _, err := tx.Exec(ctx, t.Schema.SQL("DELETE FROM {activity_daily} WHERE tenant_id = $1 AND connection_id = $2 AND day = ANY($3::date[])"), t.ID, c.ID, days); err != nil {
					return err
				}
				if _, err := tx.Exec(ctx, t.Schema.SQL(`INSERT INTO {activity_daily} (tenant_id, kind, day, connection_id, name, platform, label, total, denied, errors, writes)
					SELECT $1::text, v.kind, (e.at AT TIME ZONE 'UTC')::date, $2::text, left(v.name, 512), $4::text, left(coalesce(max(v.label), ''), 512), count(*), count(*) FILTER (WHERE e.result = 'denied'), count(*) FILTER (WHERE e.result = 'error'), count(*) FILTER (WHERE e.is_write)
					FROM {all_activity} e CROSS JOIN LATERAL (VALUES ('all', '', ''), ('service', e.service, ''), ('action', e.action, e.service), ('country', e.country, ''), ('identity', e.principal_id, e.actor), ('address', host(e.source_ip), '')) v(kind, name, label)
					WHERE e.tenant_id = $1::text AND e.connection_id = $2::text AND e.at >= $5::date::timestamp AT TIME ZONE 'UTC' AND (e.at AT TIME ZONE 'UTC')::date = ANY($3::date[]) AND (v.name <> '' OR v.kind = 'all') GROUP BY 2, 3, 5`),
					t.ID, c.ID, days, c.Platform, first(days)); err != nil {
					return err
				}
				news = true
			}
			habits := c.Habits
			if (news && c.Habits == nil) || (c.Habits != nil && time.Since(*c.Habits) > habitsEvery) {
				now := time.Now()
				habits = &now
				if _, err := tx.Exec(ctx, t.Schema.SQL(`INSERT INTO {monitor_habit} (principal_id, tenant_id, hours, networks)
					SELECT h.principal_id, $1, h.hours, coalesce(n.networks, '{}') FROM (
							SELECT x.principal_id, jsonb_agg(coalesce(y.n, 0) ORDER BY g.h) AS hours FROM (SELECT DISTINCT principal_id FROM {events} WHERE connection_id = $2 AND principal_id IS NOT NULL AND time > now() - interval '30 days') x
							CROSS JOIN generate_series(0, 167) g(h) LEFT JOIN (SELECT principal_id, ((extract(isodow FROM time AT TIME ZONE 'UTC') - 1) * 24 + extract(hour FROM time AT TIME ZONE 'UTC'))::int AS h, count(*) AS n
								FROM {events} WHERE connection_id = $2 AND time > now() - interval '30 days' GROUP BY 1, 2) y ON y.principal_id = x.principal_id AND y.h = g.h GROUP BY 1) h
						LEFT JOIN (SELECT principal_id, jsonb_object_agg(asn, org) AS networks FROM (SELECT principal_id, asn::text AS asn, max(asn_org::text) AS org FROM {events}
							WHERE connection_id = $2 AND coalesce(asn::text, '') <> '' AND coalesce(asn_org::text, '') <> '' GROUP BY 1, 2) o GROUP BY 1) n USING (principal_id)
					ON CONFLICT (principal_id) DO UPDATE SET hours = excluded.hours, networks = {monitor_habit}.networks || excluded.networks`), t.ID, c.ID); err != nil {
					return err
				}
			}
			if !news && habits == c.Habits {
				return nil
			}
			_, err := tx.Exec(ctx, t.Schema.SQL(`INSERT INTO {monitor_seen} (connection_id, tenant_id, stored_to, habits_at) VALUES ($1,$2,$3,$4)
				ON CONFLICT (connection_id) DO UPDATE SET stored_to = coalesce(excluded.stored_to, {monitor_seen}.stored_to), habits_at = excluded.habits_at, updated_at = now()`), c.ID, t.ID, to, habits)
			return err
		})
		if err != nil {
			return any, err
		}
		any = any || news
	}
	return any, nil
}

func first(days []time.Time) time.Time {
	out := days[0]
	for _, d := range days {
		if d.Before(out) {
			out = d
		}
	}
	return out
}

// needed are the columns of the monitor's tables that this service reads.
var needed = map[string]string{
	"events":          "event_id connection_id time ingested_at log_type category principal_id actor_name action native_action outcome failure_code failure_reason ip country region city asn asn_org network_class client_app_name user_agent browser device_os device_trust auth_method auth_strength credential_type interactive target_type target_name target_principal_id flag",
	"rules":           "rule_id title description kind",
	"alerts":          "alert_id connection_id rule_id principal_id severity mode status title detail first_seen last_seen event_count evidence assigned_to resolved_by resolved_at resolution_note updated_at",
	"alert_events":    "alert_id event_id",
	"baselines":       "principal_id connection_id identity_class state state_since events_learned active_days history_from history_to last_scored_at",
	"baseline_values": "principal_id signal value status count first_seen last_seen days",
	"monitor_state":   "connection_id updated_at",
}

// MissingColumns names the columns this service reads and the monitor does not
// have, as table.column.
func MissingColumns(ctx context.Context, db *store.DB, s store.Schema) ([]string, error) {
	want := []string{}
	for t, cols := range needed {
		for _, c := range strings.Fields(cols) {
			want = append(want, t+"."+c)
		}
	}
	rows, err := db.Pool.Query(ctx, `SELECT w FROM unnest($1::text[]) w WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = $2 AND table_name || '.' || column_name = w) ORDER BY 1`, want, s.String())
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}
