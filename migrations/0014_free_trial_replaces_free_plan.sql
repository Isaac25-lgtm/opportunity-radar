-- New accounts start with a free trial (worker/lib/trial.ts) instead of a plan that costs nothing.
DELETE FROM plans WHERE code = 'free' AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.plan_id = plans.id)
  AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.plan_id = plans.id);
