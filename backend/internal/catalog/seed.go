package catalog

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/store"
)

// Seed writes the catalogue into a tenant's schema. What the tenant changed
// itself (a check switched off) stays as it is.
func Seed(ctx context.Context, db *store.DB, s store.Schema) error {
	b := &pgx.Batch{}
	q := func(sql string, args ...any) { b.Queue(s.SQL(sql), args...) }
	for i, p := range Pillars {
		q(`INSERT INTO {ispm_pillars} (pillar_code, pillar_name, description, display_order) VALUES ($1,$2,$3,$4)
			ON CONFLICT (pillar_code) DO UPDATE SET pillar_name = excluded.pillar_name, description = excluded.description, display_order = excluded.display_order`, p.Code, p.Name, p.About, i+1)
	}
	for _, c := range Categories {
		q(`INSERT INTO {ispm_categories} (category_code, category_name, description, pillar_code) VALUES ($1,$2,$3,$4)
			ON CONFLICT (category_code) DO UPDATE SET category_name = excluded.category_name, description = excluded.description, pillar_code = excluded.pillar_code, updated_at = now()`, c.Code, c.Name, c.About, c.Pillar)
	}
	for _, t := range SubjectTypes {
		column := map[string]string{"principal": "principal_type", "credential": "credential_type", "access_role": "role_type", "resource": "resource_type"}[t.Table]
		filter := map[string]any{}
		if len(t.Values) > 0 {
			filter[column] = t.Values
		}
		q(`INSERT INTO {ispm_subject_types} (platform, subject_type, is_nhi, display_name, source_table, source_filter, eval_order) VALUES ($1,$2,$3,$4,$5,$6,$7)
			ON CONFLICT (platform, subject_type) DO UPDATE SET is_nhi = excluded.is_nhi, display_name = excluded.display_name, source_table = excluded.source_table,
				source_filter = excluded.source_filter, eval_order = excluded.eval_order`, t.Platform, t.Type, t.NHI, t.Name, t.Table, filter, t.Order)
	}
	ids := []string{}
	for _, r := range Rules {
		ids = append(ids, r.ID)
		q(`INSERT INTO {ispm_rule_weights} (rule_id, rule_name, severity, category_code, description, penalty_points, check_title, fix_label, remediation_action_type, platforms, subject_types, compliance_tags)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (rule_id) DO UPDATE SET rule_name = excluded.rule_name, severity = excluded.severity, category_code = excluded.category_code,
				description = excluded.description, penalty_points = excluded.penalty_points, check_title = excluded.check_title, fix_label = excluded.fix_label,
				remediation_action_type = excluded.remediation_action_type, platforms = excluded.platforms, subject_types = excluded.subject_types, compliance_tags = excluded.compliance_tags`,
			r.ID, r.Name, r.Severity, r.Category, r.About, Penalty[r.Severity], r.Check, r.Fix, r.Kind, []string{r.Platform}, r.Types, r.Tags)
		q(`INSERT INTO {remediation_guides} (rule_id, platform, title, description, risk_level, steps) VALUES ($1,$2,$3,$4,$5,$6)
			ON CONFLICT (rule_id) DO UPDATE SET platform = excluded.platform, title = excluded.title, description = excluded.description, risk_level = excluded.risk_level, steps = excluded.steps, updated_at = now()`,
			r.ID, r.Platform, r.Fix, r.Risk, r.RiskLevel, r.Steps)
	}
	// a check that no longer exists must not be offered; its old findings stay readable
	q("UPDATE {ispm_rule_weights} SET enabled = false WHERE source = 'own' AND NOT rule_id = ANY($1)", ids)
	return db.Pool.SendBatch(ctx, b).Close()
}
