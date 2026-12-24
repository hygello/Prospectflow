import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const raw = await req.text();
    if (raw.length > 1_500_000) return json({ error: "Payload too large" }, 413);
    const body = JSON.parse(raw);
    const searchId = String(body.search_id || "");
    const callbackToken = String(body.callback_token || "");
    const result = body.results;
    if (!/^[0-9a-f-]{36}$/i.test(searchId) || callbackToken.length < 32 || !result || typeof result !== "object") {
      return json({ error: "Invalid callback payload" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return json({ error: "Server configuration unavailable" }, 500);
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const { data: search, error: readError } = await db.from("lead_searches")
      .select("id,user_id,niche,location,status,results_count,diagnostics").eq("id", searchId).maybeSingle();
    if (readError || !search) return json({ error: "Search not found" }, 404);
    const expected = String(search.diagnostics?.runner_callback_hash || "");
    const supplied = await sha256(callbackToken);
    let mismatch = expected.length ^ supplied.length;
    for (let i = 0; i < Math.max(expected.length, supplied.length); i++) {
      mismatch |= (expected.charCodeAt(i) || 0) ^ (supplied.charCodeAt(i) || 0);
    }
    if (!expected || mismatch !== 0) return json({ error: "Invalid or expired callback token" }, 401);

    const safeResults = {
      ok: result.ok === true,
      scrapy: Array.isArray(result.scrapy) ? result.scrapy.slice(0, 40) : [],
      overture: Array.isArray(result.overture) ? result.overture.slice(0, 500) : [],
      social_discovery: {
        status: String(result.social_discovery?.status || "skipped").slice(0, 30),
        providers: result.social_discovery?.providers && typeof result.social_discovery.providers === "object" ? result.social_discovery.providers : {},
        results: Array.isArray(result.social_discovery?.results) ? result.social_discovery.results.slice(0, 40).map((item: any) => ({
          title: String(item.title || "").slice(0, 180),
          link: String(item.link || item.website || "").slice(0, 1000),
          website: String(item.website || item.link || "").slice(0, 1000),
          source_url: String(item.source_url || "").slice(0, 1000),
          snippet: String(item.snippet || "").slice(0, 900),
          email: typeof item.email === "string" ? item.email.slice(0, 254) : null,
          location: String(item.location || search.location || "").slice(0, 240),
          platform: String(item.platform || "").slice(0, 30),
          confidence: Number(item.confidence || 0.4),
        })) : [],
      },
      social_profiles: Array.isArray(result.social_profiles) ? result.social_profiles.slice(0, 3).map((item: any) => ({
        username: String(item.username || "").slice(0, 80),
        exit_code: Number(item.exit_code ?? 1),
        checked_sites: Number(item.checked_sites || 0),
        claimed_profiles: Array.isArray(item.claimed_profiles) ? item.claimed_profiles.slice(0, 80) : [],
        social_profiles: Array.isArray(item.social_profiles) ? item.social_profiles.slice(0, 40) : [],
      })) : [],
      errors: Array.isArray(result.errors) ? result.errors.slice(0, 10).map((item: any) => ({
        stage: String(item.stage || "unknown").slice(0, 40),
        message: String(item.message || "").slice(0, 500),
      })) : [],
      overture_diagnostics: result.overture_diagnostics && typeof result.overture_diagnostics === "object" ? result.overture_diagnostics : {},
      counts: {
        scrapy: Array.isArray(result.scrapy) ? result.scrapy.length : 0,
        overture: Array.isArray(result.overture) ? result.overture.length : 0,
        usernames: Array.isArray(result.social_profiles) ? result.social_profiles.length : 0,
        social_discovery: Array.isArray(result.social_discovery?.results) ? result.social_discovery.results.length : 0,
      },
      received_at: new Date().toISOString(),
    };
    // If the interactive Edge Function timed out waiting for the tiled job,
    // let its normal qualification/save path finish before persisting late map rows.
    let targetSearch: any = search;
    const runnerTimedOut = search.diagnostics?.providers?.python_discovery_runner === "dispatched_no_callback";
    if (runnerTimedOut && targetSearch.status === "running") {
      for (let attempt = 0; attempt < 95; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const { data: refreshed, error: refreshError } = await db.from("lead_searches")
          .select("id,user_id,niche,location,status,results_count,diagnostics").eq("id", searchId).maybeSingle();
        if (refreshError) return json({ error: "Could not refresh search status" }, 500);
        if (refreshed) targetSearch = refreshed;
        if (targetSearch.status !== "running") break;
      }
    }
    // Persist late Overture rows after the main search has completed. This keeps
    // them visible in search history without duplicating the main qualification path.
    let lateSaved = 0;
    const isLateCallback = targetSearch.status !== "running";
    if (isLateCallback && safeResults.overture.length) {
      const { data: existingRows, error: existingError } = await db.from("discovered_leads")
        .select("business_name,location,website,email")
        .eq("search_id", searchId).eq("source", "overture_maps");
      if (existingError) return json({ error: "Could not inspect existing Overture results" }, 500);
      const existingKeys = new Set((existingRows || []).map((row: any) =>
        [String(row.business_name || "").toLowerCase().trim(), String(row.location || "").toLowerCase().trim()].join("|")
      ));
      const lateRows = safeResults.overture.filter((item: any) => {
        const name = String(item?.title || "").trim();
        const link = String(item?.website || item?.link || "");
        if (!name || !/^https?:\/\//i.test(link)) return false;
        const key = [name.toLowerCase(), String(item?.location || targetSearch.location || "").toLowerCase().trim()].join("|");
        if (existingKeys.has(key)) return false;
        existingKeys.add(key);
        return true;
      }).slice(0, 60).map((item: any) => ({
        user_id: targetSearch.user_id,
        search_id: searchId,
        source: "overture_maps",
        source_url: String(item.source_url || "https://explore.overturemaps.org/").slice(0, 500),
        business_name: String(item.title || "").slice(0, 180),
        email: typeof item.email === "string" ? item.email.slice(0, 254) : null,
        website: typeof item.website === "string" && /^https?:\/\//i.test(item.website) ? item.website.slice(0, 1000) : null,
        industry: String(targetSearch.niche || "").slice(0, 120),
        location: String(item.location || targetSearch.location || "").slice(0, 240),
        description: String(item.snippet || "").slice(0, 900),
        confidence: Number.isFinite(Number(item.confidence)) ? Math.max(0, Math.min(1, Number(item.confidence))) : 0.5,
        raw_result: item,
      }));
      if (lateRows.length) {
        const { data: inserted, error: insertError } = await db.from("discovered_leads").insert(lateRows).select("id");
        if (insertError) return json({ error: "Could not save late Overture results" }, 500);
        lateSaved += inserted?.length || 0;
      }
    }
    if (isLateCallback && safeResults.social_discovery.results.length) {
      const { data: existingSocial, error: existingSocialError } = await db.from("discovered_leads")
        .select("business_name,website,email").eq("search_id", searchId).eq("source", "social_media");
      if (existingSocialError) return json({ error: "Could not inspect existing social results" }, 500);
      const seen = new Set((existingSocial || []).map((row: any) => String(row.website || "").toLowerCase().replace(/\/$/, "")));
      const socialRows = safeResults.social_discovery.results.filter((item: any) => {
        const name = String(item.title || "").trim();
        const website = String(item.website || item.link || "");
        const snippet = String(item.snippet || "");
        if (!name || !/^https?:\/\//i.test(website) || !/^https?:\/\//i.test(item.source_url || "")) return false;
        if (targetSearch.niche && !String(name + " " + snippet).toLowerCase().includes(String(targetSearch.niche).toLowerCase().split(/\s+/)[0])) return false;
        const key = website.toLowerCase().replace(/\/$/, "");
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 20).map((item: any) => ({
        user_id: targetSearch.user_id,
        search_id: searchId,
        source: "social_media",
        source_url: String(item.source_url).slice(0, 1000),
        business_name: String(item.title).slice(0, 180),
        email: typeof item.email === "string" ? item.email.slice(0, 254) : null,
        website: String(item.website || item.link).slice(0, 1000),
        industry: String(targetSearch.niche || "").slice(0, 120),
        location: String(item.location || targetSearch.location || "").slice(0, 240),
        description: String(item.snippet || "").slice(0, 900),
        confidence: Math.max(0.25, Math.min(0.5, Number(item.confidence || 0.4))),
        raw_result: { ...item, discovery_method: "socialfetch_public_search", verification: "unverified_social_mention" },
      }));
      if (socialRows.length) {
        const { data: inserted, error: insertError } = await db.from("discovered_leads").insert(socialRows).select("id");
        if (insertError) return json({ error: "Could not save late social results" }, 500);
        lateSaved += inserted?.length || 0;
      }
    }
    if (lateSaved) {
      await db.from("lead_searches").update({
        results_count: Number(targetSearch.results_count || 0) + lateSaved,
      }).eq("id", searchId);
    }

    const compactRunner = isLateCallback
      ? {
          ok: safeResults.ok,
          received_at: safeResults.received_at,
          counts: safeResults.counts,
          overture_diagnostics: safeResults.overture_diagnostics,\n          social_discovery: { status: safeResults.social_discovery.status, providers: safeResults.social_discovery.providers, count: safeResults.social_discovery.results.length },
          late_saved: lateSaved,
          late_results_compacted: true,
        }
      : safeResults;
    const diagnostics = { ...(targetSearch.diagnostics || {}), python_runner: compactRunner };
    delete diagnostics.runner_callback_hash;
    const { error: updateError } = await db.from("lead_searches").update({ diagnostics }).eq("id", searchId);
    if (updateError) return json({ error: "Could not save discovery results" }, 500);
    return json({ ok: true, counts: safeResults.counts, late_saved: lateSaved });
  } catch (error) {
    console.error("lead-finder-callback error", error);
    return json({ error: "Invalid callback request" }, 400);
  }
});
