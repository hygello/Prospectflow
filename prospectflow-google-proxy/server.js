import http from "node:http";

const PORT = Number(process.env.PORT || 10000);
const ALLOWED_ORIGIN = "https://prospectflow-solutions.onrender.com";
const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "";
const PLIKO_MCP_UPSTREAM = "https://skwpjtbqanhfngvoniqh.supabase.co/functions/v1/pliko-mcp";
const OPENAI_APP_CHALLENGE = process.env.OPENAI_APP_CHALLENGE || "";
const cache = new Map();
const hits = new Map();
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;

function send(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": ALLOWED_ORIGIN,
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "authorization, apikey, content-type",
    "vary": "Origin",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "strict-transport-security": "max-age=31536000",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    "cache-control": "no-store"
  });
  res.end(JSON.stringify(body));
}
function decode(s) {
  return String(s || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
function textOnly(s) {
  return decode(String(s || "").replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).trim();
}
function safeResultUrl(raw) {
  try {
    const u = new URL(decode(raw));
    if (!["http:", "https:"].includes(u.protocol)) return null;
    if (/(^|\.)google\.(com|ng)$/i.test(u.hostname)) {
      const redirect = u.searchParams.get("q") || u.searchParams.get("url");
      if (redirect) return safeResultUrl(redirect);
      return null;
    }
    return u.toString();
  } catch { return null; }
}
function parseGoogle(html) {
  const out = [];
  // Google result cards can change attribute order; only accept outbound HTTP(S) links with an H3.
  const re = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>[\s\S]*?<h3\b[^>]*>([\s\S]*?)<\/h3>[\s\S]*?<\/a>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 10) {
    const link = safeResultUrl(m[1]);
    const title = textOnly(m[2]);
    if (!link || !title) continue;
    const chunk = html.slice(m.index, Math.min(html.length, m.index + 3000));
    const snippets = [...chunk.matchAll(/<(?:div|span)\b[^>]*>([\s\S]{45,650}?)<\/(?:div|span)>/gi)]
      .map(x => textOnly(x[1])).filter(x => x.length > 35);
    const snippet = snippets.sort((a,b) => a.length-b.length)[0] || "";
    if (!out.some(x => x.link === link)) out.push({ title: title.slice(0, 240), snippet: snippet.slice(0, 700), link, position: out.length + 1 });
  }
  return out;
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/.well-known/openai-apps-challenge" && req.method === "GET") {
    if (!OPENAI_APP_CHALLENGE) return send(res, 404, { error: "Challenge not configured." });
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    return res.end(OPENAI_APP_CHALLENGE);
  }
  if ((url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) && ["GET", "POST", "DELETE", "OPTIONS"].includes(req.method)) {
    try {
      const suffix = url.pathname.slice(4);
      const upstreamUrl = PLIKO_MCP_UPSTREAM + suffix + url.search;
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (["host", "connection", "content-length", "transfer-encoding"].includes(key.toLowerCase()) || value == null) continue;
        headers.set(key, Array.isArray(value) ? value.join(", ") : String(value));
      }
      const chunks = [];
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const upstream = await fetch(upstreamUrl, {
        method: req.method,
        headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
        signal: AbortSignal.timeout(300000)
      });
      const responseHeaders = {};
      for (const key of ["content-type", "cache-control", "www-authenticate", "mcp-session-id", "mcp-protocol-version", "access-control-allow-origin", "access-control-allow-methods", "access-control-allow-headers", "access-control-expose-headers", "access-control-max-age", "access-control-allow-credentials", "vary"]) {
        const value = upstream.headers.get(key);
        if (value) responseHeaders[key] = value;
      }
      responseHeaders["x-content-type-options"] = "nosniff";
      res.writeHead(upstream.status, responseHeaders);
      if (!upstream.body) return res.end();
      const { Readable } = await import("node:stream");
      return Readable.fromWeb(upstream.body).pipe(res);
    } catch (error) {
      return send(res, 502, { error: "PlikoFlow AI service is temporarily unavailable.", detail: String(error?.name || "upstream_error") });
    }
  }
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (url.pathname === "/" && req.method === "GET") return send(res, 200, { ok: true, service: "ProspectFlow Google public-search relay", status: "online", endpoints: { health: "/health", search: "/google-search?q=YOUR_QUERY&gl=COUNTRY_CODE" }, note: "This is an API service, not a website homepage." });
  if (url.pathname === "/health") return send(res, 200, { ok: true, service: "prospectflow-google-public-search", mode: "public-html-only-selected-market", locale_aware: true, safe_search: true });
  if (url.pathname !== "/google-search" || req.method !== "GET") return send(res, 404, { error: "Not found" });

  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return send(res, 503, { error: "Search service is not configured." });
  const authHeader = String(req.headers.authorization || "");
  const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!token) return send(res, 401, { error: "Sign in required." });
  let user = null;
  try {
    const authResponse = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(5000)
    });
    if (authResponse.ok) user = await authResponse.json();
  } catch {}
  if (!user?.id) return send(res, 401, { error: "Your session is invalid or expired." });
  const rateKey = String(user.id);
  const now = Date.now();
  const bucket = hits.get(rateKey) || { start: now, count: 0 };
  if (now - bucket.start >= WINDOW_MS) { bucket.start = now; bucket.count = 0; }
  bucket.count += 1; hits.set(rateKey, bucket);
  if (bucket.count > MAX_PER_WINDOW) return send(res, 429, { provider: "Google public search", status: "rate_limited", results: [] });

  const q = (url.searchParams.get("q") || "").trim().slice(0, 350);
  const gl = (url.searchParams.get("gl") || "").toLowerCase();
  const hl = (url.searchParams.get("hl") || "en").toLowerCase();
  const safe = (url.searchParams.get("safe") || "active").toLowerCase();
  const allowedMarkets = /^[a-z]{2}$/.test(gl);
  const allowedLanguages = /^[a-z]{2,3}(-[a-z]{2})?$/.test(hl);
  const safeMode = "active";
  const localLanguage = ({ng:"en",gh:"en",za:"en",ke:"en",gb:"en",us:"en",ca:"en",in:"en",de:"de",fr:"fr",au:"en",ae:"ar"})[gl] || hl;
  if (!q) return send(res, 400, { error: "A search query is required." });
  if (gl && !allowedMarkets) return send(res, 400, { error: "Invalid market." });
  if (!allowedLanguages) return send(res, 400, { error: "Invalid language." });

  const key = gl + "|" + hl + "|" + safeMode + "|" + q;
  const cached = cache.get(key);
  if (cached && now - cached.time < 60_000) return send(res, 200, { ...cached.data, cached: true });

  try {
    const target = new URL("https://www.google.com/search");
    target.searchParams.set("q", q);
    target.searchParams.set("num", "10");
    target.searchParams.set("hl", localLanguage);
    if (gl) target.searchParams.set("gl", gl);
    target.searchParams.set("safe", safeMode);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8500);
    const response = await fetch(target, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "accept": "text/html,application/xhtml+xml",
        "accept-language": localLanguage + "," + localLanguage.split("-")[0] + ";q=0.9"
      }
    }).finally(() => clearTimeout(timeout));

    if (response.status === 429 || response.status === 503) {
      return send(res, 200, { provider: "Google public search", status: "temporarily_unavailable", results: [], http_status: response.status });
    }
    if (!response.ok) return send(res, 200, { provider: "Google public search", status: "unavailable", results: [], http_status: response.status });
    const html = await response.text();
    if (/unusual traffic|our systems have detected|sorry\/\?|captcha|recaptcha/i.test(html)) {
      return send(res, 200, { provider: "Google public search", status: "challenge_page", results: [], note: "Google returned a verification page; no challenge bypass is attempted." });
    }
    const results = parseGoogle(html);
    const data = { provider: "Google public search", status: results.length ? "ok" : "no_results", results };
    cache.set(key, { time: now, data });
    if (cache.size > 250) cache.delete(cache.keys().next().value);
    return send(res, 200, data);
  } catch (error) {
    return send(res, 200, { provider: "Google public search", status: "connection_error", results: [], note: String(error?.name || "request failed") });
  }
});
server.listen(PORT, "0.0.0.0", () => console.log("ProspectFlow Google public-search proxy listening on", PORT));
