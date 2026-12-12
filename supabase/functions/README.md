# Supabase Edge Function secrets

Set these values in **Supabase Dashboard → Project Settings → Edge Functions → Secrets** before deploying the function changes.

| Secret | Value |
| --- | --- |
| `APP_ORIGIN` | `https://prospectflow-solutions.onrender.com` (the exact public app origin, without a trailing slash) |
| `EMAIL_VAULT_KEY` | A new, unique, high-entropy random secret (at least 32 random bytes) |
| `UNSUBSCRIBE_SECRET` | A separate, unique, high-entropy random secret (at least 32 random bytes) |

Do not reuse the Supabase service-role key for either dedicated secret, and do not commit secret values to this repository.

## Migration behavior

- New mailbox credentials and refreshed OAuth/API tokens are encrypted with `EMAIL_VAULT_KEY`.
- Mailbox readers try `EMAIL_VAULT_KEY` first and then the legacy `SUPABASE_SERVICE_ROLE_KEY`-derived key so existing encrypted credentials continue to work during migration.
- New unsubscribe links are signed with `UNSUBSCRIBE_SECRET`. The unsubscribe endpoint continues to verify older links signed with the legacy service-role-derived key.
- Configure `UNSUBSCRIBE_SECRET` before sending new campaigns; campaign sends fail closed if it is missing.
- Keep the existing service-role key unchanged while legacy encrypted rows and old unsubscribe links may still exist.

`APP_ORIGIN` is used consistently for the app's CORS origin, OAuth return redirects, billing return URLs, and the mail server's app hostname. If the Render custom domain changes, update this secret to the new origin.

## ChatGPT and Claude integration (MCP)

The `pliko-mcp` Edge Function exposes PlikoFlow tools over Streamable HTTP and authenticates each AI connection as the individual PlikoFlow user through Supabase Auth OAuth 2.1. It uses the caller-scoped Supabase client so existing Row Level Security policies remain in force.

Before enabling the integration in production:

1. In Supabase Dashboard → Authentication → OAuth Server, enable the OAuth 2.1 server and dynamic client registration.
2. Set the authorization path to `/oauth/consent.html`.
3. Confirm the project's JWT signing key is asymmetric (ES256 or RS256). The authenticated MCP middleware validates user tokens through the project's JWKS endpoint.
4. Confirm the Supabase Auth Site URL is `https://prospectflow-solutions.onrender.com`.
5. Deploy `pliko-mcp` with gateway JWT verification disabled. The function performs OAuth protected-resource discovery and validates the user's OAuth token itself.
6. The consent screen is `https://prospectflow-solutions.onrender.com/oauth/consent.html`; users can review and revoke connected assistants at `https://prospectflow-solutions.onrender.com/ai-connections.html`.

The stable MCP endpoint and OpenAI domain-verification host are provided by the existing Render search relay. It proxies MCP requests to Supabase without storing user data:

`https://prospectflow-google-search.onrender.com/mcp`

When the OpenAI submission portal issues a domain challenge, set its exact token as the `OPENAI_APP_CHALLENGE` environment variable on the existing `prospectflow-google-search` Render service. The challenge is served as plain text at `https://prospectflow-google-search.onrender.com/.well-known/openai-apps-challenge`.

The initial tool set supports account status, lead search, saved prospects, importing discovered leads, personalized outreach drafts, campaign listing and draft creation, inbox reading, and reply suggestions. It deliberately does not expose campaign sending. Lead search, imports, and personalization call the existing Edge Functions so their existing subscription, search-credit, and ownership checks remain authoritative. Expired accounts can read existing data but cannot create campaign drafts; the existing lead-search and personalization functions enforce their own access rules.


### Connect Claude for testing

1. Open Claude → Customize → Connectors → Add → Custom → Web.
2. Enter `https://prospectflow-google-search.onrender.com/mcp`.
3. Select OAuth and choose automatic registration (DCR) when prompted.
4. Connect, sign in to PlikoFlow, and approve the requested permissions.

### Connect ChatGPT for testing and publication

The portable ChatGPT plugin package is in `plugins/plikoflow/`. It contains `plugin.json`, `mcp.json`, the PlikoFlow logo, and an onboarding skill. Use the same MCP endpoint and OAuth DCR configuration for a private connection test. For public directory distribution, package this folder as a ZIP and submit it through the OpenAI Plugins dashboard after the server is live and tested. OpenAI requires publisher verification, domain verification, an automated MCP scan, review cases, and approval before public publication.

Do not place service-role keys, mailbox secrets, OAuth client secrets, or private signing keys in the frontend or repository. Public ChatGPT plugin publication also requires a verified publishing identity and OpenAI review; a working private MCP connection does not automatically publish the plugin.
