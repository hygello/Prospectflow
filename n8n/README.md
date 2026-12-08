# Pliko Flow n8n runtime

This image is the isolated n8n automation runtime. It is deliberately separate from the Pliko Flow static site and the existing Google search relay.

## Required Render environment variables

Set these in the n8n Render service's Environment page. Never commit values.

- `N8N_PORT=10000`
- `N8N_LISTEN_ADDRESS=0.0.0.0`
- `N8N_HOST=<your-n8n-service>.onrender.com`
- `N8N_PROTOCOL=https`
- `N8N_EDITOR_BASE_URL=https://<your-n8n-service>.onrender.com/`
- `WEBHOOK_URL=https://<your-n8n-service>.onrender.com/`
- `N8N_ENCRYPTION_KEY=<a unique long random secret>`
- `N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS=true`
- `N8N_DIAGNOSTICS_ENABLED=false`
- `N8N_PERSONALIZATION_ENABLED=false`
- `N8N_TEMPLATES_ENABLED=false`
- `DB_TYPE=postgresdb`
- `DB_POSTGRESDB_HOST=<Supabase session-pooler host or supported direct host>`
- `DB_POSTGRESDB_PORT=<port supplied by Supabase>`
- `DB_POSTGRESDB_DATABASE=postgres`
- `DB_POSTGRESDB_USER=<Supabase database user supplied with the connection details>`
- `DB_POSTGRESDB_PASSWORD=<database password, entered only in Render>`
- `DB_POSTGRESDB_SCHEMA=n8n`
- `DB_POSTGRESDB_SSL_ENABLED=true`

Use a dedicated schema named `n8n` so n8n tables do not mix with Pliko Flow's application tables. The database connection must use the exact host, port and username from Supabase's Connect panel. Do not guess the pooler hostname.

## Persistence and cost

n8n must use PostgreSQL and a fixed encryption key before real workflows or credentials are saved. The Render Free web-service filesystem is ephemeral and the service sleeps when idle; it is suitable only for a limited test, not reliable always-on webhook automation. A paid Render instance with a persistent disk is the more durable single-host setup. Alternatively, keep PostgreSQL as the durable store and set the same encryption key on every deploy; still back up workflow exports and credentials.

## Intended internal workflow

1. Receive a lead-enrichment job from the authenticated Pliko Flow backend.
2. Validate and normalize the requested public business website URLs.
3. Call the authenticated Scrapy crawler service.
4. Normalize extracted business names, public contact emails, phone numbers and public social-profile links.
5. Return results to the Pliko Flow backend for its existing qualification, deduplication, scoring and Supabase persistence.

n8n is an internal orchestration layer. It must not expose an unauthenticated public workflow webhook or store user mailbox credentials in workflow execution data.


## Import and activate the Pliko Flow workflow

The importable workflow is `n8n/workflows/pliko-scrapy-enrichment.json`.

1. Once the n8n editor is live, open **Workflows → Import from File** and import that JSON.
2. Create an **HTTP Header Auth** credential named `Pliko Internal Token`. Set its header name to `x-pliko-internal-token` and its value to the same long random secret configured as `PLIKO_N8N_WEBHOOK_TOKEN` in the Supabase Edge Function secrets.
3. Attach that credential to the **Authenticated Pliko Request** Webhook node if the import did not bind it automatically.
4. Save and activate the workflow. Its production webhook path is `/webhook/pliko-crawl`.
5. Set these secrets for the Supabase Edge Functions runtime (never in the browser or Git):
   - `PLIKO_N8N_WEBHOOK_URL=https://pliko-flow-n8n.onrender.com/webhook/pliko-crawl`
   - `PLIKO_N8N_WEBHOOK_TOKEN=<same random token as the n8n HTTP Header Auth credential>`

The Lead Finder Edge Function uses n8n only when both secrets are present. It forwards the user's existing Supabase bearer session through the workflow to Scrapy, so the crawler still validates the actual signed-in user. If n8n is not configured, sleeping, or returns an error, Lead Finder automatically falls back to the direct Scrapy endpoint. Existing search qualification, deduplication, scoring and persistence stay in the Edge Function.

The workflow is configured not to save successful, failed or manual execution payloads. This matters because each request carries an authenticated user session. Do not enable execution payload storage for this workflow. Keep the internal header credential private and rotate it in both places together if it is exposed.

## Current activation dependency

The workflow cannot be imported or activated until the n8n service finishes its first successful start. The Render service image builds, but PostgreSQL startup is currently rejected by Supabase authentication (`password authentication failed`). The `DB_POSTGRESDB_PASSWORD` key exists in Render, so its configured value or the matching database user/password pair must be corrected before n8n can start. Do not put that password in this repository, a workflow, or a chat message.
