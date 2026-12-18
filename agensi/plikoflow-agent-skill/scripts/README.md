# Optional MCP command-line helper

The helper in this folder can call a PlikoFlow MCP tool from a Node.js 20+ environment.

Set:
- `PLIKOFLOW_MCP_URL=https://plikoflow-mcp.koinos-media.workers.dev/mcp`
- `PLIKOFLOW_ACCESS_TOKEN` to a short-lived OAuth access token issued by the connected agent/client.

Do not hard-code tokens or commit them. The user should authenticate through the agent platform's OAuth flow; this helper is for environments that explicitly provide the resulting bearer token.

Usage:
```bash
node scripts/mcp-call.mjs tools/list
node scripts/mcp-call.mjs get_account_status '{}'
node scripts/mcp-call.mjs list_prospects '{"limit":10}'
node scripts/mcp-call.mjs search_leads '{"niche":"dentists","location":"Port Harcourt, Nigeria"}'
```

The helper initializes a stateless Streamable HTTP MCP session and invokes one tool. The live server schema is authoritative.
