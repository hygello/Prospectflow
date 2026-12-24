const SUPABASE_URL = "https://skwpjtbqanhfngvoniqh.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_UXBqEqizdgoMi4HFppI-Iw_8SsVavkk";
const USER_AGENT = "PlikoFlowBot/1.0 (+https://plikoflow.pages.dev)";
const MAX_URLS = 18;
const MAX_HTML_BYTES = 80_000;
const CONTACT_HINT = /sales|business|partner|supplier|corporate|contact|about|support|customer-service|help|team|imprint|reach-us|get-in-touch|inquir|enquir/i;
const SOCIAL_HOSTS = ["instagram.com", "facebook.com", "linkedin.com", "tiktok.com", "youtube.com", "x.com", "twitter.com"];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

function isPublicHost(host) {
  const h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") ||
      h.endsWith(".internal") || h === "metadata.google.internal") return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) {
    const p = h.split(".").map(Number);
    if (p.some(n => n > 255)) return false;
    return !(p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 ||
      (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && (p[1] === 0 || p[1] === 168)) ||
      (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
      (p[0] === 198 && (p[1] === 18 || p[1] === 19 || p[1] === 51)) ||
      (p[0] === 203 && p[1] === 0 && p[2] === 113));
  }
  if (h.includes(":")) return false;
  return true;
}
function safeUrl(value, base) {
  try {
    const u = new URL(value, base);
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || !isPublicHost(u.hostname)) return null;
    u.hash = "";
    return u;
  } catch {
    return null;
  }
}

