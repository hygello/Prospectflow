#!/usr/bin/env node
const endpoint = process.env.PLIKOFLOW_MCP_URL || "https://plikoflow-mcp.koinos-media.workers.dev/mcp";
const token = process.env.PLIKOFLOW_ACCESS_TOKEN;
if (!token) {
  console.error("Missing PLIKOFLOW_ACCESS_TOKEN. Authenticate with PlikoFlow through your agent platform first.");
  process.exit(2);
}
const [command, rawArgs = "{}"] = process.argv.slice(2);
if (!command) {
  console.error("Usage: node scripts/mcp-call.mjs <tool-name|tools/list> '<json-arguments>'");
  process.exit(2);
}
let args;
try { args = JSON.parse(rawArgs); } catch {
  console.error("Arguments must be valid JSON.");
  process.exit(2);
}
const headers = {
  authorization: `Bearer ${token}`,
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
};
let nextId = 1;
async function rpc(method, params = {}) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`MCP HTTP ${response.status}: ${body.slice(0, 1200)}`);
  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    const dataLines = body.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trim());
    const last = dataLines.at(-1);
    if (!last) throw new Error("MCP returned an empty event stream.");
    return JSON.parse(last);
  }
  return JSON.parse(body);
}
try {
  const initialized = await rpc("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "plikoflow-agensi-skill", version: "1.0.0" },
  });
  if (initialized.error) throw new Error(initialized.error.message || "MCP initialization failed.");
  await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
  });
  const result = command === "tools/list"
    ? await rpc("tools/list")
    : await rpc("tools/call", { name: command, arguments: args });
  if (result.error) throw new Error(result.error.message || "MCP call failed.");
  process.stdout.write(JSON.stringify(result.result ?? result, null, 2) + "\n");
} catch (error) {
  console.error(error instanceof Error ? error.message : "MCP request failed.");
  process.exit(1);
}
