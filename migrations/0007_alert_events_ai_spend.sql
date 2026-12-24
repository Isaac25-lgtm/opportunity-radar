-- When an opportunity last became news: first seen, approved, reopened, or its rules changed. Alerts follow
-- this instead of first_seen_at, so late approvals and extended calls still reach people. Null means
-- first_seen_at (rows written by an older Worker version keep working).
ALTER TABLE opportunities ADD COLUMN alert_at TEXT;
CREATE INDEX idx_opps_alert ON opportunities(COALESCE(alert_at, first_seen_at), id);

-- Estimated spend on AI providers per month and feature, in millionths of a US dollar.
CREATE TABLE ai_spend (
  month TEXT NOT NULL,
  feature TEXT NOT NULL,
  micro_usd INTEGER NOT NULL DEFAULT 0,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (month, feature)
);

INSERT OR IGNORE INTO system_config (key, value, updated_by, updated_at) VALUES
('ai.monthly_budget_usd', '5', NULL, '2026-12-24T00:00:00.000Z');
