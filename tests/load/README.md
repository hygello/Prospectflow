# PlikoFlow production load test

This test is isolated from the application UI and production deployment. It lives under `tests/load` and runs manually through GitHub Actions.

## What it exercises

- Production app homepage (static delivery).
- Supabase Auth public settings endpoint (single preflight request).
- Read-only requests to the `prospects` and `subscriptions` REST endpoints using only the public anon key. A 200 response or an expected RLS/auth denial (401/403) is treated as a healthy API response.
- The same anonymous request pattern is repeated by virtual users. No customer session, JWT, paid test account, or service-role credential is needed.

This is an anonymous/public-edge load test, **not an authenticated per-customer database test**. It checks that the protected REST routes and their access controls respond under concurrency, but it does not measure successful reads of a signed-in user's records.

The test does not call lead search, send email, send payments, change subscriptions, create records, or delete data.

## Required GitHub Actions secrets

In the repository, open **Settings → Secrets and variables → Actions**. Keep these two repository secrets:

- `SUPABASE_URL`: the project's Supabase URL.
- `SUPABASE_ANON_KEY`: the project's legacy anon key or publishable key (never the service-role key).

`PLIKOFLOW_TEST_JWT` is no longer required or read by this workflow. You can leave the old secret in place; it is ignored. Do not share tokens or keys in chat.

## Run

Open **Actions → PlikoFlow production load test → Run workflow**. Enter `RUN` in the confirmation field. The test ramps through 100, 250, 500, 750 and 1,000 virtual users, holds 1,000 for 60 seconds, then ramps down.

The workflow stops before load generation if the Supabase URL/key preflight fails. k6 thresholds fail the run if the overall HTTP failure rate or check failure rate reaches 5%, or if the measured p95 for any tested target reaches 3 seconds.

## Important limitations

- This is an anonymous concurrency test. It does not create 1,000 customer accounts and does not prove per-account isolation or authenticated record-read performance.
- The homepage is served by the static host; the REST requests exercise Supabase's public API gateway and protected table routes.
- A GitHub-hosted runner has finite CPU/network capacity. If the generator itself saturates, results may understate PlikoFlow capacity. For a definitive 1,000-user result, compare generator CPU/network telemetry and repeat from a dedicated load generator.
- This targets production. Run during a quiet period and stop the workflow if production health degrades.
