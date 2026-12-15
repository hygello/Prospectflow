# PlikoFlow MCP on Cloudflare Workers

This Worker replaces the suspended Render HTTP gateway. It forwards MCP and OAuth protected-resource requests to the existing Supabase Edge Function:

`https://skwpjtbqanhfngvoniqh.supabase.co/functions/v1/pliko-mcp`

It does not replace Supabase, change the database, or move the MCP tools themselves.

## Cloudflare Git deployment

Create a Worker from the GitHub repository `hygello/Prospectflow` and configure:

- Root directory: `cloudflare/plikoflow-mcp`
- Production branch: `main`
- Build command: leave blank
- Deploy command: `npx wrangler deploy`

The Worker name must be `plikoflow-mcp`, matching `wrangler.toml`.

After deployment, test:

- `https://plikoflow-mcp.<your-workers-subdomain>.workers.dev/healthz`
- MCP endpoint: `https://plikoflow-mcp.<your-workers-subdomain>.workers.dev/mcp`

## OAuth resource URL

After Cloudflare assigns the actual workers.dev hostname, update the Supabase Edge Function's `withOAuthProtectedResource` setting in `supabase/functions/pliko-mcp/index.ts` to that exact public MCP URL, ending in `/mcp`. Then deploy the `pliko-mcp` Supabase Edge Function. Keep its authorization server pointed at the existing Supabase project Auth URL.

Do not disable authentication or expose service-role keys. Claude should connect using the final public `/mcp` endpoint and authenticate through the existing Supabase OAuth flow.
