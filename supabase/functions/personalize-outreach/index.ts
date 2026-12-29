import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
const APP_ORIGIN=(Deno.env.get("APP_ORIGIN")||"").replace(/\/+$/,"");
const cors = {"Access-Control-Allow-Origin":APP_ORIGIN,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-supabase-api-version","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Content-Type":"application/json"};
const out=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:cors});
function safeUrl(raw:string){let u:URL;try{u=new URL(raw)}catch{return null}if(!["http:","https:"].includes(u.protocol)||u.username||u.password)return null;const h=u.hostname.toLowerCase().replace(/^\[|\]$/g,"");if(!h||h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local")||h.endsWith(".internal")||h.includes(":"))return null;if(/^\d{1,3}(\.\d{1,3}){3}$/.test(h)){const a=h.split(".").map(Number);if(a.some(n=>n>255)||a[0]===0||a[0]===10||a[0]===127||a[0]===169&&a[1]===254||a[0]===172&&a[1]>=16&&a[1]<=31||a[0]===192&&a[1]===168||a[0]===100&&a[1]>=64&&a[1]<=127||a[0]===198&&(a[1]===18||a[1]===19)||a[0]>=224)return null;}u.hash="";return u}
async function readLimited(response:Response,maxBytes:number){const declared=Number(response.headers.get("content-length")||0);if(declared>maxBytes)throw new Error("Website page is too large to inspect");if(!response.body)return (await response.text()).slice(0,maxBytes);const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;while(true){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>maxBytes){await reader.cancel();throw new Error("Website page is too large to inspect")}chunks.push(part.value)}const merged=new Uint8Array(total);let offset=0;for(const chunk of chunks){merged.set(chunk,offset);offset+=chunk.byteLength}return new TextDecoder().decode(merged)}
function decode(s:string){return s.replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n))).replace(/&#x([\da-f]+);/gi,(_,n)=>String.fromCharCode(parseInt(n,16)))}
function cleanHtml(html:string){return decode(html.replace(/<(script|style|noscript|svg|iframe|nav|footer|header|title)[^>]*>[\s\S]*?<\/\1>/gi," ").replace(/<!--([\s\S]*?)-->/g," ").replace(/<\/(p|div|li|h[1-6]|section|article|tr)>/gi,". ").replace(/<[^>]+>/g," ").replace(/\s+/g," ")).slice(0,16000)}
function sentence(text:string,pattern:RegExp){const bits=text.split(/(?<=[.!?])\s+/);return bits.find(x=>pattern.test(x)&&x.length>24&&x.length<260)?.trim()||""}
function cleanBusinessName(raw:string,website:string,title:string,html:string){
 const candidates:string[]=[];const add=(v:any)=>{if(typeof v==="string"&&v.trim())candidates.push(v.trim())};
 for(const tag of html.match(/<meta\b[^>]*>/gi)||[]){const prop=tag.match(/(?:property|name)=["'](?:og:site_name|application-name)["']/i);const content=tag.match(/content=["']([^"']+)["']/i);if(prop&&content)add(decode(content[1]));}
 for(const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
  try{const root=JSON.parse(m[1].replace(/^\s*<!--|-->\s*$/g,""));const walk=(x:any)=>{if(!x||typeof x!=="object")return;if(Array.isArray(x)){x.forEach(walk);return}
   const types=Array.isArray(x["@type"])?x["@type"]:[x["@type"]];
   if(types.some((t:any)=>/organization|localbusiness|medicalbusiness|dentist|professionalservice|store|corporation/i.test(String(t||""))))add(x.name);
   walk(x["@graph"]);walk(x.mainEntity);walk(x.publisher);walk(x.brand);
  };walk(root)}catch{}
 }
 const clean=(value:string)=>{let v=decode(String(value||"")).replace(/\s+/g," ").trim();
  v=v.replace(/^(?:about(?:\s+us)?|contact(?:\s+us)?|welcome(?:\s+to)?|home(?:page)?)[\s:|–—-]*/i,"").trim();
  v=v.replace(/\s*[|–—:]+\s*(?:about(?:\s+us)?|contact(?:\s+us)?|home(?:page)?|official site|welcome|our story|our team).*$/i,"").trim();
  v=v.replace(/\s*[–—-]\s*(?:top|best|trusted|premium|leading|official)\b.*$/i,"").trim();
  if(v.length<2||v.length>90||/^(about(?:\s+us)?|contact(?:\s+us)?|home(?:page)?|welcome|services?|products?|company|business|clinic|dental clinic|official website)$/i.test(v))return "";
  if(/^(best|top|leading|trusted|premium)\s+(dental|medical|health|fashion|business|clinic|company|services?)\b/i.test(v))return "";
  if(/^(dental|medical|health|beauty|fashion|law|accounting|real estate|auto repair|restaurant|hotel)\s+(clinic|centre|center|hospital|shop|store|firm|agency|services?|company|business|practice|in)\b/i.test(v))return "";
  if(/^(about|contact|home|services|blog|news|faq)\b/i.test(v))return "";
  return v;
 };
 for(const value of candidates){const name=clean(value);if(name)return name;}
 const pageTitle=decode(String(title||html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||"").replace(/<[^>]+>/g," "));
 const parts=pageTitle.split(/\s*[|–—:]+\s*|\s+-\s+/).map(x=>x.trim()).filter(Boolean);
 for(const part of parts){const name=clean(part);if(name&&!/\b(?:dental clinic in|best dental|top dental|premium dental|trusted dental|care in|services in|clinic in)\b/i.test(name))return name;}
 const rawClean=clean(raw);if(rawClean&&!/\b(?:about|contact|home|best|top|services)\b/i.test(raw))return rawClean;
 try{const host=new URL(website).hostname.toLowerCase().replace(/^www\./,"");return clean(host.split(".")[0].replace(/[-_]+/g," ").replace(/\b\w/g,x=>x.toUpperCase()))}catch{}
 return "";
}
function pick(items:any[]){const n=new Uint32Array(1);crypto.getRandomValues(n);return items[n[0]%items.length]}
function subjectFor(company:string,category:string){const target=company||category||"your business";return pick(["Question for "+target,"About "+target,"A note for "+target,"Question about "+(category||"your business"),"Contacting "+target])}
async function aiOpener(details:any){
 const prompt="Write one plain, specific opening sentence for a business email. Use only the supplied facts. Mention the business name and one relevant detail when the facts support it. Do not flatter the business, make generic observations, or invent a need, result, relationship, or offer. Return only JSON: {\"opener\":\"...\"}. Facts: "+JSON.stringify(details);
 const gemini=Deno.env.get("GEMINI_API_KEY")||Deno.env.get("GOOGLE_GEMINI_API_KEY")||"";
 if(!gemini)return null;
 try{const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key="+encodeURIComponent(gemini),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0.45,maxOutputTokens:160,responseMimeType:"application/json"}}),signal:AbortSignal.timeout(22000)});const d=await r.json().catch(()=>({}));if(!r.ok)return null;const raw=String(d.candidates?.[0]?.content?.parts?.map((x:any)=>x.text||"").join("")||"").trim(),v=JSON.parse(raw),opener=String(v.opener||"").trim();if(opener&&opener.length<500)return {text:opener,provider:"gemini"}}catch(e){console.warn("Gemini opener unavailable",e)}return null;
}
function parseJsonObject(raw:string){const clean=String(raw||"").replace(/^\u0060{3}(?:json)?\s*/i,"").replace(/\s*\u0060{3}$/,"").trim();const a=clean.indexOf("{"),z=clean.lastIndexOf("}");if(a<0||z<=a)throw new Error("Model did not return JSON");return JSON.parse(clean.slice(a,z+1))}
function chooseApproach(details:any){
 const category=String(details.category||"").toLowerCase(),evidence=String(details.verified_website_detail||"").toLowerCase(),context=String(details.campaign_context||"").toLowerCase();
 const styles=[
  "FORMAT A — Direct and minimal: open with the reason for writing, connect it to one verified fact, then ask one short question. No small talk.",
  "FORMAT B — Observation first: begin with a concrete detail from the prospect's website, explain in one sentence why it made you reach out, then ask a natural question.",
  "FORMAT C — Curiosity-led: start with a thoughtful, specific question about a verified aspect of their business; briefly explain why you are asking. Do not imply they have a problem.",
  "FORMAT D — Context then offer: give a brief reason this particular business is relevant, state the sender's offer plainly if supplied, and ask whether it is worth discussing.",
  "FORMAT E — Conversational note: write like a real person sending a one-to-one note. Use a short opening, one slightly longer explanatory sentence, and a relaxed close. Avoid formal sales-email structure.",
  "FORMAT F — Referral-style: politely ask whether the recipient is the right person for a clearly stated topic, with just enough context to make the question meaningful.",
  "FORMAT G — Insight-led: lead with a useful, verified detail rather than the sender. Make one modest connection to the sender's offer only when the facts support it.",
  "FORMAT H — Ultra-concise: use 3 or 4 short sentences, no throat-clearing, no filler, and a simple yes/no or routing question."
 ];
 let eligible=styles.slice();
 if(!context) eligible=eligible.filter(x=>!x.includes("FORMAT D"));
 if(!evidence) eligible=eligible.filter(x=>!x.includes("FORMAT B")&&!x.includes("FORMAT G"));
 const style=pick(eligible.length?eligible:styles);
 const industry=/clinic|dental|medical|health|hospital|wellness/.test(category)?"Keep the tone especially respectful and avoid assumptions about patient or clinical operations.":/school|education|training/.test(category)?"Keep the tone appropriate for an education decision-maker.":/hotel|travel|hospitality|restaurant|catering/.test(category)?"Use a practical hospitality-aware tone without assuming booking or guest problems.":"";
 return style+" "+industry;
}
function validEmailDraft(v:any,details:any,provider:string){
 const subject=String(v.subject||"").replace(/[\r\n]+/g," ").trim(),body=String(v.body||"").trim(),company=String(details.business_name||"").trim();
 const words=body.split(/\s+/).filter(Boolean).length;
 if(!subject||subject.length>90||subject.split(/\s+/).length>10||body.length<100||body.length>950||words<35||words>125)return null;
 if(/\[[^\]]{2,}\]|\b(insert|placeholder|lorem ipsum|as an ai|dear valued customer)\b/i.test(subject+" "+body))return null;
 if(company&& !body.toLowerCase().includes(company.toLowerCase()))return null;
 if(/\b(I noticed|I came across|caught my attention|hope this email finds you well|synergy|revolutionize|game changer|unlock the power)\b/i.test(body))return null;
 return {subject,body,format:String(v.format||"Research-led").slice(0,40),ai_used:true,ai_provider:provider};
}
async function aiFullEmail(details:any){
 const approach=chooseApproach(details);
 const facts={business_name:details.business_name,industry:details.category,location:details.location,verified_website_detail:details.verified_website_detail,prospect_notes:details.prospect_notes||"",campaign_subject_direction:details.campaign_subject||"",sender_offer:details.campaign_context};
 const prompt="Write a genuinely useful first-contact B2B email using the facts below. This is not a mail-merge exercise.\n"+
 "Approach: "+approach+"\n"+
 "STRICT RULES: Use the exact confirmed business name. Personalize around ONE concrete fact supplied below; if no useful fact exists, do not pretend to have researched one. Use verified_website_detail only as website evidence. Prospect notes are user-supplied context and must never be described as something the website says. Never invent a problem, result, customer, technology, business initiative, relationship, or claim that the recipient needs the sender's offer. Do not flatter. Do not mention SEO titles, search results, or say 'I came across'. No generic opening, fake familiarity, buzzwords, exaggerated claims, or long self-introduction.\n"+
 "If sender_offer is supplied, explain briefly why it is relevant to the verified fact. If sender_offer is empty, do not invent what the sender sells; write a neutral introduction asking whether the recipient is the right person and whether they would be open to receiving a short explanation.\n"+
 "CRITICAL VARIETY RULE: Make the architecture genuinely fit the prospect and offer. Do not default to greeting + website observation + offer + 'is this relevant?'. Vary the opening, order, sentence rhythm and close. Keep it concise (35-90 words). A greeting and sign-off are optional. Subject 2-7 words, plain and specific. Return ONLY JSON with subject, body and format.\nFACTS: "+JSON.stringify(facts);
 const gemini=Deno.env.get("GEMINI_API_KEY")||Deno.env.get("GOOGLE_GEMINI_API_KEY")||"";
 if(!gemini)return {error:"Gemini AI is not configured. Check the Gemini API secret in Supabase before generating emails.",status:503};
 try{
  const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key="+encodeURIComponent(gemini),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0.72,maxOutputTokens:500,responseMimeType:"application/json"}}),signal:AbortSignal.timeout(22000)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok){
   const message=String(d.error?.message||"Gemini could not generate the email.");
   if(r.status===429)return {error:"Gemini's free daily or per-minute quota has been reached. Your draft was not replaced with generic text. Please wait for your quota to reset and try again.",status:429};
   if(r.status===403||r.status===404)return {error:"Gemini API access is unavailable for this model or project. Check your Gemini AI Studio project access and API key.",status:r.status};
   if(r.status===503||r.status===504)return {error:"Gemini is temporarily busy. Please try again shortly.",status:503};
   console.error("Gemini email generation failed",r.status,message);
   return {error:"Gemini could not generate this email right now. Please try again shortly.",status:502};
  }
  const raw=d.candidates?.[0]?.content?.parts?.map((x:any)=>x.text||"").join("")||"";
  const v=validEmailDraft(parseJsonObject(raw),details,"gemini");
  if(v){v.model_version=String(d.modelVersion||"");return v;}
  return {error:"Gemini returned a draft that did not pass PlikoFlow's quality checks. Please generate it again.",status:502};
 }catch(e){
  console.error("Gemini email writer request failed",e);
  return {error:"Gemini did not respond in time. Please try again; no generic fallback email was created.",status:504};
 }
}
async function aiSuggestedReplies(details:any){
 const prompt='Create exactly three concise, natural business-email replies to the incoming message. Use only supplied facts; do not invent promises or details. Return JSON with a replies array of three objects, each having label and text, labelled Warm, Direct, and Next step. Facts: '+JSON.stringify(details);
 const gemini=Deno.env.get("GEMINI_API_KEY")||Deno.env.get("GOOGLE_GEMINI_API_KEY")||"";
 if(!gemini)return {error:"Gemini AI is not configured. Check the Gemini API secret in Supabase.",status:503};
 try{
  const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key="+encodeURIComponent(gemini),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0.55,maxOutputTokens:700,responseMimeType:"application/json"}}),signal:AbortSignal.timeout(22000)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok){
   if(r.status===429)return {error:"Gemini's free quota has been reached. Please wait for it to reset before generating reply suggestions.",status:429};
   if(r.status===403||r.status===404)return {error:"Gemini API access is unavailable for this model or project. Check your AI Studio access and API key.",status:r.status};
   return {error:"Gemini could not generate reply suggestions right now. Please try again shortly.",status:503};
  }
  const raw=String(d.candidates?.[0]?.content?.parts?.map((x:any)=>x.text||"").join("")||"");
  const fence=String.fromCharCode(96).repeat(3),clean=raw.split(fence).join("").trim();
  let obj:any;try{obj=JSON.parse(clean)}catch{return {error:"Gemini returned an invalid reply format. Please try again.",status:502}}
  const rows=Array.isArray(obj.replies)?obj.replies:[];
  const replies=rows.slice(0,3).map((x:any,i:number)=>({label:String(x.label||["Warm","Direct","Next step"][i]),text:String(x.text||"").trim()})).filter((x:any)=>x.text&&x.text.length<1200);
  if(replies.length!==3)return {error:"Gemini's reply suggestions did not pass quality checks. Please try again.",status:502};
  return {replies,ai_used:true,provider:"gemini",model_version:String(d.modelVersion||"")};
 }catch(e){console.error("Gemini reply suggestions failed",e);return {error:"Gemini did not respond in time. Please try again.",status:504}}
}
Deno.serve(async(req:Request)=>{if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return out(405,{error:"Method not allowed"});
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,root=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!root)return out(500,{error:"Service unavailable."});
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");const auth=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}}});const {data:u,error:ue}=await auth.auth.getUser(token);if(ue||!u.user)return out(401,{error:"Sign in again."});
 try{const b=await req.json(),db=createClient(url,root,{auth:{persistSession:false,autoRefreshToken:false}});const lifetime=String(u.user.email||"").toLowerCase()==="bahdboidancer@gmail.com"&&u.user.app_metadata?.lifetime_access===true&&u.user.app_metadata?.access_grant==="complimentary_lifetime";if(!lifetime){const {data:subs,error:subError}=await db.from("subscriptions").select("ends_at").eq("user_id",u.user.id).eq("status","active").order("created_at",{ascending:false}).limit(10);if(subError){console.error("Subscription lookup failed for AI generation");return out(503,{error:"Subscription status could not be verified. Please try again shortly.",code:"SUBSCRIPTION_CHECK_FAILED"});}if(!(subs||[]).some((x:any)=>!x.ends_at||new Date(x.ends_at).getTime()>Date.now()))return out(403,{error:"An active subscription is required to use AI writing and reply suggestions.",code:"SUBSCRIPTION_REQUIRED",read_only:true});}const globalMinute=await db.rpc("pf_take_user_rate_slot",{p_user_id:"00000000-0000-0000-0000-000000000001",p_action:"gemini_project_minute",p_limit:3,p_window_seconds:60});if(globalMinute.error){console.error("Gemini project minute limiter unavailable");return out(503,{error:"Gemini usage protection is temporarily unavailable. Please try again shortly.",code:"GEMINI_RATE_LIMIT_UNAVAILABLE"});}if(!globalMinute.data)return out(429,{error:"PlikoFlow has reached its shared Gemini request rate for this minute. Please try again shortly.",code:"GEMINI_PROJECT_RATE_LIMITED",retry_after_seconds:60});const globalDaily=await db.rpc("pf_take_user_rate_slot",{p_user_id:"00000000-0000-0000-0000-000000000001",p_action:"gemini_project_daily",p_limit:8,p_window_seconds:86400});if(globalDaily.error){console.error("Gemini project daily limiter unavailable");return out(503,{error:"Gemini usage protection is temporarily unavailable. Please try again shortly.",code:"GEMINI_RATE_LIMIT_UNAVAILABLE"});}if(!globalDaily.data)return out(429,{error:"PlikoFlow shared Gemini allowance for today has been reached. Please try again after the daily reset.",code:"GEMINI_PROJECT_DAILY_LIMITED",retry_after_seconds:86400});const burst=await db.rpc("pf_take_user_rate_slot",{p_user_id:u.user.id,p_action:"ai_generation_burst",p_limit:5,p_window_seconds:600});if(burst.error){console.error("AI burst rate limiter unavailable");return out(503,{error:"AI usage protection is temporarily unavailable. Please try again shortly.",code:"AI_RATE_LIMIT_UNAVAILABLE"});}if(!burst.data)return out(429,{error:"You have reached the short-term AI generation limit. Please wait 10 minutes and try again.",code:"AI_RATE_LIMITED",retry_after_seconds:600});const daily=await db.rpc("pf_take_user_rate_slot",{p_user_id:u.user.id,p_action:"ai_generation_daily",p_limit:20,p_window_seconds:86400});if(daily.error){console.error("AI daily rate limiter unavailable");return out(503,{error:"AI usage protection is temporarily unavailable. Please try again shortly.",code:"AI_RATE_LIMIT_UNAVAILABLE"});}if(!daily.data)return out(429,{error:"You have reached your daily AI generation allowance (20 requests). Try again after the limit resets.",code:"AI_DAILY_LIMITED",retry_after_seconds:86400});if(b.action==="suggest_replies"){const messageId=String(b.message_id||"");if(!messageId)return out(400,{error:"Choose an inbox message."});const {data:m,error:me}=await db.from("inbox_messages").select("id,from_email,to_email,subject,text_body,body,prospect_id").eq("id",messageId).eq("user_id",u.user.id).eq("direction","inbound").single();if(me||!m)return out(404,{error:"Inbox message not found."});let prospect:any=null;if(m.prospect_id){const {data:p}=await db.from("prospects").select("company_name,contact_name,industry,location").eq("id",m.prospect_id).eq("user_id",u.user.id).maybeSingle();prospect=p}const generated=await aiSuggestedReplies({sender:m.from_email,recipient:m.to_email,subject:m.subject||"",incoming_message:String(m.text_body||m.body||"").slice(0,5000),business:prospect?.company_name||"",contact_name:prospect?.contact_name||"",industry:prospect?.industry||"",location:prospect?.location||""});if(generated.error)return out(generated.status||503,{error:generated.error});return out(200,{success:true,message_id:m.id,...generated})}const prospectId=String(b.prospect_id||"");if(!prospectId)return out(400,{error:"Choose a prospect."});const {data:p,error}=await db.from("prospects").select("id,user_id,company_name,contact_name,website,industry,location,notes").eq("id",prospectId).eq("user_id",u.user.id).single();if(error||!p)return out(404,{error:"Prospect not found."});
 const target=safeUrl(String(p.website||""));
 let response:Response|null=null,finalUrl=target,title="",meta="",html="",text=String(p.notes||"").slice(0,5000);if(target){for(let hop=0;hop<3;hop++){response=await fetch(finalUrl!.toString(),{redirect:"manual",signal:AbortSignal.timeout(9000),headers:{"User-Agent":"ProspectFlow-WebsiteReview/1.0","Accept":"text/html,application/xhtml+xml"}});if([301,302,303,307,308].includes(response.status)){const loc=response.headers.get("location");if(!loc)break;const next=safeUrl(new URL(loc,finalUrl!).toString());if(!next||next.hostname!==target.hostname)return out(422,{error:"The website redirected to an unsupported address."});finalUrl=next;continue}break}if(!response||!response.ok)return out(422,{error:"The website could not be read. Check that the public page is online."});const type=response.headers.get("content-type")||"";if(!type.includes("text/html")&&!type.includes("application/xhtml+xml"))return out(422,{error:"The prospect website did not return a readable web page."});html=await readLimited(response,900000);title=decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||"").replace(/<[^>]+>/g," ")).trim().slice(0,180);meta=decode(html.match(/<meta[^>]+(?:name|property)=["\x27](?:description|og:description)["\x27][^>]+content=["\x27]([^"\x27]+)/i)?.[1]||"").slice(0,500);text=cleanHtml(html)}const pageLinks=[...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map(m=>({href:m[1],label:m[2].replace(/<[^>]+>/g," ")})).filter(x=>/(faq|frequently|payment|pricing|book|package|wedding|event|service|terms)/i.test(x.href+" "+x.label)).slice(0,4);
 const researchPages:{url:string,text:string}[]=target&&finalUrl?[{url:finalUrl.toString(),text}]:[];
 for(const link of pageLinks){try{
  const pageUrl=safeUrl(new URL(link.href,finalUrl||target||undefined).toString());
  if(!pageUrl||!target||pageUrl.hostname!==target.hostname||pageUrl.pathname===(finalUrl?.pathname||""))continue;
  let pageResponse=await fetch(pageUrl.toString(),{redirect:"manual",signal:AbortSignal.timeout(6500),headers:{"User-Agent":"ProspectFlow-WebsiteReview/1.0","Accept":"text/html,application/xhtml+xml"}});
  let evidenceUrl=pageUrl.toString();
  if([301,302,303,307,308].includes(pageResponse.status)){
   const loc=pageResponse.headers.get("location"),next=loc?safeUrl(new URL(loc,pageUrl).toString()):null;
   if(!next||next.hostname!==target.hostname)continue;
   pageResponse=await fetch(next.toString(),{redirect:"manual",signal:AbortSignal.timeout(6500),headers:{"User-Agent":"ProspectFlow-WebsiteReview/1.0","Accept":"text/html,application/xhtml+xml"}});
   if(!pageResponse.ok||[301,302,303,307,308].includes(pageResponse.status))continue;
   evidenceUrl=next.toString();
  }else if(!pageResponse.ok)continue;
  const pageType=pageResponse.headers.get("content-type")||"";
  if(!pageType.includes("text/html")&&!pageType.includes("application/xhtml+xml"))continue;
  const pageHtml=await readLimited(pageResponse,350000);
  researchPages.push({url:evidenceUrl,text:cleanHtml(pageHtml)});
 }catch{}}
 text=researchPages.map(x=>x.text).join(" ").slice(0,32000);
 const pickEvidence=(pattern:RegExp)=>{for(const page of researchPages){const found=sentence(page.text,pattern);if(found)return {detail:found,url:page.url}}return null};
 const evidence=pickEvidence(/payment|deposit|instal+ment|milestone|balance due|payment plan|due date/i)||pickEvidence(/frequently asked|\bFAQ\b|common questions|questions about/i)||pickEvidence(/book(ing)?|reservation|availability|appointment|consultation/i)||pickEvidence(/packages?|pricing|rates|starting at|included in|services offered/i)||pickEvidence(/offers?|provides?|speciali[sz]es?|serves?|treats?|accepts?/i);
 let insight=evidence?.detail||"",insightUrl=evidence?.url||"";
 if(!insight&&meta){insight=meta;insightUrl=finalUrl?finalUrl.toString():String(p.website||"");}
 const company=cleanBusinessName(p.company_name,String(p.website||""),title,html);
 if(!company)return out(422,{error:"A business name could not be confirmed from the lead or its website."});if(company.toLowerCase()!==String(p.company_name||"").trim().toLowerCase()){const {error:nameUpdateError}=await db.from("prospects").update({company_name:company}).eq("id",p.id).eq("user_id",u.user.id);if(nameUpdateError)throw nameUpdateError;}const campaignContext=String(b.campaign_context||b.campaign_body||"").trim().slice(0,1200),campaignSubject=String(b.campaign_subject||"").trim().replace(/[\\r\\n]+/g," ").slice(0,120);const prospectNotes=String(p.notes||"").trim().slice(0,1000);const details={business_name:company,category:p.industry||"business",location:p.location||"",website:finalUrl?finalUrl.toString():p.website||"",public_description:"",prospect_notes:prospectNotes,verified_website_detail:insight,campaign_context:campaignContext,campaign_subject:campaignSubject};if(!insight&&!prospectNotes&&!campaignContext)return out(422,{error:"There is not enough verified information to write a useful email yet. Add a clear offer or relevant prospect notes and try again."});const generated=await aiFullEmail(details);if(generated.error)return out(generated.status||503,{error:generated.error});return out(200,{success:true,prospect_id:p.id,website:finalUrl?finalUrl.toString():p.website||"",page_title:title,business_name:company,subject:generated.subject,body:generated.body,format:generated.format||"Personalized",site_insight:insight||null,evidence_url:insightUrl||null,evidence_found:!!insight,ai_used:generated.ai_used,ai_provider:generated.ai_provider,ai_model:generated.model_version||null,checked_at:new Date().toISOString()});
 }catch(e){console.error("personalize-outreach request failed");return out(500,{error:"Could not prepare this prospect's message. Try again."})}
});