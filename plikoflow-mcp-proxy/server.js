import http from "node:http";
import { Readable } from "node:stream";

const UPSTREAM = "https://skwpjtbqanhfngvoniqh.supabase.co/functions/v1/pliko-mcp";
const CHALLENGE = process.env.OPENAI_APP_CHALLENGE || "";

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");

  if (url.pathname === "/healthz" && req.method === "GET") {
    return send(res, 200, { ok: true, service: "plikoflow-mcp-gateway" });
  }

  if (url.pathname === "/.well-known/openai-apps-challenge" && req.method === "GET") {
    if (!CHALLENGE) return send(res, 404, "Challenge not configured.", "text/plain; charset=utf-8");
    res.writeHead(200, {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    return res.end(CHALLENGE);
  }

  if (url.pathname !== "/mcp" && !url.pathname.startsWith("/mcp/")) {
    return send(res, 404, { error: "Not found." });
  }

  if (!["GET", "POST", "DELETE", "OPTIONS"].includes(req.method || "")) {
    return send(res, 405, { error: "Method not allowed." });
  }

  try {
    const suffix = url.pathname.slice(4);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (["host", "connection", "content-length", "transfer-encoding"].includes(key.toLowerCase()) || value == null) continue;
      headers.set(key, Array.isArray(value) ? value.join(", ") : String(value));
    }

    const chunks = [];
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method || "")) {
      for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    const upstream = await fetch(UPSTREAM + suffix + url.search, {
      method: req.method,
      headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
      signal: AbortSignal.timeout(300000),
    });

    const responseHeaders = {};
    for (const key of [
      "content-type",
      "cache-control",
      "www-authenticate",
      "mcp-session-id",
      "mcp-protocol-version",
      "access-control-allow-origin",
      "access-control-allow-methods",
      "access-control-allow-headers",
      "access-control-expose-headers",
      "access-control-max-age",
      "access-control-allow-credentials",
      "vary",
    ]) {
      const value = upstream.headers.get(key);
      if (value) responseHeaders[key] = value;
    }
    responseHeaders["x-content-type-options"] = "nosniff";
    res.writeHead(upstream.status, responseHeaders);
    if (!upstream.body) return res.end();
    return Readable.fromWeb(upstream.body).pipe(res);
  } catch (error) {
    return send(res, 502, {
      error: "PlikoFlow AI service is temporarily unavailable.",
      code: String(error?.name || "UPSTREAM_ERROR"),
    });
  }
});

const port = Number(process.env.PORT || 10000);
server.listen(port, "0.0.0.0", () => {
  console.log("PlikoFlow MCP gateway listening on", port);
});
