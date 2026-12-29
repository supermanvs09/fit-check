-- The posture scanner of the company (its ISPM engine) and this service both
-- keep their results in tables called ispm_…. Where the scanner's are found,
-- the ones of this service are made under the name console_ispm_… and the
-- scanner's stay as they are (internal/store/posture.go).
--
-- Which guardrails come from the scanner. Those are switched on and off there.
ALTER TABLE {{schema}}.ispm_rule_weights ADD COLUMN IF NOT EXISTS source varchar(16) NOT NULL DEFAULT 'own';

-- Which scan of the scanner was taken over last.
CREATE TABLE IF NOT EXISTS {{schema}}.scanner_seen (
    tenant_id varchar(64) PRIMARY KEY,
    mark      text NOT NULL,           -- what the newest rows of the scanner looked like
    taken_at  timestamptz NOT NULL DEFAULT now()
);
