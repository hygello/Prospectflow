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
