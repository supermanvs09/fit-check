package assessment

import (
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/web"
)

// The example company is made by this service and has no assessment service of
// its own, so the few decisions people try out there are written here. In a
// real company only the service writes to these tables.

func exampleWrite(c *web.Ctx, cid string, f func(pgx.Tx) error) error {
	return c.DB.Tx(c, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c, "SELECT set_config('awsca.case_id', $1, true)", cid); err != nil {
			return err
		}
		return f(tx)
	})
}

func exampleReview(c *web.Ctx, cid string, id int64, status, note string) error {
	err := exampleWrite(c, cid, func(tx pgx.Tx) error {
		var key string
		if err := tx.QueryRow(c, c.SQL("SELECT coalesce(rule_id, '') || '|' || coalesce(actor, '') || '|' || coalesce(grp, '') FROM {awsca_findings} WHERE case_id = $1 AND id = $2"), cid, id).Scan(&key); err != nil {
			return err
		}
		if _, err := tx.Exec(c, c.SQL("INSERT INTO {awsca_review} (case_id, fkey, status, note, updated) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (case_id, fkey) DO UPDATE SET status = excluded.status, note = excluded.note, updated = excluded.updated"),
			cid, key, status, note, time.Now().UTC().Format(iso)); err != nil {
			return err
		}
		_, err := tx.Exec(c, c.SQL("UPDATE {awsca_cases} SET settings = jsonb_set(coalesce(settings, '{}'), ARRAY['review_rev'], to_jsonb((coalesce(settings->>'review_rev', '0')::int + 1)::text)) WHERE case_id = $1"), cid)
		return err
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return web.Missing("FINDING_NOT_FOUND", "This finding was not found. It may have been replaced by a newer analysis.")
	}
	return err
}

func exampleSetting(c *web.Ctx, cid, name string, v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return exampleWrite(c, cid, func(tx pgx.Tx) error {
		_, err := tx.Exec(c, c.SQL("UPDATE {awsca_cases} SET settings = jsonb_set(coalesce(settings, '{}'), ARRAY[$2::text], to_jsonb($3::text)) WHERE case_id = $1"), cid, name, string(raw))
		return err
	})
}

func exampleAdmins(c *web.Ctx, cid string) (any, error) {
	var raw *string
	err := exampleWrite(c, cid, func(tx pgx.Tx) error {
		return tx.QueryRow(c, c.SQL("SELECT settings->>'known_admins' FROM {awsca_cases} WHERE case_id = $1"), cid).Scan(&raw)
	})
	return obj{"admins": words(list(raw))}, err
}

func exampleExpect(c *web.Ctx, cid, rule, actor, ip, note string) error {
	return exampleWrite(c, cid, func(tx pgx.Tx) error {
		_, err := tx.Exec(c, c.SQL("INSERT INTO {awsca_allowlist} (case_id, rule_id, actor, ip, note, created) VALUES ($1,$2,$3,$4,$5,$6)"), cid, rule, actor, ip, note, time.Now().UTC().Format(iso))
		return err
	})
}

func exampleUnexpect(c *web.Ctx, cid string, id int64) error {
	return exampleWrite(c, cid, func(tx pgx.Tx) error {
		_, err := tx.Exec(c, c.SQL("DELETE FROM {awsca_allowlist} WHERE case_id = $1 AND id = $2"), cid, id)
		return err
	})
}
