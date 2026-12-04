import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig;
const socialHosts: Record<string,string> = {
  "instagram.com":"instagram",
  "www.instagram.com":"instagram",
  "facebook.com":"facebook",
  "www.facebook.com":"facebook",
  "m.facebook.com":"facebook",
  "tiktok.com":"tiktok",
  "www.tiktok.com":"tiktok"
};
function sourceFor(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    for (const [domain, source] of Object.entries(socialHosts)) if (host === domain || host.endsWith("."+domain)) return source;
    if (/yellowpages|yelp|clutch|kompass|hotfrog|businesslist|foursquare|crunchbase|opencorporates|chamberofcommerce/.test(host)) return "directory";
    return "website";
  } catch { return "web"; }
}
function cleanEmail(value: string): string | null {
  const e = value.toLowerCase().replace(/[),.;:]+$/g,"");
  if (e.length > 254 || /^(noreply|no-reply|donotreply|example|test)@/.test(e)) return null;
  return e;
}
function queriesFor(niche: string, location: string, keywords: string[], sources: string[], targetType: string) {
  const target = targetType === "creators" ? "creator OR influencer OR content creator" : targetType === "both" ? "business OR creator OR professional" : "business OR company OR agency";
  const terms = keywords.join(" ");
  const base = [niche, location, terms, target, "public contact email"].filter(Boolean).join(" ");
  const queries = [{q:base, source:"web"}];
  const social = [
    ["instagram", "site:instagram.com"],
    ["facebook", "site:facebook.com"],
    ["tiktok", "site:tiktok.com"]
  ] as const;
  for (const [source, prefix] of social) {
    if (sources.includes(source)) queries.push({q:[prefix,niche,location,terms,"email OR contact"].filter(Boolean).join(" "),source});
  }
  if (sources.includes("directories")) queries.push({q:[niche,location,terms,"business directory contact email"].filter(Boolean).join(" "),source:"directory"});
  if (sources.includes("websites")) queries.push({q:[niche,location,terms,"official website contact email"].filter(Boolean).join(" "),source:"website"});
  return queries.slice(0,6);
}
async function searchWeb(q: string, serperKey: string | undefined, braveKey: string | undefined) {
  if (serperKey) {
    const response = await fetch("https://google.serper.dev/search", {
      method:"POST",
      headers:{"X-API-KEY":serperKey,"Content-Type":"application/json"},
      body:JSON.stringify({q,num:10})
    });
    const data = await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(data.message || data.error || "Search provider request failed.");
    return (data.organic || []).map((x:any)=>({title:x.title||"",snippet:x.snippet||"",link:x.link||"",position:x.position||0}));
  }
  if (braveKey) {
    const url = "https://api.search.brave.com/res/v1/web/search?q="+encodeURIComponent(q)+"&count=10";
    const response = await fetch(url,{headers:{"X-Subscription-Token":braveKey,"Accept":"application/json"}});
    const data = await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(data.message || "Brave Search request failed.");
    return (data.web?.results || []).map((x:any)=>({title:x.title||"",snippet:x.description||"",link:x.url||"",position:0}));
  }
  throw new Error("Lead Finder search is not configured yet. Add SERPER_API_KEY or BRAVE_SEARCH_API_KEY to the Supabase Edge Function secrets.");
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok",{headers:cors});
  if (req.method !== "POST") return json({error:"Method not allowed."},405);
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i,"");
    if (!token) return json({error:"Sign in to use Lead Finder."},401);
    const authClient = createClient(supabaseUrl,anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:authData,error:authError} = await authClient.auth.getUser(token);
    if (authError || !authData.user) return json({error:"Your session is invalid. Please sign in again."},401);
    const user = authData.user;
    const db = createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:subscriptions,error:subError} = await db.from("subscriptions").select("id,status,ends_at").eq("user_id",user.id).eq("status","active").order("created_at",{ascending:false}).limit(5);
    if (subError) throw subError;
    const active = (subscriptions||[]).some((s:any)=>!s.ends_at || new Date(s.ends_at).getTime()>Date.now());
    if (!active) return json({error:"An active ProspectFlow subscription is required to run Lead Finder."},403);

    const input = await req.json();
    const niche = String(input.niche||"").trim().slice(0,100);
    const location = String(input.location||"").trim().slice(0,100);
    const targetType = ["businesses","creators","both"].includes(input.target_type) ? input.target_type : "businesses";
    const keywords = Array.isArray(input.keywords) ? input.keywords.map((x:any)=>String(x).trim().slice(0,60)).filter(Boolean).slice(0,8) : [];
    const allowedSources = ["websites","directories","instagram","facebook","tiktok"];
    const sources = Array.isArray(input.sources) ? input.sources.filter((x:string)=>allowedSources.includes(x)) : allowedSources;
    if (niche.length<2) return json({error:"Enter a niche with at least 2 characters."},400);
    const {data:search,error:searchInsertError} = await db.from("lead_searches").insert({
      user_id:user.id,niche,location:location||null,target_type:targetType,keywords,sources,status:"running"
    }).select("id").single();
    if (searchInsertError) throw searchInsertError;

    const serperKey = Deno.env.get("SERPER_API_KEY");
    const braveKey = Deno.env.get("BRAVE_SEARCH_API_KEY");
    if (!serperKey && !braveKey) {
      await db.from("lead_searches").update({status:"failed",error_message:"Search provider API key is not configured."}).eq("id",search.id);
      return json({error:"Lead Finder is installed, but its public-web search provider is not configured. Add SERPER_API_KEY or BRAVE_SEARCH_API_KEY in Supabase Edge Function secrets to activate searches.",code:"SEARCH_PROVIDER_NOT_CONFIGURED",search_id:search.id},503);
    }

    const queryList = queriesFor(niche,location,keywords,sources,targetType);
    const batches = await Promise.all(queryList.map(async item => ({...item,results:await searchWeb(item.q,serperKey,braveKey)})));
    const byKey = new Map<string,any>();
    for (const batch of batches) {
      for (const result of batch.results) {
        if (!result.link) continue;
        let host = "";
        try { host = new URL(result.link).hostname.toLowerCase(); } catch { continue; }
        if (!/^https?:$/.test(new URL(result.link).protocol)) continue;
        const foundEmails = [...new Set((result.title+" "+result.snippet).match(emailPattern)||[])].map(cleanEmail).filter(Boolean);
        const source = sourceFor(result.link);
        const item = {
          user_id:user.id,search_id:search.id,source,source_url:result.link,
          business_name:(result.title||host).slice(0,240),
          email:foundEmails[0]||null,website:source==="website" ? new URL(result.link).origin : null,
          industry:niche,location:location||null,
          description:(result.snippet||"Public search result. Open source to review details.").slice(0,1200),
          email_status:foundEmails.length ? "published" : "unavailable",
          confidence:foundEmails.length ? 0.82 : 0.55,
          raw_result:{title:result.title,snippet:result.snippet,link:result.link,query:batch.q,search_source:batch.source,position:result.position}
        };
        const key = (item.email||"")+"|"+item.source_url;
        if (!byKey.has(key)) byKey.set(key,item);
      }
    }
    const candidates = [...byKey.values()];
    const {data:existing,error:existingError} = await db.from("discovered_leads").select("email,source_url").eq("user_id",user.id).limit(5000);
    if (existingError) throw existingError;
    const existingKeys = new Set((existing||[]).map((x:any)=>(x.email||"")+"|"+(x.source_url||"")));
    const fresh = candidates.filter(x=>!existingKeys.has((x.email||"")+"|"+x.source_url)).slice(0,60);
    let saved:any[] = [];
    if (fresh.length) {
      const {data,error} = await db.from("discovered_leads").insert(fresh).select("id,source,source_url,business_name,contact_name,email,website,industry,location,description,email_status,confidence,imported_to_prospects,created_at");
      if (error) throw error;
      saved = data||[];
    }
    await db.from("lead_searches").update({status:"completed",results_count:saved.length}).eq("id",search.id);
    return json({
      search_id:search.id,
      results:saved,
      total_found:candidates.length,
      saved_count:saved.length,
      duplicates_skipped:candidates.length-fresh.length,
      note:"Only email addresses explicitly present in public search result text are collected. No email addresses are guessed. Social-profile results may require manual review; platform APIs do not provide unrestricted access to arbitrary profiles."
    });
  } catch (error) {
    console.error("lead-finder error",error);
    return json({error:error instanceof Error?error.message:"Lead search failed."},500);
  }
});