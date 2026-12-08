import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const cors = {
  "Access-Control-Allow-Origin": "https://prospectflow-solutions.onrender.com",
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
function isDirectoryHost(hostname:string):boolean { const host=hostname.toLowerCase().replace(/^www\./,""); return /(^|\.)(yelp\.com|yellowpages\.com|manta\.com|localitybiz\.com|superpages\.com|mapquest\.com|merchantcircle\.com|bbb\.org|hotfrog\.com|kompass\.com|chamberofcommerce\.com|foursquare\.com|crunchbase\.com|opencorporates\.com|alignable\.com|bizapedia\.com|clutch\.co|businesslist\.com|brownbook\.net|cylex\.us\.com|dnb\.com|zoominfo\.com|trustpilot\.com|tripadvisor\.com|angi\.com|thumbtack\.com|homeadvisor\.com|yellowbook\.com|citysearch\.com|showmelocal\.com|ezlocal\.com|local\.com)$/.test(host); }
function sourceFor(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    for (const [domain, source] of Object.entries(socialHosts)) if (host === domain || host.endsWith("."+domain)) return source;
    if (isDirectoryHost(host)) return "directory";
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

function decodeHtml(s: string): string {
  return s.replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)));
}
function plainText(html: string): string {
  return decodeHtml(html.replace(/<script\b[\s\S]*?<\/script>/gi," ").replace(/<style\b[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/\s+/g," ")).trim();
}
function safePublicUrl(value: string, base?: string): URL | null {
  try {
    const u = new URL(value,base);
    if (!["http:","https:"].includes(u.protocol) || u.username || u.password) return null;
    const h = u.hostname.toLowerCase();
    if (!h || h==="localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") ||
        /^(127\.|10\.|192\.168\.|169\.254\.|0\.|::1$|fc|fd|fe80)/i.test(h) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return null;
    u.hash="";
    return u;
  } catch { return null; }
}
function parseDuck(html: string) {
  const out:any[]=[];
  const re=/<a[^>]+class=["'][^"']*result__a[^"']*["'][^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while((m=re.exec(html))&&out.length<10){
    let link=decodeHtml(m[1]);
    try { const parsed=new URL(link); if(parsed.hostname.includes("duckduckgo.com")&&parsed.searchParams.get("uddg")) link=decodeURIComponent(parsed.searchParams.get("uddg")!); } catch {}
    const title=plainText(m[2]);
    const chunk=html.slice(m.index,Math.min(html.length,m.index+1800));
    const sm=chunk.match(/class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div|td)>/i);
    const url=safePublicUrl(link);
    if(url&&title)out.push({title,snippet:sm?plainText(sm[1]):"",link:url.toString(),position:out.length+1});
  }
  return out;
}
function parseBing(xml: string) {
  const out:any[]=[];
  const re=/<item>([\s\S]*?)<\/item>/gi; let m;
  while((m=re.exec(xml))&&out.length<10){
    const link=m[1].match(/<link>([\s\S]*?)<\/link>/i)?.[1]||"";
    const title=m[1].match(/<title>([\s\S]*?)<\/title>/i)?.[1]||"";
    const desc=m[1].match(/<description>([\s\S]*?)<\/description>/i)?.[1]||"";
    const url=safePublicUrl(decodeHtml(link));
    if(url)out.push({title:plainText(decodeHtml(title)),snippet:plainText(decodeHtml(desc)),link:url.toString(),position:out.length+1});
  }
  return out;
}
async function fetchText(url: URL, accept="text/html") {
  let current=url;
  for(let hop=0;hop<4;hop++){
    const safe=safePublicUrl(current.toString());
    if(!safe)throw new Error("Blocked non-public destination");
    const response=await fetch(safe.toString(),{redirect:"manual",headers:{"User-Agent":"ProspectFlowBot/1.0 (+https://prospectflow-solutions.onrender.com; public business contact discovery)","Accept":accept},signal:AbortSignal.timeout(7000)});
    if([301,302,303,307,308].includes(response.status)){
      const location=response.headers.get("location"); if(!location)break;
      const next=safePublicUrl(location,safe.toString()); if(!next)throw new Error("Blocked unsafe redirect");
      current=next; continue;
    }
    if(!response.ok)throw new Error("Public page returned HTTP "+response.status);
    const length=Number(response.headers.get("content-length")||0);
    if(length>1800000)throw new Error("Public page is too large to inspect");
    const body=await response.text();
    if(body.length>1800000)throw new Error("Public page is too large to inspect");
    return body;
  }
  throw new Error("Too many redirects");
}
const robotsCache=new Map<string,{rules:{allow:boolean,path:string}[],delay:number,blocked:boolean}>();
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
function directoryResult(result:any,url:URL){const title=String(result.title||"").toLowerCase(),aggregatorListing=url.hostname.toLowerCase()==="exa.ai"&&/^\/library\/places?\//i.test(url.pathname);return isDirectoryHost(url.hostname)||aggregatorListing||/top\s*\d+|\b(best|listings?|directory|directories|reviews?|ranked|nearby businesses)\b|\d{1,3}(?:,\d{3})+|\bin\s+[a-z][a-z .'-]{1,30}(?:\s*[|–—-]\s*[\d,]+.*)?$/i.test(title)}
async function robotsPolicy(url:URL){const origin=url.origin,cached=robotsCache.get(origin);if(cached)return cached;let p:{rules:{allow:boolean,path:string}[],delay:number,blocked:boolean}={rules:[],delay:1500,blocked:false};try{await wait(1200);const r=await fetch(origin+"/robots.txt",{redirect:"manual",headers:{"User-Agent":"ProspectFlowBot/1.0 (+https://prospectflow-solutions.onrender.com; public business contact discovery)","Accept":"text/plain"},signal:AbortSignal.timeout(5000)});let body:string|null=null;if([301,302,303,307,308].includes(r.status)){const loc=r.headers.get("location"),next=loc?safePublicUrl(loc,origin+"/robots.txt"):null;if(!next||next.origin!==origin)p.blocked=true;else{const rr=await fetch(next.toString(),{redirect:"manual",headers:{"User-Agent":"ProspectFlowBot/1.0 (+https://prospectflow-solutions.onrender.com; public business contact discovery)","Accept":"text/plain"},signal:AbortSignal.timeout(5000)});if(rr.status>=500||rr.status===401||rr.status===403)p.blocked=true;else if(rr.ok)body=await rr.text()}}else if(r.status>=500||r.status===401||r.status===403)p.blocked=true;else if(r.ok)body=await r.text();if(body!==null){const groups:{agents:string[],rules:{allow:boolean,path:string}[],delay:number}[]=[];let group:{agents:string[],rules:{allow:boolean,path:string}[],delay:number}={agents:[],rules:[],delay:1500},hasRules=false;for(const raw of body.split(/\r?\n/)){const line=raw.split("#")[0].trim();if(!line)continue;const m=line.match(/^([^:]+):\s*(.*)$/);if(!m)continue;const key=m[1].toLowerCase(),value=m[2].trim();if(key==="user-agent"){if(hasRules){groups.push(group);group={agents:[],rules:[],delay:1500};hasRules=false}group.agents.push(value.toLowerCase());continue}if(key==="allow"||key==="disallow"||key==="crawl-delay")hasRules=true;if(key==="disallow"&&value)group.rules.push({allow:false,path:value});if(key==="allow"&&value)group.rules.push({allow:true,path:value});if(key==="crawl-delay"){const n=Number(value);if(Number.isFinite(n)&&n>0)group.delay=Math.min(10000,Math.max(1200,n*1000))}}if(group.agents.length)groups.push(group);const specific=groups.filter(g=>g.agents.some(a=>a==="prospectflowbot"||a.startsWith("prospectflowbot/"))),selected=specific.length?specific:groups.filter(g=>g.agents.includes("*"));for(const g of selected){p.rules.push(...g.rules);p.delay=Math.max(p.delay,g.delay)}}}catch{p.blocked=true}robotsCache.set(origin,p);return p}
function robotsRuleMatches(path:string,rule:string){const end=rule.endsWith("$"),raw=end?rule.slice(0,-1):rule,special=new Set([".","+","?","^","$","{","}","(",")","|","[","]","\\"]),expression=raw.split("*").map(part=>Array.from(part).map(ch=>special.has(ch)?"\\"+ch:ch).join("")).join(".*");try{return new RegExp("^"+expression+(end?"$":"")).test(path)}catch{return false}}
async function fetchPublicPage(url:URL,accept="text/html"){let current=url;for(let hop=0;hop<4;hop++){const safe=safePublicUrl(current.toString());if(!safe)throw new Error("Blocked non-public destination");const p=await robotsPolicy(safe);if(p.blocked)throw new Error("Site robots.txt or access policy prevents crawling");const path=safe.pathname+(safe.search||""),rules=p.rules.filter(x=>robotsRuleMatches(path,x.path)).sort((a,b)=>a.path.length-b.path.length||(a.allow?1:-1));if(rules.length&&!rules[rules.length-1].allow)throw new Error("Site robots.txt disallows this page");await wait(p.delay);const r=await fetch(safe.toString(),{redirect:"manual",headers:{"User-Agent":"ProspectFlowBot/1.0 (+https://prospectflow-solutions.onrender.com; public business contact discovery)","Accept":accept},signal:AbortSignal.timeout(7000)});if([301,302,303,307,308].includes(r.status)){const loc=r.headers.get("location");if(!loc)break;const next=safePublicUrl(loc,safe.toString());if(!next)throw new Error("Blocked unsafe redirect");current=next;continue}if(!r.ok)throw new Error("Public page returned HTTP "+r.status);const len=Number(r.headers.get("content-length")||0);if(len>1800000)throw new Error("Public page is too large to inspect");const body=await r.text();if(body.length>1800000)throw new Error("Public page is too large to inspect");return body}throw new Error("Too many redirects")}
function websiteKey(value:string|null|undefined){if(!value)return "";try{const u=new URL(/^https?:\/\//i.test(value)?value:"https://"+value);return u.hostname.toLowerCase().replace(/^www\./,"")}catch{return ""}}
function directoryAnchorRows(html:string,base:string){const out:any[]=[];const seen=new Set<string>();const re=/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;let m;while((m=re.exec(html))&&out.length<100){const name=plainText(m[2]),url=safePublicUrl(decodeHtml(m[1]),base);if(!url||name.length<3||name.length>140||/^(home|about|contact|login|sign in|register|privacy|terms|next|previous|view all|read more|website|directions|map|menu|photos|reviews|claim this business|write a review)$/i.test(name))continue;const key=url.toString().replace(/\/$/,"");if(seen.has(key))continue;seen.add(key);out.push({name,url,offset:m.index})}return out}
async function extractDirectoryBusinesses(result:any){const start=safePublicUrl(result.link);if(!start)return [];const html=await fetchPublicPage(start),rows=directoryAnchorRows(html,start.toString()),out:any[]=[];const blocked=/facebook|instagram|linkedin|tiktok|youtube|google\.|bing\.|duckduckgo\.|twitter\.com|x\.com/i;for(const row of rows){if(out.length>=10)break;const host=row.url.hostname.toLowerCase();if(isDirectoryHost(host)||blocked.test(host))continue;const snippet=html.slice(Math.max(0,row.offset-650),Math.min(html.length,row.offset+1500)),snippetEmails=[...(snippet.match(emailPattern)||[])].map(cleanEmail).filter(Boolean);if(host!==start.hostname.toLowerCase()){out.push({title:row.name,link:row.url.toString(),profile_url:start.toString(),email:snippetEmails[0]||null,listing_url:start.toString(),snippet:plainText(snippet).slice(0,900),source:"website"});continue}if(row.url.pathname==="/"||row.url.pathname===start.pathname||!/(biz|business|company|listing|profile|place|vendor|store|shop|member|detail)/i.test(row.url.pathname))continue;let profileTitle=row.name,profileEmail=snippetEmails[0]||null,siteUrl:URL|null=null,profileText=plainText(snippet).slice(0,900);try{const profile=await fetchPublicPage(row.url),tm=profile.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)||profile.match(/<title[^>]*>([\s\S]*?)<\/title>/i);if(tm)profileTitle=plainText(tm[1]).replace(/\s*[|–—-]\s*(Yelp|Yellow Pages|Manta|BBB|Directory).*$/i,"").slice(0,180)||row.name;const emails=[...(profile.match(emailPattern)||[])].map(cleanEmail).filter(Boolean);if(emails.length)profileEmail=emails[0];profileText=plainText(profile).slice(0,900);const links=directoryAnchorRows(profile,row.url.toString());siteUrl=links.find(x=>x.url.hostname.toLowerCase()!==start.hostname.toLowerCase()&&!isDirectoryHost(x.url.hostname)&&!blocked.test(x.url.hostname))?.url||null}catch(e){console.warn("Directory profile skipped",row.url.toString(),String(e))}out.push({title:profileTitle||row.name,link:siteUrl?.toString()||null,profile_url:row.url.toString(),email:profileEmail,listing_url:start.toString(),snippet:profileText,source:siteUrl?"website":"directory_business"})}return out}
async function publicSearch(q: string) {
  const encoded=encodeURIComponent(q);
  const collected:any[]=[];
  const providers:string[]=[];
  try {
    const html=await fetchText(new URL("https://html.duckduckgo.com/html/?q="+encoded));
    const found=parseDuck(html); if(found.length){collected.push(...found);providers.push("DuckDuckGo");}
  } catch(e) { console.warn("DuckDuckGo search unavailable",String(e)); }
  try {
    const xml=await fetchText(new URL("https://www.bing.com/search?format=rss&q="+encoded),"application/rss+xml, application/xml, text/xml");
    const found=parseBing(xml); if(found.length){collected.push(...found);providers.push("Bing RSS");}
  } catch(e) { console.warn("Bing public RSS unavailable",String(e)); }
  const unique=new Map<string,any>();
  for(const item of collected)if(!unique.has(item.link))unique.set(item.link,item);
  return {results:[...unique.values()].slice(0,16),provider:providers.length?providers.join(" + "):"free public search sources"};
}
async function paidSearch(q: string, serperKey?: string, braveKey?: string) {
  if(serperKey){
    const r=await fetch("https://google.serper.dev/search",{method:"POST",headers:{"X-API-KEY":serperKey,"Content-Type":"application/json"},body:JSON.stringify({q,num:10}),signal:AbortSignal.timeout(8000)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(d.message||d.error||"Serper request failed");
    return (d.organic||[]).map((x:any)=>({title:x.title||"",snippet:x.snippet||"",link:x.link||"",position:x.position||0}));
  }
  if(braveKey){
    const r=await fetch("https://api.search.brave.com/res/v1/web/search?q="+encodeURIComponent(q)+"&count=10",{headers:{"X-Subscription-Token":braveKey,"Accept":"application/json"},signal:AbortSignal.timeout(8000)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(d.message||"Brave Search request failed");
    return (d.web?.results||[]).map((x:any)=>({title:x.title||"",snippet:x.description||"",link:x.url||"",position:0}));
  }
  return [];
}
async function searchWeb(q: string, serperKey?: string, braveKey?: string) {
  const free=await publicSearch(q);
  if(free.results.length)return {...free,results:free.results};
  const paid=await paidSearch(q,serperKey,braveKey);
  return {results:paid,provider:paid.length?(serperKey?"Serper backup":"Brave backup"):"public sources returned no results"};
}
function contactPageLinks(html:string,base:string,host:string){const out:string[]=[],re=/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;let m;while((m=re.exec(html))&&out.length<4){const u=safePublicUrl(decodeHtml(m[1]),base);if(!u||u.hostname.toLowerCase()!==host)continue;if(/contact|about|team|impressum|support|reach-us/i.test(u.pathname+" "+u.search+" "+plainText(m[2])))if(!out.includes(u.toString()))out.push(u.toString())}return out}
async function inspectWebsite(result:any){const start=safePublicUrl(result.link);if(!start)return {emails:[],website:null,title:result.title||"",description:result.snippet||""};const host=start.hostname.toLowerCase();if(/(^|\.)((instagram|facebook|tiktok|linkedin|x)\.com)$/.test(host))return {emails:[],website:null,title:result.title||"",description:result.snippet||""};const pages=[start.toString()],seen=new Set<string>(),emails=new Set<string>();let title=result.title||"",description=result.snippet||"";while(pages.length&&seen.size<3){const pageUrl=pages.shift()!;if(seen.has(pageUrl))continue;seen.add(pageUrl);try{const html=await fetchPublicPage(new URL(pageUrl)),text=plainText(html);[...(html+" "+text).match(emailPattern)||[]].map(cleanEmail).filter(Boolean).forEach(e=>emails.add(e));const t=html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];if(t)title=plainText(t).slice(0,240);if(text.length>60)description=text.slice(0,1200);if(seen.size===1){for(const link of contactPageLinks(html,pageUrl,host)){pages.push(link);if(pages.length>=2)break}}}catch(e){console.warn("Public website fetch skipped",pageUrl,String(e))}}return {emails:[...emails].slice(0,5),website:start.origin,title,description}}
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
    const appMeta = (user.app_metadata || {}) as Record<string, any>;
    const lifetime = String(user.email || "").toLowerCase() === "bahdboidancer@gmail.com"
      && appMeta.lifetime_access === true
      && appMeta.access_grant === "complimentary_lifetime";
    if (!lifetime) {
      const {data:subscriptions,error:subError} = await db.from("subscriptions").select("id,status,ends_at").eq("user_id",user.id).eq("status","active").order("created_at",{ascending:false}).limit(5);
      if (subError) throw subError;
      const active = (subscriptions||[]).some((s:any)=>!s.ends_at || new Date(s.ends_at).getTime()>Date.now());
      if (!active) return json({error:"An active ProspectFlow subscription is required to run Lead Finder."},403);
    }
     const {data:rateAllowed,error:rateError}=await db.rpc("pf_take_user_rate_slot",{p_user_id:user.id,p_action:"lead_finder",p_limit:5,p_window_seconds:60});
     if(rateError)throw rateError;
     if(!rateAllowed)return json({error:"Please wait before starting another lead search."},429);
     const {data:dailyRows,error:dailyError}=await db.rpc("pf_reserve_daily_search",{p_user_id:user.id,p_daily_limit:100});
     if(dailyError)throw dailyError;
     if(!dailyRows?.[0]?.allowed)return json({error:"You have reached today's Lead Finder search limit. Try again tomorrow."},429);

    const input = await req.json();
    const niche = String(input.niche||"").trim().slice(0,100);
    const location = String(input.location||"").trim().slice(0,100);
    const targetType = ["businesses","creators","professionals","both"].includes(input.target_type) ? input.target_type : "businesses";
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
    // Free public search is attempted first. Provider API keys are optional backups.

    const queryList = queriesFor(niche,location,keywords,sources,targetType).slice(0,4);
    const batches = await Promise.all(queryList.map(async item => ({...item,...await searchWeb(item.q,serperKey,braveKey)})));
    const rawCandidates:any[]=[];let directoriesExpanded=0,directoryPagesSkipped=0;
    for(const batch of batches)for(const result of batch.results){if(rawCandidates.length>=12)break;if(!result.link)continue;const url=safePublicUrl(result.link);if(!url)continue;if(directoryResult(result,url)){directoryPagesSkipped++;try{for(const biz of await extractDirectoryBusinesses(result)){if(rawCandidates.length>=12)break;if(!biz.title)continue;directoriesExpanded++;rawCandidates.push({title:biz.title,link:biz.link||null,profile_url:biz.profile_url||null,source_url:biz.link||biz.profile_url||null,email:biz.email||null,snippet:biz.snippet||result.snippet||"",listing_url:biz.listing_url||result.link,query:batch.q,search_source:"directory_extracted",search_provider:batch.provider,source:biz.source||(biz.link?"website":"directory_business")})}}catch(e){console.warn("Directory expansion skipped",result.link,String(e))}continue}rawCandidates.push({title:result.title||url.hostname,link:result.link,email:[...(String(result.title||"")+" "+String(result.snippet||"")).match(emailPattern)||[]].map(cleanEmail).find(Boolean)||null,snippet:result.snippet||"",listing_url:result.link,source_url:result.link,query:batch.q,search_source:batch.source,search_provider:batch.provider,source:sourceFor(result.link)})}
    const byKey=new Map<string,any>();
    for(const result of rawCandidates){const url=result.link?safePublicUrl(result.link):null,source=result.source||"website";const page=source==="website"&&url?await inspectWebsite({link:url.toString(),title:result.title,snippet:result.snippet}):{emails:[],website:null,title:result.title,description:result.snippet};const email=[result.email,...page.emails].filter(Boolean).map(cleanEmail).find(Boolean)||null;const website=source==="website"&&url?page.website||url.origin:null;const businessName=String(page.title||result.title||"").trim().slice(0,240);const item={user_id:user.id,search_id:search.id,source,source_url:result.source_url||result.link||result.profile_url||result.listing_url,business_name:businessName,email,website,industry:niche,location:location||null,description:String(page.description||result.snippet||"Public result.").slice(0,1200),email_status:email?"published":"unavailable",confidence:email?0.88:website?0.72:0.35,raw_result:{title:result.title,snippet:result.snippet,link:result.link,profile_url:result.profile_url||null,query:result.query,search_source:result.search_source,search_provider:result.search_provider,discovery_method:result.search_source==="directory_extracted"?"directory_page_expansion_and_business_site_crawl":"public_search_and_business_site_crawl",listing_url:result.listing_url}};if(!item.business_name)continue;const key=websiteKey(item.website)||(email?"email:"+email:"name:"+item.business_name.toLowerCase()+"|"+String(location||"").toLowerCase());if(!byKey.has(key))byKey.set(key,item)}
    const enriched=[...byKey.values()].slice(0,18);
    for (const batch of batches) for (const result of batch.results) {
      const item=[...byKey.values()].find(x=>x.source_url===result.link);
      if(item)item.raw_result.search_provider=batch.provider;
    }
    const candidates = enriched;
    const {data:existing,error:existingError}=await db.from("discovered_leads").select("email,website,business_name,location").eq("user_id",user.id).limit(5000);if(existingError)throw existingError;
    const existingWebsites=new Set((existing||[]).map((x:any)=>websiteKey(x.website)).filter(Boolean)),existingEmails=new Set((existing||[]).filter((x:any)=>!websiteKey(x.website)).map((x:any)=>String(x.email||"").toLowerCase()).filter(Boolean)),existingNames=new Set((existing||[]).filter((x:any)=>!websiteKey(x.website)&&!x.email).map((x:any)=>String(x.business_name||"").toLowerCase().trim()+"|"+String(x.location||"").toLowerCase().trim()));
    const fresh:any[]=[];for(const item of enriched){const domain=websiteKey(item.website),email=String(item.email||"").toLowerCase(),nameKey=String(item.business_name||"").toLowerCase().trim()+"|"+String(item.location||"").toLowerCase().trim();const duplicate=domain?existingWebsites.has(domain):email?existingEmails.has(email):existingNames.has(nameKey);if(duplicate)continue;fresh.push(item);if(domain)existingWebsites.add(domain);else if(email)existingEmails.add(email);else existingNames.add(nameKey);if(fresh.length>=60)break}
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
      total_found:enriched.length,
      saved_count:saved.length,
      duplicates_skipped:enriched.length-fresh.length,directory_pages_skipped:directoryPagesSkipped,directory_businesses_expanded:directoriesExpanded,
      note:"Lead discovery uses free public web search sources first, then visits publicly accessible business websites and contact pages. Emails are collected only when explicitly published; none are guessed. Social platforms may block automated access, so indexed profile links are provided for manual review. Paid search providers are optional backups."
    });
  } catch (error) {
    console.error("lead-finder error",error);
    return json({error:error instanceof Error?error.message:"Lead search failed."},500);
  }
});