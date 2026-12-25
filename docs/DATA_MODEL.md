# Data model (Cloudflare D1)

Migrations live in `migrations/` and are applied in order with
`wrangler d1 migrations apply opportunity-radar-db [--local|--remote]`. All timestamps are ISO-8601 UTC strings.
JSON columns hold text validated by the zod schemas in `shared/`.

| Table                     | Purpose                                                                                                        | Key constraints                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `users`                   | Accounts, role (`user`/`admin`), status, timezone                                                              | `email` unique (case-insensitive)                                                         |
| `sessions`                | Session id = SHA-256 of the cookie token                                                                       | FK user (cascade), index on expiry                                                        |
| `password_resets`         | Hashed one-time reset tokens, 1 h expiry                                                                       | FK user                                                                                   |
| `rate_limits`             | Fixed-window counters per action and hashed client key                                                         | PK key                                                                                    |
| `profiles`                | `career` / `academic` / `business` data JSON, completeness                                                     | one active profile per user and type (partial unique index)                               |
| `documents`               | Metadata for private files; bytes in KV under a random key                                                     | `storage_key` unique                                                                      |
| `cvs`, `cv_versions`      | CV JSON and numbered snapshots (30 kept)                                                                       | `(cv_id, version)` unique                                                                 |
| `cover_letters`           | Draft letters                                                                                                  | FK user                                                                                   |
| `sources`                 | Source registry: owner, type, connector, config, terms, automation, refresh, health                            | `slug` unique                                                                             |
| `ingestion_runs`          | One per run, with counts                                                                                       | `idempotency_key` unique                                                                  |
| `ingestion_tasks`         | One per source per run: status, attempts, lease, backoff, last error                                           | `(run_id, source_id)` unique                                                              |
| `opportunities`           | Canonical opportunity with category, requirements, meta, URLs, deadline + tz, status, verification, moderation | `canonical_key` unique; indexes on category/status, deadline, first_seen, country, source |
| `source_records`          | Each source's record of an opportunity (provenance), content hash, missing count                               | `(source_id, external_id)` unique                                                         |
| `opportunity_events`      | Created, deadline/status/URL changes, verification, merges, link checks                                        | index by opportunity                                                                      |
| `matches`                 | Stored match explanations for alerted opportunities                                                            | `(profile_id, opportunity_id)` unique                                                     |
| `user_opportunity`        | Saved / dismissed                                                                                              | PK `(user_id, opportunity_id)`                                                            |
| `applications`            | Applications and bids (kind), statuses, dates, notes, CV and document links                                    | indexes by user and follow-up                                                             |
| `notifications`           | In-app notifications                                                                                           | `(user_id, dedupe_key)` unique (alert de-duplication)                                     |
| `notification_deliveries` | Email deliveries: status, attempts, provider message id/error, send-after (quiet hours)                        | `(notification_id, channel)` unique                                                       |
| `notification_prefs`      | Per-user alert preferences                                                                                     | PK user                                                                                   |
| `plans`                   | Plans, prices, entitlements JSON                                                                               | `code` unique                                                                             |
| `subscriptions`           | Paid periods, never overlapping, linked payment                                                                | index by user/status                                                                      |
| `file_deletions`          | Files to remove from storage; swept by the schedule after an hour                                              | `storage_key` primary key                                                                 |
| `payments`                | Checkout records with provider references and normalised status                                                | `merchant_reference` and `provider_tracking_id` unique                                    |
| `payment_events`          | Every provider status observed                                                                                 | `event_key` unique (idempotency)                                                          |
| `mock_payments`           | Development payment simulator only (refused in production)                                                     |                                                                                           |
| `usage_counters`          | Monthly counters (e.g. CV exports)                                                                             | PK `(user_id, metric, period)`                                                            |
| `audit_logs`              | Admin and security-relevant actions                                                                            | indexes by time and actor                                                                 |
| `system_config`           | Runtime settings editable by admins                                                                            | PK key                                                                                    |
| `scheduler_locks`         | Lease lock preventing overlapping ingestion runs                                                               | PK name                                                                                   |
| `contact_messages`        | Contact form submissions (admin-only)                                                                          |                                                                                           |

## Retention and deletion

- Deleting a profile, CV (with its versions), document, application or cover letter removes it at once and for good, as the
  confirmations say. `deleted_at` is no longer set on these tables; the daily clean-up removes any row that still has it.
- Account deletion removes profiles, CVs, letters, documents (and their bytes), applications, saved items,
  notifications, matches and sessions, and anonymises the user row. Payment rows are kept for accounting.
- Migration 0013: one active tracker entry per person and listing, and triggers (`closed_account_*`) that ignore any new row for a
  deleted account. A new table with `user_id` needs its own trigger.
- Migration 0014 removes the plan that cost nothing. `system_config` key `trial.from` holds the moment free trials began to count; the
  schedule sets it when payments open and deletes it when they close.
- Seed data (`0002_reference_data.sql`) contains plans, the source registry and configuration only — no users and no
  opportunities. Nothing is ever shown as live unless it came from a source or an administrator.
