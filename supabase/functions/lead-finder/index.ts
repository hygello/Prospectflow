import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const APP_ORIGIN=(Deno.env.get("APP_ORIGIN")||"").replace(/\/+$/,"");
const cors = {
  "Access-Control-Allow-Origin": APP_ORIGIN,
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
  "www.tiktok.com":"tiktok",
  "linkedin.com":"linkedin",
  "www.linkedin.com":"linkedin",
  "pinterest.com":"pinterest",
  "www.pinterest.com":"pinterest",
  "reddit.com":"reddit",
  "www.reddit.com":"reddit",
  "quora.com":"quora",
  "www.quora.com":"quora",
  "youtube.com":"youtube",
  "www.youtube.com":"youtube",
  "youtu.be":"youtube",
  "x.com":"x",
  "twitter.com":"x"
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
function cleanPhone(value: unknown): string | null {
  const phone=String(value||"").trim();
  const digits=phone.replace(/\D/g,"");
  return digits.length>=7&&digits.length<=15?phone:null;
}
function queriesFor(niche: string, location: string, keywords: string[], sources: string[], targetType: string) {
  const target = targetType === "creators" ? "creator OR influencer OR content creator" : targetType === "professionals" ? "professional OR consultant OR specialist OR practitioner" : targetType === "both" ? "business OR creator OR professional" : "business OR company OR agency";
  const terms = keywords.join(" ");
  const base = [niche, location, terms, target, "public contact email"].filter(Boolean).join(" ");
  const queries = [{q:base, source:"web"}];
  const social = [
    ["instagram", "site:instagram.com"],
    ["facebook", "site:facebook.com"],
    ["tiktok", "site:tiktok.com"],
    ["pinterest", "site:pinterest.com"],
    ["reddit", "site:reddit.com"],
    ["quora", "site:quora.com"],
    ["linkedin", "site:linkedin.com/company OR site:linkedin.com/in"],
    ["youtube", "site:youtube.com"],
    ["x", "site:x.com OR site:twitter.com"]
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
const robotsCache=new Map<string,{rules:{allow:boolean,path:string}[],delay:number,blocked:boolean}>();
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
function directoryResult(result:any,url:URL){const title=String(result.title||"").toLowerCase(),aggregatorListing=url.hostname.toLowerCase()==="exa.ai"&&/^\/library\/places?\//i.test(url.pathname);return isDirectoryHost(url.hostname)||aggregatorListing||/top\s*\d+|\b(best|listings?|directory|directories|reviews?|ranked|nearby businesses)\b|\d{1,3}(?:,\d{3})+|\bin\s+[a-z][a-z .'-]{1,30}(?:\s*[|–—-]\s*[\d,]+.*)?$/i.test(title)}
async function robotsPolicy(url:URL){const origin=url.origin,cached=robotsCache.get(origin);if(cached)return cached;let p:{rules:{allow:boolean,path:string}[],delay:number,blocked:boolean}={rules:[],delay:1500,blocked:false};try{const r=await fetch(origin+"/robots.txt",{redirect:"manual",headers:{"User-Agent":"ProspectFlowBot/1.0 (+"+APP_ORIGIN+"; public business contact discovery)","Accept":"text/plain"},signal:AbortSignal.timeout(5000)});let body:string|null=null;if([301,302,303,307,308].includes(r.status)){const loc=r.headers.get("location"),next=loc?safePublicUrl(loc,origin+"/robots.txt"):null;if(!next||next.origin!==origin)p.blocked=true;else{const rr=await fetch(next.toString(),{redirect:"manual",headers:{"User-Agent":"ProspectFlowBot/1.0 (+"+APP_ORIGIN+"; public business contact discovery)","Accept":"text/plain"},signal:AbortSignal.timeout(5000)});if(rr.status>=500||rr.status===401||rr.status===403)p.blocked=true;else if(rr.ok)body=await rr.text()}}else if(r.status>=500||r.status===401||r.status===403)p.blocked=true;else if(r.ok)body=await r.text();if(body!==null){const groups:{agents:string[],rules:{allow:boolean,path:string}[],delay:number}[]=[];let group:{agents:string[],rules:{allow:boolean,path:string}[],delay:number}={agents:[],rules:[],delay:1500},hasRules=false;for(const raw of body.split(/\r?\n/)){const line=raw.split("#")[0].trim();if(!line)continue;const m=line.match(/^([^:]+):\s*(.*)$/);if(!m)continue;const key=m[1].toLowerCase(),value=m[2].trim();if(key==="user-agent"){if(hasRules){groups.push(group);group={agents:[],rules:[],delay:1500};hasRules=false}group.agents.push(value.toLowerCase());continue}if(key==="allow"||key==="disallow"||key==="crawl-delay")hasRules=true;if(key==="disallow"&&value)group.rules.push({allow:false,path:value});if(key==="allow"&&value)group.rules.push({allow:true,path:value});if(key==="crawl-delay"){const n=Number(value);if(Number.isFinite(n)&&n>0)group.delay=Math.min(10000,Math.max(1200,n*1000))}}if(group.agents.length)groups.push(group);const specific=groups.filter(g=>g.agents.some(a=>a==="prospectflowbot"||a.startsWith("prospectflowbot/"))),selected=specific.length?specific:groups.filter(g=>g.agents.includes("*"));for(const g of selected){p.rules.push(...g.rules);p.delay=Math.max(p.delay,g.delay)}}}catch{p.blocked=true}robotsCache.set(origin,p);return p}
function robotsRuleMatches(path:string,rule:string){const end=rule.endsWith("$"),raw=end?rule.slice(0,-1):rule,special=new Set([".","+","?","^","$","{","}","(",")","|","[","]","\\"]),expression=raw.split("*").map(part=>Array.from(part).map(ch=>special.has(ch)?"\\"+ch:ch).join("")).join(".*");try{return new RegExp("^"+expression+(end?"$":"")).test(path)}catch{return false}}
async function fetchPublicPage(url:URL,accept="text/html"){let current=url;for(let hop=0;hop<4;hop++){const safe=safePublicUrl(current.toString());if(!safe)throw new Error("Blocked non-public destination");const p=await robotsPolicy(safe);if(p.blocked)throw new Error("Site robots.txt or access policy prevents crawling");const path=safe.pathname+(safe.search||""),rules=p.rules.filter(x=>robotsRuleMatches(path,x.path)).sort((a,b)=>a.path.length-b.path.length||(a.allow?1:-1));if(rules.length&&!rules[rules.length-1].allow)throw new Error("Site robots.txt disallows this page");await wait(p.delay);const r=await fetch(safe.toString(),{redirect:"manual",headers:{"User-Agent":"ProspectFlowBot/1.0 (+"+APP_ORIGIN+"; public business contact discovery)","Accept":accept},signal:AbortSignal.timeout(7000)});if([301,302,303,307,308].includes(r.status)){const loc=r.headers.get("location");if(!loc)break;const next=safePublicUrl(loc,safe.toString());if(!next)throw new Error("Blocked unsafe redirect");current=next;continue}if(!r.ok)throw new Error("Public page returned HTTP "+r.status);const len=Number(r.headers.get("content-length")||0);if(len>1800000)throw new Error("Public page is too large to inspect");const body=await r.text();if(body.length>1800000)throw new Error("Public page is too large to inspect");return body}throw new Error("Too many redirects")}
function websiteKey(value:string|null|undefined){if(!value)return "";try{const u=new URL(/^https?:\/\//i.test(value)?value:"https://"+value);return u.hostname.toLowerCase().replace(/^www\./,"")}catch{return ""}}
function directoryAnchorRows(html:string,base:string){const out:any[]=[];const seen=new Set<string>();const re=/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;let m;while((m=re.exec(html))&&out.length<100){const name=plainText(m[2]),url=safePublicUrl(decodeHtml(m[1]),base);if(!url||name.length<3||name.length>140||/^(home|about|contact|login|sign in|register|privacy|terms|next|previous|view all|read more|website|directions|map|menu|photos|reviews|claim this business|write a review)$/i.test(name))continue;const key=url.toString().replace(/\/$/,"");if(seen.has(key))continue;seen.add(key);out.push({name,url,offset:m.index})}return out}
async function extractDirectoryBusinesses(result:any){const start=safePublicUrl(result.link);if(!start)return [];const html=await fetchPublicPage(start),rows=directoryAnchorRows(html,start.toString()),out:any[]=[];const blocked=/facebook|instagram|linkedin|tiktok|youtube|google\.|twitter\.com|x\.com/i;for(const row of rows){if(out.length>=20)break;const host=row.url.hostname.toLowerCase();if(isDirectoryHost(host)||blocked.test(host))continue;const snippet=html.slice(Math.max(0,row.offset-650),Math.min(html.length,row.offset+1500)),snippetEmails=[...(snippet.match(emailPattern)||[])].map(cleanEmail).filter(Boolean);if(host!==start.hostname.toLowerCase()){out.push({title:row.name,link:row.url.toString(),profile_url:start.toString(),email:snippetEmails[0]||null,listing_url:start.toString(),snippet:plainText(snippet).slice(0,900),source:"website"});continue}if(row.url.pathname==="/"||row.url.pathname===start.pathname||!/(biz|business|company|listing|profile|place|vendor|store|shop|member|detail)/i.test(row.url.pathname))continue;let profileTitle=row.name,profileEmail=snippetEmails[0]||null,siteUrl:URL|null=null,profileText=plainText(snippet).slice(0,900);try{const profile=await fetchPublicPage(row.url),tm=profile.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)||profile.match(/<title[^>]*>([\s\S]*?)<\/title>/i);if(tm)profileTitle=plainText(tm[1]).replace(/\s*[|–—-]\s*(Yelp|Yellow Pages|Manta|BBB|Directory).*$/i,"").slice(0,180)||row.name;const emails=[...(profile.match(emailPattern)||[])].map(cleanEmail).filter(Boolean);if(emails.length)profileEmail=emails[0];profileText=plainText(profile).slice(0,900);const links=directoryAnchorRows(profile,row.url.toString());siteUrl=links.find(x=>x.url.hostname.toLowerCase()!==start.hostname.toLowerCase()&&!isDirectoryHost(x.url.hostname)&&!blocked.test(x.url.hostname))?.url||null}catch(e){console.warn("Directory profile skipped",row.url.toString(),String(e))}out.push({title:profileTitle||row.name,link:siteUrl?.toString()||null,profile_url:row.url.toString(),email:profileEmail,listing_url:start.toString(),snippet:profileText,source:siteUrl?"website":"directory_business"})}return out}
async function pfV87Plan(niche,location,targetType,keywords,sources,deep){
 const globalSearch=pfV87IsGlobalLocation(location);
 const system="Return JSON only: {queries:[{q,source}]}. Plan 4-8 precise public-web searches for real businesses, professionals or creators. "+(globalSearch?"This is a worldwide search: do not require a city or country, and search manufacturers and companies across all countries.":"Include the exact location in quotes in every query.")+" Respect target type and selected sources. For manufacturing niches, prioritize actual manufacturers, factories, OEM/ODM producers, assembly plants and component makers; exclude retailers and repair shops. Never invent facts or contacts. Exclude adult content. Do not search job boards, job listings, vacancies, recruitment pages or hiring results. Never use site:indeed.com, site:glassdoor.com, site:monster.com or LinkedIn /jobs pages. If LinkedIn is selected, search only company pages or public professional profiles, not jobs.";
 const payload={niche,location,target_type:targetType,keywords,selected_sources:sources,deep_search:deep};
 const keyNames=["GEMINI_API_KEY","GOOGLE_GEMINI_API_KEY","GOOGLE_API_KEY","GEMINI_KEY","GEMINI_API"];
 const gemEntry=keyNames.map(name=>({name,value:Deno.env.get(name)?.trim()||""})).find(x=>x.value);
 const groqEntry=["GROQ_API_KEY","GROQ_API_TOKEN"].map(name=>({name,value:Deno.env.get(name)?.trim()||""})).find(x=>x.value);
 const gem=gemEntry?.value, key=groqEntry?.value;
 const diag:any={gemini_key_present:!!gem,gemini_key_source:gemEntry?.name||null,groq_key_present:!!key,groq_key_source:groqEntry?.name||null,gemini_models_http_status:null,gemini_available_flash_models:[],gemini_selected_model:null,gemini_generate_http_status:null,gemini_google_error_status:null,gemini_google_error_message:null,gemini_elapsed_ms:null};
 try{
  let content="",provider="",geminiError="",groqError="";
  if(gem){
   const started=Date.now();
   try{
    const listResponse=await fetch("https://generativelanguage.googleapis.com/v1beta/models?key="+encodeURIComponent(gem),{headers:{"Accept":"application/json"},signal:AbortSignal.timeout(8000)});
    const listData=await listResponse.json().catch(()=>({}));
    diag.gemini_models_http_status=listResponse.status;
    if(!listResponse.ok)throw new Error(listData.error?.message||("Gemini model-list HTTP "+listResponse.status));
    const available=(listData.models||[]).filter((m:any)=>Array.isArray(m.supportedGenerationMethods)&&m.supportedGenerationMethods.includes("generateContent")).map((m:any)=>String(m.name||"").replace(/^models\//,""));
    const flash=available.filter((name:string)=>/flash/i.test(name)&&!/audio|image|embedding/i.test(name));
    diag.gemini_available_flash_models=flash.slice(0,20);
    const preferred=["gemini-3.5-flash-lite","gemini-2.5-flash-lite","gemini-3.1-flash-lite","gemini-flash-lite-latest","gemini-3.5-flash","gemini-2.5-flash"];
    const candidates=[...preferred.filter(name=>flash.includes(name)),...flash.filter((name:string)=>!preferred.includes(name))];
    if(!candidates.length)throw new Error("Gemini key authenticated, but Google returned no Flash model with generateContent support. Available models: "+available.slice(0,12).join(", "));
    const attempts:any[]=[];let lastGeminiError="";
    for(const model of candidates.slice(0,6)){
      diag.gemini_selected_model=model;
      try{
        const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model)+":generateContent?key="+encodeURIComponent(gem),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({systemInstruction:{parts:[{text:system}]},contents:[{parts:[{text:JSON.stringify(payload)}]}],generationConfig:{temperature:0.15,responseMimeType:"application/json"}}),signal:AbortSignal.timeout(10000)});
        const data=await response.json().catch(()=>({}));
        attempts.push({model,http_status:response.status,error_status:data.error?.status||null});
        diag.gemini_generate_http_status=response.status;
        if(!response.ok){
          lastGeminiError=data.error?.message||("Gemini generateContent HTTP "+response.status);
          diag.gemini_google_error_status=data.error?.status||null;
          diag.gemini_google_error_message=lastGeminiError;
          if(response.status===404||response.status===408||response.status===429||response.status>=500||data.error?.status==="UNAVAILABLE"||data.error?.status==="RESOURCE_EXHAUSTED"||/no longer available|not found|not supported|temporarily unavailable|high demand/i.test(lastGeminiError))continue;
          throw new Error(lastGeminiError);
        }
        const candidateText=data.candidates?.[0]?.content?.parts?.map((p:any)=>p.text||"").join("")||"";
        if(!candidateText)throw new Error("Gemini returned HTTP 200 but no candidate text. finishReason="+String(data.candidates?.[0]?.finishReason||"unknown"));
        content=candidateText;provider="gemini";diag.gemini_selected_model=model;break;
      }catch(modelError){
        lastGeminiError=String((modelError as any)?.message||modelError);
        if(!/404|408|429|5\d\d|UNAVAILABLE|RESOURCE_EXHAUSTED|temporarily unavailable|high demand|timed out|timeout|network|fetch failed|connection reset|aborted|no longer available|not found|not supported/i.test(lastGeminiError))throw modelError;
      }
    }
    diag.gemini_model_attempts=attempts;
    if(!content)throw new Error(lastGeminiError||"No listed Gemini Flash model accepted generateContent.");
   }catch(e){geminiError=String((e as any)?.message||e);diag.gemini_error=geminiError}
   finally{diag.gemini_elapsed_ms=Date.now()-started}
  }else{geminiError="GEMINI_KEY_NOT_VISIBLE_IN_EDGE_FUNCTION_ENVIRONMENT";diag.gemini_error=geminiError}
  if(!content&&key){
   try{
    const r=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({model:"llama-3.3-70b-versatile",temperature:0.15,max_tokens:900,response_format:{type:"json_object"},messages:[{role:"system",content:system},{role:"user",content:JSON.stringify(payload)}]}),signal:AbortSignal.timeout(10000)});
    const d=await r.json().catch(()=>({}));
    diag.groq_http_status=r.status;
    if(!r.ok)throw new Error(d.error?.message||("Groq HTTP "+r.status));
    content=d.choices?.[0]?.message?.content||"";
    if(!content)throw new Error("Groq returned empty content");
    provider="groq";
   }catch(e){groqError=String((e as any)?.message||e);diag.groq_error=groqError}
  }else if(!content&&!key){groqError="GROQ_KEY_NOT_VISIBLE_IN_EDGE_FUNCTION_ENVIRONMENT"}
  if(!content)throw new Error([geminiError&&("Gemini: "+geminiError),groqError&&("Groq: "+groqError)].filter(Boolean).join(" | ")||"AI planner returned no content");
  const parsed=JSON.parse(content.trim()),queries=(Array.isArray(parsed.queries)?parsed.queries:[]).map((x:any)=>({q:String(x.q||"").trim().slice(0,400),source:String(x.source||"web")})).filter((x:any)=>x.q).slice(0,deep?8:6).map((x:any)=>({...x,q:x.q+" -porn -xxx -escort -adult"}));
  if(queries.length>=3)return {queries,provider,fallback:false,provider_diagnostics:diag,provider_errors:{gemini:geminiError||null,groq:groqError||null}};
  throw new Error("AI planner returned too few queries");
 }catch(e){
  return {queries:queriesFor(niche,location,keywords,sources,targetType).slice(0,deep?8:6).map(x=>({...x,q:x.q+' "'+location.replace(/["']/g," ")+'"'})),provider:"deterministic_fallback",fallback:true,error:String((e as any)?.message||e),provider_diagnostics:diag};
 }
}
function pfV87NicheTerms(niche:string):string[]{
 const n=String(niche||"").toLowerCase();
 const groups:[RegExp,string[]][]=[
  [/dent|dental|orthodont|endodont|periodont|odont/,["dentist","dentists","dental","dentistry","orthodont","endodont","periodont","oral health"]],
  [/yoga/,["yoga studio","yoga studios","yoga class","yoga classes","yoga instructor","yoga teacher","yoga centre","yoga center","yoga school","yoga therapy","yoga retreat"]],
  [/gym|fitness|workout/,["gym","fitness center","fitness centre","fitness club","personal trainer","fitness studio","workout classes"]],
  [/dance/,["dance studio","dance school","dance classes","dance academy","dance instructor"]],
  [/spa|massage/,["spa","massage therapy","massage therapist","wellness centre","wellness center"]],
  [/pharmac|chemist/,["pharmacy","pharmacist","pharmaceutical","chemist","drugstore"]],
  [/lawyer|legal|attorney|solicitor|barrister/,["lawyer","law firm","attorney","solicitor","barrister","legal services","legal practice"]],
  [/web developer|web development|software|it services|technology company|app developer/,["web developer","web development","software company","software developer","IT services","computer services","technology company","app development"]],
  [/accountant|accounting|tax adviser|tax advisor/,["accountant","accounting firm","tax adviser","tax advisor","bookkeeping"]],
  [/auto repair|mechanic|car repair|automotive/,["car repair","auto repair","mechanic","garage","automotive service"]],
  [/veterinar|vet clinic|animal hospital/,["veterinary","vet clinic","animal hospital","veterinarian"]],
  [/optician|optomet|eye clinic/,["optician","optometrist","optical shop","eye clinic"]],
  [/restaurant|eatery|food/,["restaurant","eatery","cafe","food"]],
  [/hotel|lodg|guest house/,["hotel","guest house","lodge","accommodation"]],
  [/salon|barber|beauty/,["salon","barber","beauty","hair"]],
  [/school|education|college/,["school","academy","college","education"]],
  [/real estate|realtor|property/,["real estate","realtor","property","estate agent"]],
  [/clinic|hospital|medical|doctor/,["clinic","hospital","medical","doctor","healthcare"]]
 ];
 if(/computer hardware|computer manufacturer|laptop manufacturer|pc manufacturer|electronics manufacturing|semiconductor|motherboard|computer assembly/.test(n))return ["computer manufacturer","computer manufacturing","hardware manufacturer","electronics manufacturer","computer hardware","laptop","desktop pc","motherboard","processor","semiconductor","oem","odm","factory","manufacturing","assembler"];
 const found=groups.find(([re])=>re.test(n));if(found)return found[1];
 return n.split(/[^a-z0-9]+/).filter(x=>x.length>2).flatMap(x=>[x,x.endsWith("s")?x.slice(0,-1):x]);
}
function pfV87MatchesNiche(result:any,niche:string):boolean{
 const evidence=[result?.title,result?.snippet,result?.description,result?.business_name,result?.link,result?.website].filter(Boolean).join(" ").toLowerCase();
 return pfV87NicheTerms(niche).some(term=>evidence.includes(term)) || (/yoga/i.test(niche)&&/\byoga\b/i.test(evidence));
}
function pfV87IsEditorialOrMedia(result:any):boolean{
 const title=String(result?.title||"").toLowerCase(),snippet=String(result?.snippet||"").toLowerCase(),description=String(result?.description||"").toLowerCase(),raw=String(result?.link||"").toLowerCase();
 const text=[title,snippet,description].join(" ");
 let host="",path="";try{const u=new URL(raw);host=u.hostname.toLowerCase();path=u.pathname.toLowerCase()}catch{}
 if(host==="youtube.com"||host.endsWith(".youtube.com")||host==="youtu.be")return true;
 // LinkedIn Pulse articles and post/feed URLs are content, not company lead records.
 if((host==="linkedin.com"||host.endsWith(".linkedin.com"))&&path.split("/").some(part=>["pulse","posts","feed","learning","events","news"].includes(part)))return true;
 if(/(^|\.)(stylist\.co\.uk|allure\.com|vogue\.com|elle\.com|glamour\.com|cosmopolitan\.com|harpersbazaar\.com|byrdie\.com|refinery29\.com)$/.test(host))return true;
 if(path.split("/").some(part=>["blog","blogs","article","articles","news","press","video","videos","watch","playlist","magazine","journal","resources","insights"].includes(part)))return true;
 return /\b(what is|was ist|how to|wie (?:du|man)|guide|tips|for beginners|beginner'?s guide|anfänger|erklärt|explained|benefits of|meaning of|definition of|history of|workout video|youtube|news|blog|article|review of|top \d+|best \d+|press release|white paper|case study|research paper|market report|industry report|influencer marketing report|consumer report|trend report|benchmark report|annual report|published by|written by|author:|editorial team)\b/i.test(text);
}
function pfV87IsSocialProfile(value:string):boolean{
 let host="";try{host=new URL(value).hostname.toLowerCase().replace(/^www\./,"")}catch{return false}
 return /(^|\.)(instagram\.com|facebook\.com|tiktok\.com|linkedin\.com|pinterest\.com|reddit\.com|quora\.com|youtube\.com|youtu\.be|x\.com|twitter\.com)$/.test(host);
}
function pfV87IsGlobalLocation(location:string):boolean{return /^(worldwide|global|globally|the world|world|around the world|anywhere)$/i.test(String(location||"").trim());}
function pfV87LocationEvidence(result:any,location:string):boolean{
 if(pfV87IsGlobalLocation(location))return true;
 if(["openstreetmap","overture_maps"].includes(String(result?.source||"").toLowerCase()))return true;
 const evidence=[result?.title,result?.snippet,result?.description,result?.business_name,result?.link,result?.website,result?.location].filter(Boolean).join(" ").toLowerCase();
 const parts=String(location||"").split(",").map(x=>x.trim().toLowerCase()).filter(x=>x.length>=3);
 if(!parts.length)return true;
 if(parts.some(part=>evidence.includes(part)))return true;
 let host="";try{host=new URL(result?.website||result?.link).hostname.toLowerCase()}catch{}
 if(host.endsWith(".hk")&&/hong kong/i.test(location))return true;
 return false;
}
function pfV87IsGenericBusinessName(name:string,niche:string):boolean{
 const value=String(name||"").toLowerCase().replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();
 const category=String(niche||"").toLowerCase().replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();
 if(!value)return true;
 if(value===category||value===category.replace(/s$/,""))return true;
 return /^(yoga|yoga studio|yoga classes|yoga school|fitness|fitness studio|gym|dance|dance studio|spa|massage|dentist|dentistry|dental clinic|clinic|medical clinic|restaurant|cafe|hotel|school|academy|salon|barber|beauty salon|real estate|law firm|accounting)$/i.test(value);
}
function pfV87BusinessEvidence(niche:string,result:any,businessName:string,page:any):boolean{
 if(["openstreetmap","overture_maps","wikidata","keelead_github"].includes(String(result?.source||"").toLowerCase()))return true;
 const text=[businessName,result?.title,result?.snippet,result?.description,page?.description].filter(Boolean).join(" ").toLowerCase();
 const n=String(niche||"").toLowerCase();
 if(/computer hardware|computer manufacturer|laptop manufacturer|pc manufacturer|electronics manufacturing|semiconductor|motherboard|computer assembly/.test(n))return /\b(manufacturer|manufacturing|factory|factories|oem|odm|assembler|assembly|production|plant|electronics|semiconductor|computer hardware|computer systems|laptop|motherboard|processor|graphics card)\b/i.test(text);
 if(/yoga/.test(n))return /\byoga\b.{0,45}\b(studio|studios|class|classes|instructor|teacher|centre|center|school|therapy|retreat|workshop)s?\b|\b(studio|studios|class|classes|instructor|teacher|centre|center|school|therapy|retreat|workshop)s?\b.{0,45}\byoga\b/i.test(text);
 if(/dent|dental|orthodont/.test(n))return /\b(dentist|dentistry|dental clinic|dental practice|orthodont|endodont|periodont)\b/i.test(text);
 if(/gym|fitness|workout/.test(n))return /\b(gym|fitness (?:center|centre|club|studio)|personal trainer|training studio)\b/i.test(text);
 if(/salon|barber|beauty/.test(n))return /\b(salon|barber|beauty (?:salon|clinic|studio)|hairdresser|hair studio)\b/i.test(text);
 if(/school|education|college/.test(n))return /\b(school|academy|college|university|training institute)\b/i.test(text);
 if(/restaurant|cafe|food/.test(n))return /\b(restaurant|cafe|eatery|food service|dining)\b/i.test(text);
 if(/hotel|lodg|guest house/.test(n))return /\b(hotel|lodge|guest house|resort|accommodation)\b/i.test(text);
 return pfV87MatchesNiche({title:businessName+" "+text},niche)&&/\b(book|booking|appointment|classes|services|service|studio|centre|center|clinic|school|agency|company|firm|shop|store|office|contact|locations?)\b/i.test(text);
}
async function pfV87Osm(location,niche=""){
 const results=[];let bounds:any=null;
 try{
  const g=await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q="+encodeURIComponent(location),{headers:{"User-Agent":"ProspectFlowLeadFinder/1.0 contact: bahdboidancer@gmail.com"},signal:AbortSignal.timeout(9000)});
  const geo=await g.json();if(!Array.isArray(geo)||!geo[0])return {results,error:"Location geocoding returned no match"};
  const lat=Number(geo[0].lat),lon=Number(geo[0].lon),n=String(niche||"").toLowerCase();
  const rawBox=Array.isArray(geo[0].boundingbox)?geo[0].boundingbox.map(Number):[];
  if(rawBox.length===4&&rawBox.every(Number.isFinite)){
   const [south,north,west,east]=rawBox;
   bounds=(-180<=west&&west<east&&east<=180&&-90<=south&&south<north&&north<=90)?[west,south,east,north]:null;
  }
  if(!bounds){const span=0.25;bounds=[Math.max(-180,lon-span),Math.max(-90,lat-span),Math.min(180,lon+span),Math.min(90,lat+span)];}
  let selectors='node["name"]["shop"](around:25000,'+lat+','+lon+');way["name"]["shop"](around:25000,'+lat+','+lon+');node["name"]["office"](around:25000,'+lat+','+lon+');way["name"]["office"](around:25000,'+lat+','+lon+');node["name"]["amenity"](around:25000,'+lat+','+lon+');way["name"]["amenity"](around:25000,'+lat+','+lon+');node["name"]["craft"](around:25000,'+lat+','+lon+');way["name"]["craft"](around:25000,'+lat+','+lon+');';
  if(/yoga/.test(n))selectors='nwr["sport"~"yoga",i](around:25000,'+lat+','+lon+');nwr["leisure"~"fitness_centre|sports_centre|sports_hall",i](around:25000,'+lat+','+lon+');nwr["amenity"="yoga"](around:25000,'+lat+','+lon+');nwr["club"="sport"](around:25000,'+lat+','+lon+');';
  else if(/gym|fitness/.test(n))selectors='nwr["leisure"~"fitness_centre|sports_centre",i](around:25000,'+lat+','+lon+');nwr["sport"~"fitness|gym",i](around:25000,'+lat+','+lon+');';
  else if(/dent|dental|orthodont|medical|doctor|clinic|hospital/.test(n))selectors='nwr["amenity"~"^(dentist|clinic|doctors|hospital)$"](around:25000,'+lat+','+lon+');nwr["healthcare"~"^(dentist|clinic|doctor|hospital)$"](around:25000,'+lat+','+lon+');';
  else if(/pharmac|chemist/.test(n))selectors='nwr["amenity"="pharmacy"](around:25000,'+lat+','+lon+');';
  else if(/restaurant|cafe|eatery|food/.test(n))selectors='nwr["amenity"~"^(restaurant|cafe|fast_food|food_court)$"](around:25000,'+lat+','+lon+');';
  else if(/hotel|lodg|guest house/.test(n))selectors='nwr["tourism"~"^(hotel|guest_house|motel|hostel)$"](around:25000,'+lat+','+lon+');';
  else if(/lawyer|legal|attorney|solicitor|barrister/.test(n))selectors='nwr["office"="lawyer"](around:25000,'+lat+','+lon+');nwr["amenity"="lawyer"](around:25000,'+lat+','+lon+');';
  else if(/web developer|web development|software|it services|technology company|app developer/.test(n))selectors='nwr["office"~"^(it|computer|telecommunication)$"](around:25000,'+lat+','+lon+');';
  else if(/salon|barber|beauty|hairdresser/.test(n))selectors='nwr["shop"~"^(hairdresser|beauty|barber)$"](around:25000,'+lat+','+lon+');';
  else if(/accountant|accounting|tax adviser|tax advisor/.test(n))selectors='nwr["office"~"^(accountant|tax_advisor)$"](around:25000,'+lat+','+lon+');';
  else if(/real estate|realtor|property|estate agent/.test(n))selectors='nwr["office"~"^(estate_agent|property_management)$"](around:25000,'+lat+','+lon+');';
  else if(/auto repair|mechanic|car repair|automotive/.test(n))selectors='nwr["shop"~"^(car_repair|car_parts|tyres)$"](around:25000,'+lat+','+lon+');';
  else if(/veterinar|vet clinic|animal hospital/.test(n))selectors='nwr["amenity"="veterinary"](around:25000,'+lat+','+lon+');';
  else if(/optician|optomet|eye clinic/.test(n))selectors='nwr["shop"="optician"](around:25000,'+lat+','+lon+');';
  else if(/school|education|college/.test(n))selectors='nwr["amenity"~"^(school|college|university|kindergarten)$"](around:25000,'+lat+','+lon+');';
  const q='[out:json][timeout:18];('+selectors+');out center tags 100;';
  const r=await fetch("https://overpass-api.de/api/interpreter",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:"data="+encodeURIComponent(q),signal:AbortSignal.timeout(22000)}),d=await r.json();if(!r.ok)throw new Error("OpenStreetMap Overpass failed");
  for(const e of d.elements||[]){const t=e.tags||{};if(!t.name)continue;const website=t.website||t["contact:website"]||null;results.push({title:t.name,link:website||"https://www.openstreetmap.org/"+e.type+"/"+e.id,website,email:cleanEmail(t.email||t["contact:email"]||""),phone:t.phone||t["contact:phone"]||null,snippet:[t.shop,t.office,t.amenity,t.craft,t.description].filter(Boolean).join(" · "),location:[t["addr:city"],t["addr:state"],t["addr:country"]].filter(Boolean).join(", ")||location,source:"openstreetmap",osm_id:e.id})}
  return {results,place:geo[0].display_name,bounds};
 }catch(e){return {results,error:String(e?.message||e),bounds}}
}
async function pfV87KeeLeadGithub(query:string,location:string,authHeader:string){
 const clean=String(query||"").replace(/\s+/g," ").trim().slice(0,100);
 if(clean.length<2||!location)return {results:[],status:"skipped"};
 try{
  const response=await fetch("https://pliko-scrapy-crawler.onrender.com/keelead/github-organizations",{
   method:"POST",headers:{"Authorization":authHeader,"Content-Type":"application/json"},
   body:JSON.stringify({query:clean,location,count:3}),signal:AbortSignal.timeout(24000)
  });
  if(!response.ok)return {results:[],status:"http_"+response.status};
  const data=await response.json();
  const results=(Array.isArray(data.results)?data.results:[]).filter((item:any)=>item&&typeof item.name==="string"&&item.name.trim()&&typeof item.source_url==="string"&&/^https:\/\/github\.com\//i.test(item.source_url)).map((item:any)=>({
   title:item.name.trim().slice(0,180),link:typeof item.website==="string"&&/^https?:\/\//i.test(item.website)?item.website:item.source_url,
   source_url:item.source_url,website:typeof item.website==="string"&&/^https?:\/\//i.test(item.website)?item.website:null,
   email:typeof item.email==="string"?cleanEmail(item.email):null,location:typeof item.location==="string"?item.location:null,
   snippet:[item.description,item.location,clean].filter(Boolean).join(" | ").slice(0,900),
   source:"keelead_github",search_provider:"KeeLead / GitHub Organizations",search_source:"github_organizations"
  }));
  return {results,status:results.length?"working":"empty"};
 }catch(error){console.warn("GitHub organization discovery unavailable",String((error as any)?.message||error));return {results:[],status:"unavailable"};}
}
async function pfV87Overture(niche:string,location:string,bounds:any,searchId:string,callbackToken:string,db:any,urls:string[],usernames:string[]){
 if(pfV87IsGlobalLocation(location))return {results:[],status:"skipped",runner_status:"worldwide_requires_regional_batches"};
 if(!Array.isArray(bounds)||bounds.length!==4)return {results:[],status:"skipped",runner_status:"invalid_bounds"};
 const githubToken=Deno.env.get("GITHUB_ACTIONS_TOKEN")?.trim();
 if(!githubToken)return {results:[],status:"missing_github_actions_token",runner_status:"missing_github_actions_token"};
 try{
  const callbackUrl=(Deno.env.get("SUPABASE_URL")||"").replace(/\/+$/,"")+"/functions/v1/lead-finder-callback";
  const dispatch=await fetch("https://api.github.com/repos/hygello/Prospectflow/actions/workflows/python-discovery.yml/dispatches",{
   method:"POST",
   headers:{"Authorization":"Bearer "+githubToken,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},
   body:JSON.stringify({ref:"main",inputs:{niche,location,bounds_json:JSON.stringify(bounds),urls_json:JSON.stringify(urls.slice(0,6)),usernames:usernames.slice(0,3).join(","),search_id:searchId,callback_url:callbackUrl,callback_token:callbackToken}}),
   signal:AbortSignal.timeout(12000)
  });
  if(dispatch.status!==204){
   const details=(await dispatch.text()).slice(0,700);
   console.warn("GitHub Actions dispatch failed",dispatch.status,details);
   return {results:[],status:"dispatch_http_"+dispatch.status,runner_status:"dispatch_failed"};
  }
  let runner:any=null,latestDiagnostics:any={};
  for(let attempt=0;attempt<45;attempt++){
   await wait(2000);
   const {data:row,error}=await db.from("lead_searches").select("diagnostics").eq("id",searchId).maybeSingle();
   if(error)throw error;
   latestDiagnostics=row?.diagnostics||{};
   runner=latestDiagnostics.python_runner||null;
   if(runner?.received_at)break;
  }
  if(!runner?.received_at){
   const providers={...(latestDiagnostics.providers||{}),python_discovery_runner:"dispatched_no_callback"};
   await db.from("lead_searches").update({diagnostics:{...latestDiagnostics,providers}}).eq("id",searchId);
   return {results:[],status:"runner_timeout",runner_status:"dispatched_no_callback"};
  }
  const results=(Array.isArray(runner.overture)?runner.overture:[]).filter((item:any)=>item&&typeof item.title==="string"&&item.title.trim()&&typeof item.link==="string"&&/^https?:\/\//i.test(item.link)).map((item:any)=>({
   title:item.title.trim().slice(0,180),link:item.website&&/^https?:\/\//i.test(item.website)?item.website:item.link,
   source_url:item.source_url||"https://explore.overturemaps.org/",website:item.website&&/^https?:\/\//i.test(item.website)?item.website:null,
   email:typeof item.email==="string"?cleanEmail(item.email):null,phone:typeof item.phone==="string"?item.phone:null,
   location:typeof item.location==="string"?item.location:location,snippet:[item.snippet,niche].filter(Boolean).join(" | ").slice(0,900),
   source:"overture_maps",search_provider:"Overture Maps",search_source:"overture_places",overture_id:item.overture_id||null,confidence:item.confidence
  }));
  return {results,status:results.length?"working":"empty",runner_status:runner.ok?"completed":"completed_with_errors",python_runner:runner};
 }catch(error){console.warn("Python discovery runner unavailable",String((error as any)?.message||error));return {results:[],status:"unavailable",runner_status:"unavailable"};}
}
async function pfV87Wikidata(niche:string,location:string){
 const cityName=String(location||"").split(",")[0].trim();
 const industryQuery=(()=>{
  const n=String(niche||"").toLowerCase();
  if(/artificial intelligence|\bAI\b|machine learning|data science/.test(n))return "artificial intelligence";
  if(/web developer|web development|software|technology|it services/.test(n))return "software industry";
  if(/lawyer|legal|attorney|solicitor|barrister/.test(n))return "legal services";
  if(/salon|barber|beauty|hairdresser/.test(n))return "beauty industry";
  if(/accountant|accounting|tax adviser|tax advisor/.test(n))return "accounting";
  if(/school|education|college|university/.test(n))return "education";
  if(/dent|clinic|hospital|medical|doctor|pharmac/.test(n))return "health care";
  if(/restaurant|cafe|food/.test(n))return "food service";
  if(/hotel|lodg|guest house/.test(n))return "hospitality";
  if(/gym|fitness|workout/.test(n))return "fitness industry";
  if(/real estate|realtor|property|estate agent/.test(n))return "real estate";
  if(/auto repair|automotive|mechanic/.test(n))return "automotive industry";
  if(/veterinar|animal hospital/.test(n))return "veterinary medicine";
  if(/optician|optomet|eye clinic/.test(n))return "optometry";
  return "";
 })();
 if(!cityName||!industryQuery)return {results:[],status:"skipped"};
 try{
  const headers={"User-Agent":"PlikoFlowLeadFinder/1.0 (public business discovery)","Accept":"application/json"};
  const searchEntity=async(term:string,kind:"city"|"industry")=>{
   const url="https://www.wikidata.org/w/api.php?action=wbsearchentities&search="+encodeURIComponent(term)+"&language=en&format=json&type=item&limit=8";
   const response=await fetch(url,{headers,signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw new Error("Wikidata entity search HTTP "+response.status);
   const data=await response.json(),items=Array.isArray(data.search)?data.search:[];
   const candidate=kind==="city"
    ?items.find((x:any)=>String(x.label||"").toLowerCase()===term.toLowerCase()&&/city|town|municipality|settlement/i.test(String(x.description||"")))||items.find((x:any)=>/city|town|municipality|settlement/i.test(String(x.description||"")))||items.find((x:any)=>String(x.label||"").toLowerCase()===term.toLowerCase())
    :items.find((x:any)=>/industry|sector|field|economic activity/i.test(String(x.description||"")))||items.find((x:any)=>String(x.label||"").toLowerCase().includes(term.split(" ")[0].toLowerCase()))||items[0];
   return candidate&&/^Q\d+$/.test(String(candidate.id||""))?candidate:null;
  };
  const [city,industry]=await Promise.all([searchEntity(cityName,"city"),searchEntity(industryQuery,"industry")]);
  if(!city||!industry)return {results:[],status:"empty"};
  const sparql=[
   "SELECT DISTINCT ?org ?orgLabel ?orgDescription ?website ?email ?phone ?hqLabel WHERE {",
   "?org wdt:P31/wdt:P279* wd:Q4830453 .",
   "{ ?org wdt:P159 ?hq . ?hq wdt:P131* wd:"+city.id+" . }",
   "UNION",
   "{ ?org wdt:P131 wd:"+city.id+" . BIND(wd:"+city.id+" AS ?hq) }",
   "?org (wdt:P452|wdt:P101) wd:"+industry.id+" .",
   "OPTIONAL { ?org wdt:P856 ?website . }",
   "OPTIONAL { ?org wdt:P968 ?email . }",
   "OPTIONAL { ?org wdt:P1329 ?phone . }",
   'SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }',
   "} LIMIT 12"
  ].join(" ");
  const response=await fetch("https://query.wikidata.org/sparql",{
   method:"POST",headers:{"User-Agent":headers["User-Agent"],"Accept":"application/sparql-results+json","Content-Type":"application/x-www-form-urlencoded"},
   body:new URLSearchParams({query:sparql}).toString(),signal:AbortSignal.timeout(16000)
  });
  if(!response.ok)return {results:[],status:"http_"+response.status};
  const data=await response.json(),bindings=data?.results?.bindings||[];
  const results=bindings.map((b:any)=>{
   const entityUrl=String(b.org?.value||""),name=String(b.orgLabel?.value||"").trim();
   if(!/^https:\/\/www\.wikidata\.org\/entity\/Q\d+$/.test(entityUrl)||!name)return null;
   const website=String(b.website?.value||""),hq=String(b.hqLabel?.value||city.label||cityName),email=cleanEmail(String(b.email?.value||""));
   return {
    title:name.slice(0,180),link:/^https?:\/\//i.test(website)?website:entityUrl,source_url:entityUrl,
    website:/^https?:\/\//i.test(website)?website:null,email:email||null,phone:String(b.phone?.value||"").slice(0,80)||null,
    location:[hq,String(city.label||cityName)].filter(Boolean).join(", "),
    snippet:[String(b.orgDescription?.value||""),industryQuery,niche,"Headquarters: "+hq,String(city.label||cityName)].filter(Boolean).join(" | ").slice(0,900),
    source:"wikidata",search_provider:"Wikidata",search_source:"wikidata_company_entities"
   };
  }).filter(Boolean);
  return {results,status:results.length?"working":"empty"};
 }catch(error){console.warn("Wikidata discovery unavailable",String((error as any)?.message||error));return {results:[],status:"unavailable"};}
}

async function pfV87Provider(provider,q,db,userId,monthStart,budget){
 const key=provider==="tavily"?Deno.env.get("TAVILY_API_KEY"):Deno.env.get("EXA_API_KEY");if(!key)return {results:[],status:"not_configured"};
 const rate=await db.rpc("pf_take_provider_rate_slot",{p_provider:provider,p_interval_seconds:1});if(rate.error)throw rate.error;if(!rate.data)return {results:[],status:"rate_limited"};
 const free=provider==="tavily"?1000:2500,cost=provider==="tavily"?0.008:0.004,reserve=await db.rpc("pf_reserve_provider_search",{p_provider:provider,p_month_start:monthStart,p_free_allowance:free,p_unit_cost:cost,p_budget:budget});
 if(reserve.error)throw reserve.error;const slot=reserve.data?.[0];if(!slot?.allowed)return {results:[],status:"provider_limit_reached"};
 let ok=false,results=[];
 try{
  let r,d;
  if(provider==="tavily"){r=await fetch("https://api.tavily.com/search",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({api_key:key,query:q,search_depth:"basic",topic:"general",max_results:10,include_answer:false,include_raw_content:false,include_images:false}),signal:AbortSignal.timeout(14000)});d=await r.json();if(!r.ok)throw new Error(d.detail||d.error||"Tavily request failed");results=(d.results||[]).map(x=>({title:x.title||"",snippet:x.content||"",link:x.url||""}))}
  else{r=await fetch("https://api.exa.ai/search",{method:"POST",headers:{"x-api-key":key,"Content-Type":"application/json"},body:JSON.stringify({query:q,type:"auto",numResults:10,contents:{text:{maxCharacters:1000}}}),signal:AbortSignal.timeout(14000)});d=await r.json();if(!r.ok)throw new Error(d.error||d.message||"Exa request failed");results=(d.results||[]).map(x=>({title:x.title||"",snippet:x.text||x.summary||"",link:x.url||""}))}
  ok=true;return {results,status:"working"};
 }catch(e){return {results:[],status:"failed",error:String(e?.message||e)}}
 finally{await db.rpc("pf_settle_provider_search",{p_provider:provider,p_month_start:monthStart,p_free_reserved:!!slot.free_reserved,p_unit_cost:cost,p_success:ok});if(ok)await db.rpc("pf_log_user_provider_usage",{p_user_id:userId,p_provider:provider,p_month_start:monthStart,p_estimated_cost:slot.free_reserved?0:cost})}
}
function pfV87Adult(s){return /\b(porn|pornography|escort|adult entertainment|sexcam|xxx|explicit content)\b/i.test(s)||/(^|[./_-])(porn|xxx|adult|escort)([./_-]|$)/i.test(s)}
function pfV87Conflict(text,location){
 const t=String(text||"").toLowerCase(),l=String(location||"").toLowerCase();
 const groups=[
  ["nigeria",/\b(ghana|kenya|south africa|united states|usa|united kingdom|uk|canada|australia|india|uae|united arab emirates|france|germany|ireland)\b/],
  ["ghana",/\b(nigeria|kenya|south africa|united states|usa|united kingdom|uk|canada|australia|india|uae|france|germany|ireland)\b/],
  ["kenya",/\b(nigeria|ghana|south africa|united states|usa|united kingdom|uk|canada|australia|india|uae|france|germany|ireland)\b/],
  ["south africa",/\b(nigeria|ghana|kenya|united states|usa|united kingdom|uk|canada|australia|india|uae|france|germany|ireland)\b/],
  ["united states",/\b(nigeria|ghana|kenya|south africa|united kingdom|uk|canada|australia|india|uae|france|germany|ireland)\b/],
  ["usa",/\b(nigeria|ghana|kenya|south africa|united kingdom|uk|canada|australia|india|uae|france|germany|ireland)\b/],
  ["united kingdom",/\b(nigeria|ghana|kenya|south africa|united states|usa|canada|australia|india|uae|france|germany|ireland)\b/],
  ["uk",/\b(nigeria|ghana|kenya|south africa|united states|usa|canada|australia|india|uae|france|germany|ireland)\b/],
  ["canada",/\b(nigeria|ghana|kenya|south africa|united states|usa|united kingdom|uk|australia|india|uae|france|germany|ireland)\b/],
  ["australia",/\b(nigeria|ghana|kenya|south africa|united states|usa|united kingdom|uk|canada|india|uae|france|germany|ireland)\b/],
  ["india",/\b(nigeria|ghana|kenya|south africa|united states|usa|united kingdom|uk|canada|australia|uae|france|germany|ireland)\b/]
 ];
 const country=groups.find(x=>l.includes(x[0]));if(country&&country[1].test(t))return true;
 const cities=[
  ["port harcourt",/\b(lagos|abuja|ibadan|kano|enugu|benin city|owerri|uyo|calabar|warri|aba)\b/],
  ["lagos",/\b(port harcourt|abuja|ibadan|kano|enugu|benin city|owerri|uyo|calabar|warri|aba)\b/],
  ["abuja",/\b(port harcourt|lagos|ibadan|kano|enugu|benin city|owerri|uyo|calabar|warri|aba)\b/],
  ["accra",/\b(kumasi|tamale|takoradi|cape coast)\b/],
  ["kumasi",/\b(accra|tamale|takoradi|cape coast)\b/],
  ["nairobi",/\b(mombasa|kisumu|nakuru|eldoret)\b/],
  ["mombasa",/\b(nairobi|kisumu|nakuru|eldoret)\b/]
 ];
 const city=cities.find(x=>l.includes(x[0]));return !!(city&&city[1].test(t));
}

function contactPageLinks(html:string,base:string,host:string){const out:string[]=[],re=/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;let m;while((m=re.exec(html))&&out.length<4){const u=safePublicUrl(decodeHtml(m[1]),base);if(!u||u.hostname.toLowerCase()!==host)continue;if(/contact|about|team|impressum|support|reach-us/i.test(u.pathname+" "+u.search+" "+plainText(m[2])))if(!out.includes(u.toString()))out.push(u.toString())}return out}
function websiteBuyingSignals(html:string,text:string,start:URL){
 const signals:any[]=[];
 const add=(type:string,label:string,detail:string,score:number)=>signals.push({type,label,detail,score});
 if(start.protocol==="https:")add("security","HTTPS enabled","The public site loads over HTTPS; this is not a full certificate-chain audit.",0);
 else add("security_gap","No HTTPS detected","The discovered site URL uses HTTP rather than HTTPS.",3);
 if(/<meta[^>]+name=["']viewport["']/i.test(html))add("mobile","Mobile viewport configured","A responsive viewport meta tag is present.",0);
 else add("mobile_gap","Mobile layout not confirmed","No viewport meta tag was detected in the inspected page.",2);
 if(/calendly|acuity|setmore|simplybook|booksy|mindbody|appointlet|booking\.com|book an appointment|schedule (?:a )?(?:call|meeting|visit)/i.test(html+" "+text))add("booking","Booking flow detected","A booking or appointment tool appears on the site.",0);
 else add("booking_gap","No booking flow detected","No common appointment or meeting-booking tool was found in the inspected page.",1);
 if(/\b(?:we are hiring|now hiring|join our team|careers|career opportunities|open positions|job vacancies|vacancies)\b/i.test(text))add("hiring","Hiring signal detected","The inspected public page mentions careers, vacancies or hiring.",3);
 if(/fbq\s*\(|connect\.facebook\.net|facebook\.com\/tr\?|gtag\s*\(|googletagmanager\.com|google_ads_iframe|linkedin_insight|snaptr\(/i.test(html))add("ad_tracking","Advertising/analytics tag detected","A common advertising or analytics tag is present; this does not prove an active ad campaign.",1);
 if(!/<form\b/i.test(html)&&!/(mailto:|contact us|contact page)/i.test(html+" "+text))add("contact_gap","Contact path not detected","No form, mail link or obvious contact route was found on the inspected page.",2);
 return signals;
}

function pfCleanBusinessName(value:string):string|null{
 let s=plainText(String(value||"")).replace(/\s+/g," ").trim();
 s=s.replace(/^(?:about(?:\s+us)?|contact(?:\s+us)?|welcome(?:\s+to)?|home(?:page)?)[\s:|–—-]*/i,"").trim();
 s=s.replace(/\s*[|–—:]+\s*(?:about(?:\s+us)?|contact(?:\s+us)?|home(?:page)?|official site|welcome|our story|our team).*$/i,"").trim();
 s=s.replace(/\s*[–—-]\s*(?:top|best|trusted|premium|leading|official)\b.*$/i,"").trim();
 if(!s||s.length<2||s.length>90||/^(?:about(?:\s+us)?|contact(?:\s+us)?|home(?:page)?|welcome|our services|services|our company|who we are|what we do|dental clinic|clinic|company|business|official website|best dental clinic|top dental clinic|video page|privacy policy|terms(?: and conditions)?|we.?re here for you|find .* in your area|search results|\d+ results for.*|list of .*|best .* in .*|top .* in .*)$/i.test(s))return null;
 if(/^(?:best|top|leading|trusted|premium)\s+(?:dental|medical|health|fashion|business|clinic|company|services?)\b/i.test(s))return null;
 if(/^(?:dental|medical|health|beauty|fashion|law|accounting|real estate|auto repair|restaurant|hotel)\s+(?:clinic|centre|center|hospital|shop|store|firm|agency|services?|company|business|practice|in)\b/i.test(s))return null;
 if(/^(?:about|contact|home|services|blog|news|faq)\b/i.test(s))return null;
 return s;
}
function pfNameFromHtml(html:string,fallback:string,host:string):string{
 const candidates:string[]=[];const add=(v:any)=>{if(typeof v==="string"&&v.trim())candidates.push(v.trim())};
 for(const tag of html.match(/<meta\b[^>]*>/gi)||[]){const prop=tag.match(/(?:property|name)=["'](?:og:site_name|application-name)["']/i);const content=tag.match(/content=["']([^"']+)["']/i);if(prop&&content)add(content[1]);}
 for(const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
  try{const root=JSON.parse(m[1].replace(/^\s*<!--|-->\s*$/g,""));const walk=(x:any)=>{if(!x||typeof x!=="object")return;if(Array.isArray(x)){x.forEach(walk);return}
   const types=Array.isArray(x["@type"])?x["@type"]:[x["@type"]];
   if(types.some((t:any)=>/organization|localbusiness|medicalbusiness|dentist|professionalservice|store|corporation/i.test(String(t||""))))add(x.name);
   walk(x["@graph"]);walk(x.mainEntity);walk(x.publisher);walk(x.brand);
  };walk(root)}catch{}
 }
 for(const h of html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi))add(plainText(h[1]));
 const strong=candidates.map(pfCleanBusinessName).find(Boolean);if(strong)return strong;
 const title=plainText((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||fallback||""));
 const parts=title.split(/\s*[|–—:]+\s*|\s+-\s+/).map(x=>x.trim()).filter(Boolean);
 for(const part of parts){const cleaned=pfCleanBusinessName(part);if(cleaned&&!/\b(?:dental clinic in|best dental|top dental|premium dental|trusted dental|care in|services in|clinic in)\b/i.test(cleaned))return cleaned;}
 const cleanedFallback=pfCleanBusinessName(fallback);
 if(cleanedFallback&&!/\b(?:about|contact|home|best|top|services)\b/i.test(fallback))return cleanedFallback;
 const domain=host.toLowerCase().replace(/^www\./,"").split(".")[0].replace(/[-_]+/g," ").replace(/\b\w/g,c=>c.toUpperCase());
 return pfCleanBusinessName(domain)||"";
}
async function inspectWebsite(result:any){
 const start=safePublicUrl(result.link);if(!start)return {emails:[],website:null,title:result.title||"",description:result.snippet||"",signals:[]};
 const host=start.hostname.toLowerCase();if(/(^|\.)((instagram|facebook|tiktok|linkedin|x)\.com)$/.test(host))return {emails:[],website:null,title:result.title||"",description:result.snippet||"",signals:[]};
 const pages=[start.toString()],seen=new Set<string>(),emails=new Set<string>();let title=result.title||"",description=result.snippet||"",combinedHtml="",combinedText="",businessName="";
 while(pages.length&&seen.size<2){const pageUrl=pages.shift()!;if(seen.has(pageUrl))continue;seen.add(pageUrl);try{const html=await fetchPublicPage(new URL(pageUrl)),text=plainText(html);combinedHtml+=" "+html;combinedText+=" "+text;[...(html+" "+text).match(emailPattern)||[]].map(cleanEmail).filter(Boolean).forEach(e=>emails.add(e));const t=html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];if(t)title=plainText(t).slice(0,240);if(seen.size===1)businessName=pfNameFromHtml(html,title,start.hostname);if(text.length>60)description=text.slice(0,1200);if(seen.size===1){for(const link of contactPageLinks(html,pageUrl,host)){pages.push(link);if(pages.length>=2)break}}}catch(e){console.warn("Public website fetch skipped",pageUrl,String(e))}}
 return {emails:[...emails].slice(0,5),website:start.origin,title:businessName||title,business_name:businessName,description,signals:websiteBuyingSignals(combinedHtml,combinedText,start)};
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok",{headers:cors});
  if (req.method !== "POST") return json({error:"Method not allowed."},405);
  let activeSearchId:string|null=null;
  let trialUserId:string|null=null;
  let trialSearchClaimed=false;
  let reservedCreditTransactionId:string|null=null;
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
    let hasActiveSubscription = lifetime;
    let monthlySearchLimit = lifetime ? 30 : 0;
    let hasExpiredSubscription = false;
    if (!lifetime) {
      const {data:subscriptions,error:subError} = await db.from("subscriptions").select("id,status,ends_at,price_id").eq("user_id",user.id).order("created_at",{ascending:false}).limit(10);
      if (subError) throw subError;
      const activeSubscription = (subscriptions||[]).find((s:any)=>s.status==="active"&&(!s.ends_at || new Date(s.ends_at).getTime()>Date.now()));
      hasActiveSubscription = !!activeSubscription;
      hasExpiredSubscription = (subscriptions||[]).some((s:any)=>s.status==="expired"||(s.status==="active"||s.status==="cancelled")&&!!s.ends_at&&new Date(s.ends_at).getTime()<=Date.now());
      if (activeSubscription) {
        const planLimits:Record<string,number> = {"starter-monthly":20,"professional-monthly":40,"business-monthly":50};
        monthlySearchLimit = planLimits[String(activeSubscription.price_id||"")] || 30;
      }
    }
    const input = await req.json().catch(()=>({}));
    if (hasExpiredSubscription && !hasActiveSubscription && input.action!=="provider_status") {
      return json({error:"Your subscription has expired. Your workspace is read-only until you renew.",code:"SUBSCRIPTION_EXPIRED",read_only:true},403);
    }
    if(input.action==="resolve_company_names"){
      const ids=Array.isArray(input.prospect_ids)?[...new Set(input.prospect_ids.map((x:any)=>String(x)).filter((x:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x)))].slice(0,50):[];
      if(!ids.length)return json({resolved:[],failed:0});
      const {data:rows,error:rowsError}=await db.from("prospects").select("id,company_name,website,industry,location").eq("user_id",user.id).in("id",ids);
      if(rowsError)throw rowsError;
      const queue=[...(rows||[])],resolved:any[]=[],failed:any[]=[];
      const workers=Array.from({length:5},async()=>{while(queue.length){const p=queue.shift();if(!p)break;const target=safePublicUrl(p.website||"");if(!target)continue;
        try{const page=await inspectWebsite({link:target.toString(),title:p.company_name||"",snippet:""});const name=pfCleanBusinessName(page.business_name||"");
          if(!name){failed.push({id:p.id,reason:"No confirmed business name found"});continue}
          const previous=String(p.company_name||"").trim();
          if(name.toLowerCase()!==previous.toLowerCase()){
            const {error:updateError}=await db.from("prospects").update({company_name:name}).eq("id",p.id).eq("user_id",user.id);
            if(updateError)throw updateError;
          }
          resolved.push({id:p.id,company_name:name,previous_name:previous,website:p.website});
        }catch(e){failed.push({id:p.id,reason:"Website could not be verified"});}
      }});
      await Promise.all(workers);
      return json({resolved,failed:failed.length,failed_details:failed});
    }
    if(input.action==="provider_status"){
      const hasTavily=!!Deno.env.get("TAVILY_API_KEY"),hasExa=!!Deno.env.get("EXA_API_KEY"),hasAI=!!(Deno.env.get("GROQ_API_KEY")||Deno.env.get("GROQ_API_TOKEN")||Deno.env.get("GEMINI_API_KEY")||Deno.env.get("GOOGLE_GEMINI_API_KEY"));
      return json({providers:{tavily:{status:hasTavily?"working":"missing",detail:hasTavily?"Server key configured":"TAVILY_API_KEY is missing"},exa:{status:hasExa?"working":"missing",detail:hasExa?"Server key configured":"EXA_API_KEY is missing"}},ai:{status:hasAI?"working":"missing",detail:hasAI?"Server AI key configured":"GROQ_API_KEY or GEMINI_API_KEY is missing"}});
    }
    if(input.action==="import"){
      const leadId=String(input.lead_id||"").trim();
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leadId))return json({error:"A valid lead ID is required."},400);
      const {data:lead,error:leadError}=await db.from("discovered_leads").select("id,user_id,prospect_id,imported_to_prospects,business_name,contact_name,email,website,industry,location,source,source_url,description,raw_result").eq("id",leadId).eq("user_id",user.id).maybeSingle();
      if(leadError)throw leadError;
      if(!lead)return json({error:"This lead was not found in your account."},404);
      const prospectFields="id,company_name,contact_name,email,phone,website,industry,location,source,status,notes";
      if(lead.prospect_id){
        const {data:existingProspect,error:existingProspectError}=await db.from("prospects").select(prospectFields).eq("id",lead.prospect_id).eq("user_id",user.id).maybeSingle();
        if(existingProspectError)throw existingProspectError;
        if(existingProspect){const recoveredPhone=cleanPhone((lead.raw_result?.contact_info?.phone||[])[0]);if(!existingProspect.phone&&recoveredPhone){const {data:repaired,error:repairError}=await db.from("prospects").update({phone:recoveredPhone}).eq("id",existingProspect.id).eq("user_id",user.id).select(prospectFields).single();if(repairError)throw repairError;return json({prospect:repaired,already_imported:true,phone_recovered:true});}return json({prospect:existingProspect,already_imported:true});}
      }
      const notes=[lead.description,lead.source_url?"Source: "+lead.source_url:null].filter(Boolean).join("\n").slice(0,2000)||null;
      const {data:prospect,error:prospectError}=await db.from("prospects").insert({
        user_id:user.id,company_name:lead.business_name,contact_name:lead.contact_name||null,email:lead.email||null,
        phone:(lead.raw_result?.contact_info?.phone||[])[0]||null,website:lead.website||null,industry:lead.industry||null,location:lead.location||null,
        source:lead.source||"Lead Finder",status:"new",notes
      }).select(prospectFields).single();
      if(prospectError)throw prospectError;
      const {error:updateLeadError}=await db.from("discovered_leads").update({imported_to_prospects:true,prospect_id:prospect.id}).eq("id",lead.id).eq("user_id",user.id);
      if(updateLeadError){
        await db.from("prospects").delete().eq("id",prospect.id).eq("user_id",user.id);
        throw updateLeadError;
      }
      return json({prospect,already_imported:false});
    }
    const {data:rateAllowed,error:rateError}=await db.rpc("pf_take_user_rate_slot",{p_user_id:user.id,p_action:"lead_finder",p_limit:5,p_window_seconds:60});
    if(rateError)throw rateError;
    if(!rateAllowed)return json({error:"Please wait before starting another lead search."},429);
    const niche = String(input.niche||"").trim().slice(0,100);
    const location = String(input.location||"").trim().slice(0,100);
    const targetType = ["businesses","creators","professionals","both"].includes(input.target_type) ? input.target_type : "businesses";
    const keywords = Array.isArray(input.keywords) ? input.keywords.map((x:any)=>String(x).trim().slice(0,60)).filter(Boolean).slice(0,8) : [];
    const allowedSources = ["websites","directories","instagram","facebook","tiktok","pinterest","reddit","quora","linkedin","youtube","x"];
    const sources = Array.isArray(input.sources) ? input.sources.filter((x:string)=>allowedSources.includes(x)) : allowedSources;
    const deepSearch = !!input.deep_search;
    if (niche.length<2) return json({error:"Enter a niche with at least 2 characters."},400);
    let monthlyUsage:any=null;
    if(!hasActiveSubscription){
      const {data:claimed,error:claimError}=await db.rpc("pf_claim_lead_finder_trial",{p_user_id:user.id});
      if(claimError)throw claimError;
      if(claimed){
        trialSearchClaimed=true;trialUserId=user.id;
        const {data:wallet}=await db.from("lead_search_credit_wallets").select("balance").eq("user_id",user.id).maybeSingle();
        monthlyUsage={allowed:true,used:1,month_start:null,credit_balance:Number(wallet?.balance||0),credit_used:false,credit_transaction_id:null};
      }
    }
    if(!monthlyUsage){
      const {data:reservation,error:reservationError}=await db.rpc("pf_reserve_monthly_lead_search_with_credits",{p_user_id:user.id,p_limit:hasActiveSubscription?monthlySearchLimit:0});
      if(reservationError)throw reservationError;
      monthlyUsage=Array.isArray(reservation)?reservation[0]:reservation;
    }
    if(!monthlyUsage?.allowed){
      if(!hasActiveSubscription){
        return json({error:"Your free trial search has already been used and you have no extra credits. Choose a subscription or buy a credit bundle to continue.",code:"SUBSCRIPTION_REQUIRED",trial_used:true},403);
      }
      return json({error:"You have used your "+monthlySearchLimit+" included searches and have no extra credits remaining. Buy a credit bundle to continue.",code:"SEARCH_LIMIT_REACHED",monthly_search_limit:monthlySearchLimit,monthly_searches_used:Number(monthlyUsage?.used||monthlySearchLimit),monthly_searches_remaining:0,credit_balance:Number(monthlyUsage?.credit_balance||0)},429);
    }
    reservedCreditTransactionId=monthlyUsage.credit_used?String(monthlyUsage.credit_transaction_id||"")||null:null;
    const monthlySearchUsage={limit:hasActiveSubscription?monthlySearchLimit:(trialSearchClaimed?1:0),used:Number(monthlyUsage.used??0),remaining:hasActiveSubscription?Math.max(0,monthlySearchLimit-Number(monthlyUsage.used??0)):0,month_start:monthlyUsage.month_start,credit_balance:Number(monthlyUsage.credit_balance||0),credit_used:!!monthlyUsage.credit_used,trial_search:trialSearchClaimed};
    const runnerCallbackToken=crypto.randomUUID();
    const runnerHashBytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(runnerCallbackToken));
    const runnerCallbackHash=[...new Uint8Array(runnerHashBytes)].map(x=>x.toString(16).padStart(2,"0")).join("");
    const {data:search,error:searchInsertError} = await db.from("lead_searches").insert({
      user_id:user.id,niche,location:location||null,target_type:targetType,keywords,sources,status:"running",
      diagnostics:{phase:"Started",runner_callback_hash:runnerCallbackHash}
    }).select("id").single();
    if (searchInsertError) throw searchInsertError;
    activeSearchId=search.id;

    // Use the configured free Tavily and Exa allowances only; no paid search fallback.

    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth(),1)).toISOString().slice(0,10);
    const budget = Number(Deno.env.get("MONTHLY_SEARCH_BUDGET_USD") || 0);
    const normalized = JSON.stringify({niche:niche.toLowerCase(),location:location.toLowerCase(),targetType,keywords:[...keywords].sort(),sources:[...sources].sort(),deepSearch,mapRulesVersion:5});
    const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(normalized));
    const cacheKey = [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
    let {data:cached,error:cacheError}=await db.from("lead_search_cache").select("results,diagnostics,expires_at,source").eq("cache_key",cacheKey).gt("expires_at",new Date().toISOString()).maybeSingle();
    if(cacheError)throw cacheError;
    if(cached){
      const cachedResults=Array.isArray(cached.results)?cached.results:[];
      const relevantCached=cachedResults.filter((item:any)=>pfV87MatchesNiche(item,niche)&&!pfV87IsEditorialOrMedia(item)&&(targetType!=="businesses"||pfV87LocationEvidence(item,location)));
      if(relevantCached.length<2){
        console.warn("Discarding low-relevance cached search",cacheKey);
        await db.from("lead_search_cache").delete().eq("cache_key",cacheKey);
        cached=null;
      }else cached.results=relevantCached;
    }
    let plan:any={queries:[],provider:"cache",fallback:false},osm:any={results:[]},overture:any={results:[]},wikidata:any={results:[]},providerStatus:any={tavily:"not_run",exa:"not_run",keelead_github:"not_run",overture_maps:"not_run",wikidata:"not_run"};
    if(cached?.diagnostics){plan=cached.diagnostics.plan||plan;providerStatus=cached.diagnostics.providers||providerStatus;}
    const cachedPlannerError=String(cached?.diagnostics?.plan?.error||"");
    if(cached&&(cached.source!=="combined_v117"||/No AI model key configured|model.*no longer available|AI planner failed/i.test(cachedPlannerError))){await db.from("lead_search_cache").delete().eq("cache_key",cacheKey);cached=null;plan={queries:[],provider:"cache_invalidated",fallback:false};providerStatus={tavily:"not_run",exa:"not_run",keelead_github:"not_run",overture_maps:"not_run",wikidata:"not_run"};}
    const rawCandidates:any[]=cached&&Array.isArray(cached.results)?cached.results:[];let cacheHit=!!cached,directoriesExpanded=0,directoryPagesSkipped=0;
    if(!cached){
      const ownerToken=crypto.randomUUID();
      const {data:claimed,error:claimError}=await db.rpc("pf_claim_search_cache",{p_cache_key:cacheKey,p_owner_token:ownerToken,p_lease_seconds:120});
      if(claimError)throw claimError;
      if(!claimed){
        let shared:any=null;
        for(let i=0;i<8;i++){await new Promise(r=>setTimeout(r,1250));const c=await db.from("lead_search_cache").select("results,diagnostics,expires_at,source").eq("cache_key",cacheKey).gt("expires_at",new Date().toISOString()).maybeSingle();if(c.error)throw c.error;if(c.data){shared=c.data;break}}
        if(!shared){await db.from("lead_searches").update({status:"failed",error_message:"An identical search is already running.",diagnostics:{phase:"Merged search is still running",cache_hit:false}}).eq("id",search.id);return json({error:"An identical search is already running. Please retry shortly.",retryable:true},409);}
        rawCandidates.push(...(Array.isArray(shared.results)?shared.results:[]));cacheHit=true;plan=shared.diagnostics?.plan||plan;providerStatus=shared.diagnostics?.providers||providerStatus;
      }else{
      const {data:dailyRows,error:dailyError}=await db.rpc("pf_reserve_daily_search",{p_user_id:user.id,p_daily_limit:100});
      if(dailyError)throw dailyError;
      if(!dailyRows?.[0]?.allowed){await db.rpc("pf_release_search_cache",{p_cache_key:cacheKey,p_owner_token:ownerToken});await db.from("lead_searches").update({status:"failed",error_message:"Daily fresh-search limit reached.",diagnostics:{phase:"Daily limit reached",daily_limit:100,daily_used:dailyRows?.[0]?.used||100}}).eq("id",search.id);return json({error:"You have reached today's 100 fresh-search limit. Cached searches remain available."},429);}
      const globalSearch=pfV87IsGlobalLocation(location);
 const osmPromise=location&&!globalSearch?pfV87Osm(location,niche):Promise.resolve({results:[],error:globalSearch?"Worldwide search: geographic OSM lookup skipped":"No location supplied"});
      plan=await pfV87Plan(niche,location,targetType,keywords,sources,deepSearch);
      await db.from("lead_searches").update({diagnostics:{phase:"Searching selected public sources",plan,cache_hit:false,runner_callback_hash:runnerCallbackHash}}).eq("id",search.id);
      const manufacturerSearch=/computer hardware|computer manufacturer|laptop manufacturer|pc manufacturer|electronics manufacturing|semiconductor|motherboard|computer assembly|hardware manufacturer/i.test(niche);
      const manufacturerQueries=manufacturerSearch?[
        {q:"computer hardware manufacturers official websites OEM ODM companies worldwide -article -blog -news",source:"manufacturer_official_sites"},
        {q:"laptop ODM OEM manufacturers company official website Quanta Compal Wistron Inventec Pegatron",source:"laptop_oem_odm"},
        {q:"computer motherboard manufacturers official company websites Taiwan China worldwide",source:"motherboard_manufacturers"},
        {q:"graphics card GPU manufacturers board partners official company websites",source:"graphics_card_manufacturers"},
        {q:"computer power supply case cooling hardware manufacturers official websites",source:"pc_component_manufacturers"},
        {q:"computer server workstation hardware manufacturers official company websites worldwide",source:"server_hardware_manufacturers"},
        {q:"semiconductor processor CPU chip manufacturers official company websites worldwide",source:"semiconductor_manufacturers"},
        {q:"electronics contract manufacturers computer assembly OEM ODM official websites China Taiwan",source:"electronics_oem_china_taiwan"},
        {q:"computer hardware manufacturers OEM ODM factories Japan South Korea India official websites",source:"electronics_oem_asia"},
        {q:"computer hardware manufacturers OEM ODM factories Europe United States official websites",source:"electronics_oem_west"},
        {q:"industrial PC embedded computer manufacturers official company websites worldwide",source:"industrial_computer_manufacturers"},
        {q:"barebone laptop notebook chassis manufacturers ODM official websites worldwide",source:"notebook_odm"}
      ]:null;
      const queryList=manufacturerQueries||((plan.queries||[]).slice(0,deepSearch?6:4));
      const searchQueryList=queryList.slice(0,manufacturerSearch?(deepSearch?12:8):(deepSearch?6:3));
      const batches:any[]=[];
      providerStatus={tavily:"not_configured",exa:"not_configured",keelead_github:"not_run",overture_maps:"not_run",wikidata:"not_run",tavily_calls:0,exa_calls:0,queries_used:searchQueryList.length};
      const keeleadQuery=[niche,...keywords].filter(Boolean).join(" ");
      const isTechNiche=/software|web developer|web development|technology|tech|it services|app developer|artificial intelligence|\bAI\b|machine learning|cybersecurity|data science|programming/i.test(niche);
      const keeleadPromise=isTechNiche&&["businesses","both"].includes(targetType)?pfV87KeeLeadGithub(keeleadQuery,location,authHeader):Promise.resolve({results:[],status:"skipped"});
      for(let queryIndex=0;queryIndex<searchQueryList.length;queryIndex++){
        if(queryIndex>0)await wait(1000);
        const item=searchQueryList[queryIndex];
        const runs=await Promise.all(["tavily","exa"].map(async provider=>({provider,result:await pfV87Provider(provider,item.q,db,user.id,monthStart,budget)})));
        const merged=new Map<string,any>();
        for(const run of runs){
          const {provider,result}=run;
          providerStatus[provider]=result.status;
          if(result.status==="working")providerStatus[provider+"_calls"]=Number(providerStatus[provider+"_calls"]||0)+1;
          for(const x of result.results||[]){
            if(!x.link||pfV87Adult(x.link+" "+x.title+" "+x.snippet))continue;
            if(!merged.has(x.link))merged.set(x.link,{title:x.title||x.link,link:x.link,snippet:x.snippet||"",search_provider:provider});
          }
        }
        batches.push({...item,results:[...merged.values()],provider:"Tavily + Exa",status:merged.size?"working":"empty"});
      }
      osm=await osmPromise;
      const runnerUrls=[...new Set(batches.flatMap((batch:any)=>(batch.results||[]).map((item:any)=>item.link).filter((url:any)=>{if(typeof url!=="string"||!/^https?:\/\//i.test(url))return false;const u=safePublicUrl(url);return !!u&&!pfV87IsSocialProfile(url)&&!isDirectoryHost(u.hostname)})))].slice(0,6);
      const runnerUsernames=[...new Set(batches.flatMap((batch:any)=>(batch.results||[]).map((item:any)=>{
        const u=safePublicUrl(String(item.link||""));if(!u)return null;
        const host=u.hostname.toLowerCase().replace(/^www\./,"");
        if(!/(^|\.)(instagram\.com|facebook\.com|tiktok\.com|linkedin\.com|pinterest\.com|reddit\.com|youtube\.com|x\.com|twitter\.com)$/.test(host))return null;
        const part=u.pathname.split("/").filter(Boolean)[0]||"";
        if(!part||/^(p|reel|reels|stories|watch|share|hashtag|explore|company|in|channel|c)$/i.test(part))return null;
        return part.replace(/^@/,"").slice(0,80);
      }).filter(Boolean)))].slice(0,3);
      const [keeleadResult,overtureResult,wikidataResult]=await Promise.all([keeleadPromise,["businesses","both"].includes(targetType)?pfV87Overture(niche,location,osm?.bounds,search.id,runnerCallbackToken,db,runnerUrls,runnerUsernames):Promise.resolve({results:[],status:"skipped"}),["businesses","both"].includes(targetType)?pfV87Wikidata(niche,location):Promise.resolve({results:[],status:"skipped"})]);
      overture=overtureResult;wikidata=wikidataResult;
      providerStatus.keelead_github=keeleadResult.status;providerStatus.overture_maps=overture.status;providerStatus.python_discovery_runner=overture.runner_status||"not_run";providerStatus.wikidata=wikidata.status;
      if(keeleadResult.results?.length)rawCandidates.push(...keeleadResult.results.map((item:any)=>({...item,query:keeleadQuery})));
      if(overture.results?.length)rawCandidates.push(...overture.results);
      const socialDiscovery= overture.python_runner?.social_discovery;
      const socialCandidates=Array.isArray(socialDiscovery?.results)?socialDiscovery.results:[];
      if(socialCandidates.length)rawCandidates.push(...socialCandidates.filter((item:any)=>item&&typeof item.title==="string"&&typeof item.website==="string"&&/^https?:\/\//i.test(item.website)&&typeof item.source_url==="string"&&/^https?:\/\//i.test(item.source_url)).map((item:any)=>({
        title:item.title.slice(0,180),link:item.website,website:item.website,source_url:item.source_url,
        email:typeof item.email==="string"?cleanEmail(item.email):null,location:item.location||location,
        snippet:String(item.snippet||"").slice(0,900),source:"social_media",search_provider:"SocialFetch / "+String(item.platform||"public social"),
        search_source:"social_discovery",confidence:Number(item.confidence||0.4)
      })));
      if(wikidata.results?.length)rawCandidates.push(...wikidata.results);
      for(const x of (osm.results||[]).slice(0,30))rawCandidates.push({title:x.title,link:x.website||x.link,source_url:x.link,email:x.email,snippet:x.snippet,source:"openstreetmap",phone:x.phone,website:x.website,location:x.location,osm_id:x.osm_id});
      await db.from("lead_searches").update({diagnostics:{phase:"Qualifying candidates",plan,providers:providerStatus,osm_count:(osm.results||[]).length,overture_count:(overture.results||[]).length,wikidata_count:(wikidata.results||[]).length,queries_made:searchQueryList.length,source_counts:batches.map(b=>({source:b.source,count:(b.results||[]).length,status:b.status})),...(overture.python_runner?.received_at?{python_runner:overture.python_runner}:{runner_callback_hash:runnerCallbackHash})}}).eq("id",search.id);
      for(const batch of batches)for(const result of batch.results||[]){if(!result.link||pfV87Adult(result.link+" "+result.title+" "+result.snippet))continue;rawCandidates.push({title:result.title||result.link,link:result.link,snippet:result.snippet||"",source:sourceFor(result.link),query:batch.q,search_source:batch.source,search_provider:batch.provider})}
      const directoryTargets=batches.flatMap(batch=>(batch.results||[]).filter(result=>{const u=safePublicUrl(result.link);return !!u&&directoryResult(result,u)}).map(result=>({batch,result}))).slice(0,manufacturerSearch?8:3);
      const directoryRuns=await Promise.all(directoryTargets.map(async ({batch,result})=>{directoryPagesSkipped++;try{return {batch,result,businesses:await extractDirectoryBusinesses(result)}}catch(e){console.warn("Directory expansion skipped",String(e));return {batch,result,businesses:[]}}}));
      for(const run of directoryRuns)for(const biz of run.businesses){if(!biz.title)continue;directoriesExpanded++;rawCandidates.push({title:biz.title,link:biz.link||biz.profile_url||null,profile_url:biz.profile_url||null,email:biz.email||null,snippet:biz.snippet||run.result.snippet||"",listing_url:biz.listing_url||run.result.link,source:biz.source||(biz.link?"website":"directory"),search_source:"directory_extracted",search_provider:run.batch.provider})}
      const cacheable=rawCandidates.filter((item:any)=>pfV87MatchesNiche(item,niche)&&!pfV87IsEditorialOrMedia(item)&&(targetType!=="businesses"||pfV87LocationEvidence(item,location)));
      if(cacheable.length>=3){
        const {error:cacheWriteError}=await db.from("lead_search_cache").upsert({cache_key:cacheKey,niche_norm:niche.toLowerCase(),city_norm:location.toLowerCase(),state_norm:"",country_norm:"",source:"combined_v117",results:cacheable.slice(0,manufacturerSearch?500:180),diagnostics:{plan,providers:providerStatus,osm_count:(osm.results||[]).length,overture_count:(overture.results||[]).length,wikidata_count:(wikidata.results||[]).length},created_at:new Date().toISOString(),expires_at:new Date(Date.now()+3*86400000).toISOString()},{onConflict:"cache_key"});
        if(cacheWriteError)throw cacheWriteError;
      }
      await db.rpc("pf_release_search_cache",{p_cache_key:cacheKey,p_owner_token:ownerToken});
      }
    }
    const byKey=new Map<string,any>(),seenCandidateKeys=new Set<string>(),rejectionReasons:Record<string,number>={};let pagesRead=0;
    const candidatePool=manufacturerSearch?[...rawCandidates.filter((x:any)=>x.search_source==="directory_extracted"),...rawCandidates.filter((x:any)=>x.search_source!=="directory_extracted")]:rawCandidates;
    const inspectionTargets=candidatePool.slice(0,manufacturerSearch?360:36).map((result,index)=>({result:{...result,link:result.website||result.link},index})).filter(({result})=>(result.source==="website"||!!result.website)&&safePublicUrl(result.link)).slice(0,18);
    const inspectionPages=new Map<number,any>();const inspectQueue=[...inspectionTargets];
    const inspectionWorkers=Array.from({length:6},async()=>{while(inspectQueue.length){const task=inspectQueue.shift();if(!task)break;try{inspectionPages.set(task.index,await inspectWebsite({link:task.result.link,title:task.result.title,snippet:task.result.snippet}));pagesRead++}catch{inspectionPages.set(task.index,{emails:[],website:null,title:task.result.title,description:task.result.snippet})}}});
    await Promise.all(inspectionWorkers);
    const scrapyPages=new Map<string,any>();let scrapyStatus="not_run",scrapyPagesRead=0;
    const pythonRunner=overture.python_runner||null;
    for(const item of (Array.isArray(pythonRunner?.scrapy)?pythonRunner.scrapy:[])){
      const key=websiteKey(item.seed_url||item.page_url);if(!key)continue;
      const previous=scrapyPages.get(key)||{emails:[],phones:[],social_profiles:[]};
      previous.business_name=previous.business_name||item.business_name;previous.title=previous.title||item.title;previous.description=previous.description||item.description;
      previous.emails=[...new Set([...(previous.emails||[]),...(item.emails||[])])];previous.phones=[...new Set([...(previous.phones||[]),...(item.phones||[])])];previous.social_profiles=[...new Set([...(previous.social_profiles||[]),...(item.social_profiles||[])])];
      scrapyPages.set(key,previous);scrapyPagesRead++;
    }
    if(scrapyPagesRead)scrapyStatus="completed_python_runner";
    if(inspectionTargets.length){
      const crawlPayload={urls:inspectionTargets.slice(0,6).map(({result})=>result.link)};
      try{
        const scrapyResponse=await fetch("https://plikoflow.pages.dev/api/crawl",{
          method:"POST",
          headers:{"Authorization":authHeader,"Content-Type":"application/json"},
          body:JSON.stringify(crawlPayload),
          signal:AbortSignal.timeout(75000)
        });
        if(scrapyResponse.ok){
          const scraped=await scrapyResponse.json();
          for(const item of (Array.isArray(scraped.results)?scraped.results:[])){
            const key=websiteKey(item.seed_url||item.page_url);
            if(!key)continue;
            const previous=scrapyPages.get(key)||{emails:[],phones:[],social_profiles:[]};
            previous.business_name=previous.business_name||item.business_name;
            previous.title=previous.title||item.title;
            previous.description=previous.description||item.description;
            previous.emails=[...new Set([...(previous.emails||[]),...(item.emails||[])])];
            previous.phones=[...new Set([...(previous.phones||[]),...(item.phones||[])])];
            previous.social_profiles=[...new Set([...(previous.social_profiles||[]),...(item.social_profiles||[])])];
            scrapyPages.set(key,previous);scrapyPagesRead++;
          }
          scrapyStatus=scrapyPagesRead?"completed":"empty";
        }else{
          scrapyStatus="http_"+scrapyResponse.status;
          console.warn("Direct Scrapy enrichment returned HTTP",scrapyResponse.status);
        }
      }catch(scrapyError){
        scrapyStatus="unavailable";
        console.warn("Scrapy enrichment unavailable; using existing website inspector",String(scrapyError));
      }
    }
    for(const [index,result] of candidatePool.slice(0,manufacturerSearch?360:36).entries()){const url=result.link?safePublicUrl(result.link):null,source=result.source||"website";if(targetType==="businesses"&&url&&(/(^|\.)creator-data\.com$|(^|\.)(modash\.io|hypeauditor\.com|heepsy\.com|favikon\.com|socialblade\.com|collabstr\.com)$/.test(url.hostname.toLowerCase())||/^\/(?:creator|creators|influencer|influencers)\//i.test(url.pathname))){rejectionReasons.creator_directory_profile=(rejectionReasons.creator_directory_profile||0)+1;continue;}if(url&&directoryResult(result,url)&&result.search_source!=="directory_extracted"){rejectionReasons.directory_listing=(rejectionReasons.directory_listing||0)+1;continue;}const inspected=inspectionPages.get(index)||{emails:[],website:result.website||null,title:result.title,description:result.snippet};const scraped=scrapyPages.get(websiteKey(result.link))||{};const runnerUsername=url&&pfV87IsSocialProfile(url.toString())?(url.pathname.split("/").filter(Boolean)[0]||"").replace(/^@/,"").toLowerCase():"";const businessLabel=pfCleanBusinessName(scraped.business_name||inspected.business_name||result.business_name||result.title)||"";const businessSlug=businessLabel.toLowerCase().replace(/[^a-z0-9]/g,"");const runnerSocial=(pythonRunner?.social_profiles||[]).filter((profile:any)=>{const username=String(profile.username||"").toLowerCase().replace(/[^a-z0-9]/g,"");return (runnerUsername&&username===runnerUsername)||(businessSlug.length>=7&&username.length>=6&&(username===businessSlug||username.includes(businessSlug)||businessSlug.includes(username)));}).flatMap((profile:any)=>profile.social_profiles||[]);const page={...inspected,business_name:scraped.business_name||inspected.business_name,title:scraped.title||inspected.title,description:scraped.description||inspected.description,emails:[...(inspected.emails||[]),...(scraped.emails||[])],phones:scraped.phones||[],social_profiles:[...new Set([...(scraped.social_profiles||[]),...runnerSocial.map((item:any)=>item.url).filter(Boolean)])]};if(targetType==="businesses"&&pfV87IsEditorialOrMedia({...result,title:[result.title,page.title].filter(Boolean).join(" "),description:page.description,snippet:[result.snippet,page.description].filter(Boolean).join(" ")})){rejectionReasons.editorial_or_media=(rejectionReasons.editorial_or_media||0)+1;continue;}const email=[result.email,...(page.emails||[])].filter(Boolean).map(cleanEmail).find(Boolean)||null;const website=result.website|| (source==="website"&&url?page.website||url.origin:null);const businessName=pfCleanBusinessName(page.business_name||result.business_name||page.title)||pfCleanBusinessName(result.title)||(targetType==="businesses"?null:(url?pfCleanBusinessName(url.hostname.replace(/^www\\./,"").split(".")[0].replace(/[-_]+/g," ")):null));const evidence=[result.title,businessName,result.snippet,page.description,result.link,result.location].filter(Boolean).join(" ");if(pfV87Adult(evidence)){rejectionReasons.adult_or_unsafe=(rejectionReasons.adult_or_unsafe||0)+1;continue}if(pfV87Conflict(evidence,location)){rejectionReasons.location_conflict=(rejectionReasons.location_conflict||0)+1;continue}const locationMatch=pfV87LocationEvidence({...result,description:page.description,business_name:businessName},location);if(location&&!locationMatch){rejectionReasons.location_not_verified=(rejectionReasons.location_not_verified||0)+1;continue}if(targetType==="businesses"&&(!businessName||pfV87IsGenericBusinessName(businessName,niche)||pfV87IsEditorialOrMedia({...result,title:[result.title,page.title].filter(Boolean).join(" ")})||!pfV87BusinessEvidence(niche,result,businessName,page))){rejectionReasons.not_a_local_business=(rejectionReasons.not_a_local_business||0)+1;continue}const nt=pfV87NicheTerms(niche),hits=pfV87MatchesNiche({title:[result.title,businessName].filter(Boolean).join(" "),snippet:[result.snippet,page.description].filter(Boolean).join(" "),description:page.description,link:result.link,website},niche)?nt.length:0;const score=Math.min(100,20+(nt.length?Math.round(50*hits/nt.length):0)+(keywords.filter(x=>evidence.toLowerCase().includes(x.toLowerCase())).length*5)+(locationMatch?15:0)+(website?7:0)+(email?8:0));if(score<(Number(input.minimum_score)||60)){rejectionReasons.below_relevance_score=(rejectionReasons.below_relevance_score||0)+1;continue}const scrapedPhones=Array.isArray(page.phones)?page.phones:[];const phone=cleanPhone(result.phone)||scrapedPhones.map(cleanPhone).find(Boolean)||cleanPhone((String(evidence).match(/(?:\+?\d[\d\s().-]{7,}\d)/)||[])[0]);const item={user_id:user.id,search_id:search.id,source,source_url:result.source_url||result.link||result.profile_url||result.listing_url,business_name:businessName,email,website,industry:niche,location:result.location||location||null,description:String(page.description||result.snippet||"Public result.").slice(0,1200),email_status:email?"published":"unavailable",confidence:score/100,buying_signals:page.signals||[],buying_signal_score:Math.min(100,(page.signals||[]).reduce((n:any,x:any)=>n+Number(x.score||0),0)*12),raw_result:{title:result.title,snippet:result.snippet,link:result.link,profile_url:result.profile_url||null,query:result.query,search_source:result.search_source,search_provider:result.search_provider,buying_signals:page.signals||[],buying_signal_score:Math.min(100,(page.signals||[]).reduce((n:any,x:any)=>n+Number(x.score||0),0)*12),match_label:score>=75?"Qualified":"Possible match",score,evidence:{niche_hits:hits,niche_terms:nt.length,email_published:!!email,website_found:!!website},why_match:"Matched "+hits+"/"+nt.length+" niche terms"+(email?"; public email found":"")+(website?"; website found":""),contact_info:{phone:phone?[phone]:[],social:[...new Set([...(page.social_profiles||[]),...(String(result.link||"").match(/(?:instagram|facebook|tiktok|linkedin|pinterest|reddit|quora|youtube|x|twitter)\.com\/([^/?#]+)/i)||[]).slice(1)])].slice(0,12)},discovery_method:result.search_source==="directory_extracted"?"directory_page_expansion_and_business_site_crawl":"multi_source_public_search_and_business_site_crawl",listing_url:result.listing_url}};if(!item.business_name)continue;const social=(item.raw_result?.contact_info?.social||[])[0],domainKey=websiteKey(item.website),phoneKey=phone?"phone:"+String(phone).replace(/\D/g,""):"",socialKey=social?"social:"+String(social).toLowerCase():"",keys=[domainKey?"domain:"+domainKey:"",email?"email:"+email:"",phoneKey,socialKey].filter(Boolean);if(!keys.length)keys.push("name:"+item.business_name.toLowerCase()+"|"+String(location||"").toLowerCase());if(!keys.some(k=>seenCandidateKeys.has(k))){keys.forEach(k=>seenCandidateKeys.add(k));byKey.set(keys[0],item)}}
    const enriched=[...byKey.values()].slice(0,manufacturerSearch?120:18);
    const candidates = enriched;
    const {data:existing,error:existingError}=await db.from("discovered_leads").select("email,website,business_name,location,raw_result").eq("user_id",user.id).limit(5000);if(existingError)throw existingError;
    const existingWebsites=new Set((existing||[]).map((x:any)=>websiteKey(x.website)).filter(Boolean)),existingEmails=new Set((existing||[]).map((x:any)=>String(x.email||"").toLowerCase()).filter(Boolean)),existingNames=new Set((existing||[]).map((x:any)=>String(x.business_name||"").toLowerCase().trim()+"|"+String(x.location||"").toLowerCase().trim())),existingPhones=new Set((existing||[]).flatMap((x:any)=>x.raw_result?.contact_info?.phone||[]).map((x:any)=>String(x).replace(/\D/g,"")).filter(Boolean)),existingSocials=new Set((existing||[]).flatMap((x:any)=>x.raw_result?.contact_info?.social||[]).map((x:any)=>String(x).toLowerCase()).filter(Boolean));
    const fresh:any[]=[];for(const item of enriched){const domain=websiteKey(item.website),email=String(item.email||"").toLowerCase(),nameKey=String(item.business_name||"").toLowerCase().trim()+"|"+String(item.location||"").toLowerCase().trim();const phone=(item.raw_result?.contact_info?.phone||[])[0],phoneKey=phone?String(phone).replace(/\D/g,""):"",social=(item.raw_result?.contact_info?.social||[])[0],socialKey=social?String(social).toLowerCase():"";const duplicate=(domain&&existingWebsites.has(domain))||(email&&existingEmails.has(email))||(phoneKey&&existingPhones.has(phoneKey))||(socialKey&&existingSocials.has(socialKey))||(!domain&&!email&&!phoneKey&&!socialKey&&existingNames.has(nameKey));if(duplicate)continue;fresh.push(item);if(domain)existingWebsites.add(domain);if(email)existingEmails.add(email);if(phoneKey)existingPhones.add(phoneKey);if(socialKey)existingSocials.add(socialKey);if(!domain&&!email&&!phoneKey&&!socialKey)existingNames.add(nameKey);if(fresh.length>=60)break}
    let saved:any[] = [];
    if (fresh.length) {
      const {data,error} = await db.from("discovered_leads").insert(fresh).select("id,source,source_url,business_name,contact_name,email,website,industry,location,description,email_status,confidence,imported_to_prospects,raw_result,created_at");
      if (error) throw error;
      saved = data||[];
    }
    const {data:monthlyProviderUsage}=await db.from("lead_search_provider_monthly_usage").select("provider,successful_calls,free_units_used,paid_cost_usd,month_start").eq("month_start",monthStart);
    const {data:userProviderUsage}=await db.from("lead_search_user_provider_usage").select("provider,successful_calls,estimated_cost_usd").eq("user_id",user.id).eq("month_start",monthStart);
    const diagnostics={phase:"Completed",plan,providers:providerStatus,monthly_provider_usage:monthlyProviderUsage||[],user_provider_usage:userProviderUsage||[],rejection_reasons:rejectionReasons,osm_count:(osm.results||[]).length,overture_count:(overture.results||[]).length,wikidata_count:(wikidata.results||[]).length,cache_hit:cacheHit,cache_ttl_days:3,monthly_budget_usd:budget,paid_overage_enabled:budget>0,source_counts:Object.fromEntries([...byKey.values()].reduce((m,x)=>{m.set(x.source,(m.get(x.source)||0)+1);return m},new Map())),duplicates_skipped:enriched.length-fresh.length,qualified_count:saved.length,needs_contact_count:saved.filter((x:any)=>!x.email).length,queries_made:Number(providerStatus.queries_used||plan.queries?.length||0),pages_read:pagesRead,scrapy_status:scrapyStatus,scrapy_pages_read:scrapyPagesRead,python_runner_status:providerStatus.python_discovery_runner||"not_run",python_overture_count:Number(pythonRunner?.counts?.overture||0),python_scrapy_count:Number(pythonRunner?.counts?.scrapy||0),python_social_usernames_checked:Number(pythonRunner?.counts?.usernames||0),daily_fresh_limit:100};
    if(providerStatus.python_discovery_runner==="dispatched_no_callback")diagnostics.runner_callback_hash=runnerCallbackHash;
    await db.from("lead_searches").update({status:"completed",results_count:saved.length,diagnostics}).eq("id",search.id);
    if(trialSearchClaimed){const {error:trialCompleteError}=await db.rpc("pf_complete_lead_finder_trial",{p_user_id:user.id});if(trialCompleteError)throw trialCompleteError;}
    return json({search_id:search.id,results:saved.map((lead:any)=>({...lead,phone:(lead.raw_result?.contact_info?.phone||[])[0]||null,raw_result:undefined})),total_found:enriched.length,saved_count:saved.length,needs_contact_count:saved.filter((x:any)=>!x.email).length,duplicates_skipped:enriched.length-fresh.length,directory_pages_skipped:directoryPagesSkipped,directory_businesses_expanded:directoriesExpanded,queries_made:diagnostics.queries_made,pages_read:pagesRead,cache_hit:cacheHit,monthly_search_usage:monthlySearchUsage,diagnostics,source_diagnostics:Object.entries(diagnostics.source_counts).map(([source,count])=>({source,lead_count:count,status:"working"})),widened:[],note:"Only public evidence is used. Contact details are never fabricated."});
  } catch (error) {
    if(reservedCreditTransactionId){try{const cleanup=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});const {error:refundError}=await cleanup.rpc("pf_refund_lead_search_credit",{p_transaction_id:reservedCreditTransactionId,p_reason:"Lead Finder search failed before completion"});if(refundError)console.error("Lead Finder credit refund failed",refundError);}catch(refundError){console.error("Lead Finder credit refund failed",refundError)}}
    if(trialSearchClaimed&&trialUserId){try{const cleanup=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});await cleanup.rpc("pf_release_lead_finder_trial",{p_user_id:trialUserId});}catch(_){}}
    console.error("lead-finder error",error);
    if(activeSearchId){
      try{
        const cleanup=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
        await cleanup.from("lead_searches").update({status:"failed",error_message:error instanceof Error?error.message:"Lead search failed.",diagnostics:{phase:"Failed",message:"The search stopped before completion. Please retry."}}).eq("id",activeSearchId);
      }catch(cleanupError){console.error("Could not mark failed lead search",cleanupError)}
    }
    return json({error:"Lead Finder could not complete this search. Please try again shortly.",retryable:true},500);
  }
});