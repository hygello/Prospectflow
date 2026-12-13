# PlikoFlow production load test

This test is deliberately isolated from the application UI and production deployment. It lives under `tests/load` and is run manually through GitHub Actions.

## What it exercises

- Production app homepage (static delivery).
- Authenticated, read-only Supabase REST reads for the signed-in user's `prospects` and `subscriptions`.
- One dedicated, active-subscription test account is reused across virtual users. This simulates concurrency against the same account and its RLS policies; it does **not** create 1,000 separate accounts or prove per-account isolation at 1,000 distinct users.

The test does not call lead search, send email, send payments, change subscriptions, create records, or delete data.

## Required GitHub Actions secrets

In the repository, open **Settings → Secrets and variables → Actions → New repository secret** and add:

- `SUPABASE_URL`: the project's Supabase URL.
- `SUPABASE_ANON_KEY`: the Supabase publishable/anon key (never the service-role key).
- `PLIKOFLOW_TEST_JWT`: a short-lived access token for a dedicated test user with an active highest-tier subscription.

Never put a JWT, service-role key, database password, or other secret in source code, workflow inputs, or chat. The JWT is used only by the workflow and is not printed.

## Run

Open **Actions → PlikoFlow production load test → Run workflow**. Enter `RUN` in the confirmation field. The test ramps through 100, 250, 500, 750 and 1,000 virtual users, holds 1,000 for 60 seconds, then ramps down.

The workflow stops before load generation if authentication or active-subscription preflight fails. k6 thresholds fail the run if the overall HTTP failure rate or check failure rate reaches 5%, or if the measured p95 for any tested target reaches 3 seconds.

## Important limitations

- This is a single-identity concurrency test. It does not create 1,000 paid or free customer accounts.
- The homepage is served by the static host; the Supabase reads exercise the authenticated database API. It does not load-test lead-search providers, AI generation, mailbox sync, or outbound email.
- A GitHub-hosted runner has finite CPU/network capacity. If the generator itself saturates, the results may understate the capacity of PlikoFlow. For a definitive 1,000-user result, compare generator CPU/network telemetry and repeat from a dedicated load generator.
- This targets production. Run during a quiet period and stop the workflow if production health degrades.
