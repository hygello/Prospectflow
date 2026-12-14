# PlikoFlow production load test

This test is isolated from the application UI and runs manually through GitHub Actions.

## What it exercises

- Production app homepage, loaded once per virtual-user session.
- Supabase Auth public settings endpoint as a single preflight request.
- Read-only requests to the `prospects` and `subscriptions` REST endpoints using only the public anon key. HTTP 200 or expected RLS/auth denials (401/403) are treated as healthy responses; gateway errors and timeouts fail the test.
- A 1,000-VU ramp and 60-second hold. Each virtual user loads the homepage once, then performs one pair of protected REST reads every 10 seconds. This is deliberately paced to represent a user refreshing data, rather than generating thousands of database requests per second from an artificial tight loop.

## Important authentication limitation

This remains an anonymous/public-edge concurrency test, not a successful authenticated customer-data test. It measures the Supabase API gateway and its protected-route response under concurrent traffic, but 401/403 responses do not prove that a signed-in user's RLS query succeeds or performs well.

A separate authenticated test requires a dedicated low-privilege test account and a short-lived test JWT provided securely to GitHub Actions. Never use a service-role key, and never paste a JWT into chat. Do not use a real customer's token.

## Safety and scope

- Read-only: no lead searches, email sends, payments, subscription changes, inserts, updates, or deletes.
- The workflow stops before load generation if the public API preflight fails.
- This targets production. Run during a quiet period and stop the workflow if production health degrades.
- GitHub-hosted runners have finite CPU/network capacity; for definitive capacity planning, compare runner telemetry with Supabase logs.

## Run

Open **Actions → PlikoFlow production load test → Run workflow**. Select `main` after merging the fix and enter `RUN` in the confirmation field.
