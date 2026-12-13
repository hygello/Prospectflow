# KeeLead integration audit and isolation plan

## Scope and non-negotiable constraints

KeeLead is an optional backend-only discovery provider. It must not replace the existing PlikoFlow Lead Finder, frontend, database, authentication, billing, mail, campaigns, or customer records.

The following paths are explicitly out of scope for this integration:
- `public/index.html`
- all other `public/*.html`, CSS, and frontend JavaScript
- existing navigation, components, styles, and page layouts
- existing Supabase schema and production secrets
- existing Lead Finder behavior and provider ordering, unless a separately reviewed additive adapter is introduced

No UI or design changes are permitted.

## Upstream repository reviewed

- Repository: https://github.com/Atum246/keelead
- License file: MIT
- Stack: Next.js 14, Prisma, SQLite, TypeScript, Playwright
- Upstream README advertises 62 data sources (the source registry currently declares 67; other API/MCP descriptions use 57). Treat source counts as claims, not verified working integrations.
- Upstream HANDOFF.md explicitly says some source implementations are placeholders and that the MCP server needs testing with real agents.
- The source base class includes random phone and domain generation helpers. Any adapter must reject generated/synthetic contact values and accept only values traceable to a real source record.
- The upstream seed script deletes all existing leads, campaigns, conversations, messages, and settings before inserting demo data. Never run the seed script against PlikoFlow data or any shared database.
- The upstream settings API currently returns hard-coded provider/source settings and accepts POST settings without visible authentication or persistence. Do not expose that API publicly as a trusted PlikoFlow integration.
- KeeLead uses its own Prisma SQLite schema. Do not point it at PlikoFlow's Supabase database or reuse PlikoFlow credentials.

## Safe integration architecture

1. Treat KeeLead as an isolated, separately deployed service only if a security review and runtime test pass.
2. Give the service its own database and environment variables. Do not inject Supabase service-role keys, JWT signing keys/secrets, encryption keys, payment secrets, email OAuth tokens, or any other PlikoFlow secret.
3. PlikoFlow may call only a narrow server-to-server discovery endpoint using a dedicated, rotatable integration token stored as a Supabase Edge Function secret. The token must grant discovery-only access and must not authorize writes to PlikoFlow.
4. Validate and normalize every returned record server-side. Preserve source name, source URL, retrieval timestamp, and confidence. Reject synthetic, malformed, duplicate, or untraceable contact data.
5. Save accepted prospects through the existing Lead Finder's normal authenticated and credit-metered path. Do not create a second user/lead database or bypass existing ownership, quotas, billing, or RLS.
6. Use timeouts, strict response-size limits, per-user rate limits, and fail-open behavior: provider errors must leave the current Lead Finder working.
7. Do not import KeeLead's dashboard, chat UI, campaign manager, CRM, mail features, or Prisma schema into PlikoFlow.

## Required verification before production enablement

- Verify upstream source behavior with live test queries and inspect source adapters for placeholders, fabricated fields, scraping restrictions, and SSRF risks.
- Confirm authentication is enforced on every exposed endpoint.
- Confirm no API keys or personal data are logged or returned in errors.
- Test service isolation and confirm it cannot reach PlikoFlow's private database or secrets.
- Test Nigeria and international searches, record provenance, deduplication, timeouts, and provider outage fallback.
- Run the PlikoFlow test/build checks and inspect the final diff to confirm no frontend/UI/design files changed.

## Current decision

This commit records the audit and safe integration boundary only. It does not deploy KeeLead, connect it to production, change Supabase secrets/schema, or alter the UI. Do not enable a production integration until the security and source-quality checks above pass.


## Existing PlikoFlow discovery infrastructure found

The Render workspace already contains these free-plan services:
- `pliko-scrapy-crawler` on branch `integration/scrapy-n8n-foundation`, with a `/crawl` endpoint that validates Supabase user sessions and blocks private-network URL targets.
- `prospectflow-google-search` on `main`, with a `/google-search` endpoint that validates Supabase user sessions, applies per-user rate limits, and uses a bounded public-search request.
- `plikoflow-mcp` on `feature/pliko-ai-mcp` (separate MCP proxy; not a lead-data store).

These existing services should be preserved. Do not replace them or deploy duplicate infrastructure without a measured need. The Scrapy crawler is a possible host for a separately versioned, additive discovery adapter, but its current `/crawl` contract must remain unchanged.

## Updated implementation gate

Before deploying KeeLead itself, determine whether a secure, API-only fork can be maintained without its dashboard and unauthenticated routes. The upstream `/api/leads` route currently has no authentication, and the upstream project includes unrelated campaign/CRM functionality and a destructive seed script. A public Render web service with that API exposed is not acceptable.

The first production-safe milestone is therefore a source-quality proof using a small number of real, permitted sources, with user-session authentication, per-user limits, provenance, and strict timeouts. Only after that passes should any KeeLead code or service be connected. This is an additive backend milestone; no frontend/UI/design files are in scope.
