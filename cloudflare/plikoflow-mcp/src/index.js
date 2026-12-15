const UPSTREAM = "https://skwpjtbqanhfngvoniqh.supabase.co/functions/v1/pliko-mcp";

function response(status, body, contentType = "application/json; charset=utf-8") {
  return new Response(body, {
    status,
    headers: {
      "content-type": contentType,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);

    if (incoming.pathname === "/healthz" && request.method === "GET") {
      return response(200, JSON.stringify({
        ok: true,
        service: "plikoflow-mcp-gateway",
        hosting: "cloudflare-workers",
      }));
    }

    if (incoming.pathname === "/.well-known/openai-apps-challenge" && request.method === "GET") {
      if (!env.OPENAI_APP_CHALLENGE) {
        return response(404, "Challenge not configured.", "text/plain; charset=utf-8");
      }
      return response(200, env.OPENAI_APP_CHALLENGE, "text/plain; charset=utf-8");
    }

    if (incoming.pathname !== "/mcp" && !incoming.pathname.startsWith("/mcp/")) {
      return response(404, JSON.stringify({ error: "Not found." }));
    }

    if (!["GET", "POST", "DELETE", "OPTIONS"].includes(request.method)) {
      return response(405, JSON.stringify({ error: "Method not allowed." }));
    }

    try {
      const suffix = incoming.pathname.slice(4);
      const upstreamUrl = new URL(UPSTREAM + suffix);
      upstreamUrl.search = incoming.search;

      const headers = new Headers(request.headers);
      headers.delete("host");
      headers.delete("content-length");
      headers.delete("connection");
      headers.delete("transfer-encoding");

      const upstreamRequest = new Request(upstreamUrl, {
        method: request.method,
        headers,
        body: ["GET", "HEAD", "OPTIONS"].includes(request.method) ? undefined : request.body,
        redirect: "manual",
      });

      const upstream = await fetch(upstreamRequest);
      const responseHeaders = new Headers();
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
        if (value) responseHeaders.set(key, value);
      }
      responseHeaders.set("x-content-type-options", "nosniff");

      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    } catch (error) {
      return response(502, JSON.stringify({
        error: "PlikoFlow AI service is temporarily unavailable.",
        code: String(error?.name || "UPSTREAM_ERROR"),
      }));
    }
  },
};