function safeDecode(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function plainText(html) {
  return decodeEntities(String(html || "")
    .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")).trim();
}

function unique(values, max = 20) {
  return [...new Set(values.map(x => String(x || "").trim()).filter(Boolean))].slice(0, max);
}

function extractPage(html, pageUrl) {
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").trim().slice(0, 240);
  const h1 = decodeEntities((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || "").replace(/<[^>]+>/g, " ").trim().slice(0, 180);
  const description = decodeEntities((html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i) || [])[1] || "").slice(0, 700);
  const emails = [];
  const phones = [];
  const socials = [];
  const links = [];
  for (const m of html.matchAll(/(?:mailto:)([^"'? >]+)/gi)) emails.push(safeDecode(m[1]).replace(/^mailto:/i, "").toLowerCase());
  for (const m of html.matchAll(/(?:tel:)([^"'? >]+)/gi)) phones.push(safeDecode(m[1]).replace(/^tel:/i, ""));
  for (const m of html.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) emails.push(m[0].toLowerCase());
  for (const m of html.matchAll(/(?:\+?\d[\d\s().-]{7,}\d)/g)) phones.push(m[0].trim());
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi)) {
    const href = decodeEntities(m[1]);
    const u = safeUrl(href, pageUrl);
    if (!u) continue;
    const host = u.hostname.toLowerCase();
    if (SOCIAL_HOSTS.some(d => host === d || host.endsWith("." + d))) socials.push(u.origin + u.pathname);
    else if (u.hostname === new URL(pageUrl).hostname && CONTACT_HINT.test(u.pathname + " " + href)) links.push(u.href);
  }
  const jsonLd = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const match of jsonLd) {
    try {
      const data = JSON.parse(match[1]);
      const visit = value => {
        if (!value || typeof value !== "object") return;
        if (Array.isArray(value)) return value.forEach(visit);
        if (typeof value.email === "string") emails.push(value.email.replace(/^mailto:/i, "").toLowerCase());
        if (typeof value.telephone === "string") phones.push(value.telephone);
        if (value.contactPoint) visit(value.contactPoint);
        if (value["@graph"]) visit(value["@graph"]);
      };
      visit(data);
    } catch {}
  }
  return {
    page_url: pageUrl,
    business_name: h1 || title || null,
    title,
    description,
    emails: unique(emails.filter(x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) && x.length <= 254), 20),
    phones: unique(phones, 12),
    social_profiles: unique(socials, 20),
    contact_links: unique(links, 8)
  };
}

function robotsAllows(text, path) {
  const lines = String(text || "").split(/\r?\n/);
  let applies = false;
  let sawAgent = false;
  const rules = [];
  for (const raw of lines) {
    const line = raw.split("#")[0].trim();
    if (!line || !line.includes(":")) continue;
    const i = line.indexOf(":");
    const key = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).trim();
    if (key === "user-agent") {
      sawAgent = true;
      applies = value === "*" || /plikoflow/i.test(value);
    } else if (sawAgent && applies && key === "disallow" && value) {
      rules.push(value);
    }
  }
  return !rules.some(rule => path.startsWith(rule));
}

async function fetchText(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response = await fetch(url, {
      redirect: "manual",
      signal: controller.signal,
      headers: { "user-agent": USER_AGENT, "accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" }
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      const redirected = location && safeUrl(location, url);
      if (!redirected || redirected.hostname !== new URL(url).hostname) return null;
      response = await fetch(redirected.href, {
        redirect: "manual", signal: controller.signal,
        headers: { "user-agent": USER_AGENT, "accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" }
      });
    }
    if (!response.ok || !/text\/html|application\/xhtml\+xml/i.test(response.headers.get("content-type") || "")) return null;
    const reader = response.body?.getReader();
    if (!reader) return null;
    const chunks = [];
    let total = 0;
    while (total < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, MAX_HTML_BYTES - total);
      chunks.push(chunk);
      total += chunk.length;
      if (chunk.length < value.length) break;
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return { html: new TextDecoder().decode(bytes), finalUrl: response.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function robotsFor(origin, cache) {
  if (cache.has(origin)) return cache.get(origin);
  let policy = "";
  try {
    const response = await fetch(origin + "/robots.txt", {
      redirect: "manual",
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(4000)
    });
    if (response.status === 403) policy = "Disallow: /";
    else if (response.ok) policy = (await response.text()).slice(0, 12000);
  } catch {
    policy = "Disallow: /";
  }
  cache.set(origin, policy);
  return policy;
}

async function crawlOne(seed, robotsCache) {
  const origin = seed.origin;
  const policy = await robotsFor(origin, robotsCache);
  if (!robotsAllows(policy, seed.pathname || "/")) return [];
  const first = await fetchText(seed.href);
  if (!first) return [];
  const initial = extractPage(first.html, first.finalUrl);
  const results = [initial];
  const contacts = initial.contact_links.filter(link => {
    const u = safeUrl(link, seed.href);
    return u && u.hostname === seed.hostname && u.href !== seed.href && robotsAllows(policy, u.pathname);
  }).sort((a, b) => {
    const rank = value => /sales|business|partner|supplier|corporate/i.test(value) ? 0 : /contact|inquir|enquir/i.test(value) ? 1 : 2;
    return rank(a) - rank(b);
  }).slice(0, 4);
  for (const contact of contacts) {
    try {
      const page = await fetchText(contact);
      if (page) results.push(extractPage(page.html, page.finalUrl));
    } catch {}
  }
  return results.map(item => ({
    ...item,
    seed_url: seed.href,
    domain: seed.hostname,
    emails: unique(item.emails, 20),
    phones: unique(item.phones, 12),
    social_profiles: unique(item.social_profiles, 20)
  }));
}

export async function onRequest(context) {
  const { request } = context;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "access-control-allow-origin": "https://plikoflow.pages.dev",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type"
  }});
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.toLowerCase().startsWith("bearer ")) return json({ error: "Sign in required" }, 401);
  try {
    const auth = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { "apikey": SUPABASE_PUBLISHABLE_KEY, "authorization": authorization },
      signal: AbortSignal.timeout(8000)
    });
    if (!auth.ok) return json({ error: "Your session is invalid or expired" }, 401);
  } catch {
    return json({ error: "Authentication service is temporarily unavailable" }, 503);
  }
  let payload;
  try { payload = await request.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  if (!Array.isArray(payload.urls) || !payload.urls.length || payload.urls.length > 18) {
    return json({ error: "Provide between 1 and 18 website URLs" }, 400);
  }
  const urls = [...new Set(payload.urls.map(value => safeUrl(value)).filter(Boolean).map(u => u.href))].slice(0, MAX_URLS);
  if (!urls.length) return json({ error: "No valid public website URLs were supplied" }, 400);
  const robotsCache = new Map();
  const results = [];
  let cursor = 0;
  const workers = Array.from({ length: 3 }, async () => {
    while (cursor < urls.length) {
      const url = urls[cursor++];
      try {
        const pages = await crawlOne(new URL(url), robotsCache);
        results.push(...pages);
      } catch {}
    }
  });
  await Promise.all(workers);
  return json({
    ok: true,
    provider: "cloudflare-pages-public-site-crawler",
    count: results.length,
    seeds_received: payload.urls.length,
    seeds_crawled: urls.length,
    results
  });
}
