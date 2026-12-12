import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type, x-supabase-api-version, x-pf-cron-secret, x-pliko-secret, x-pliko-integration","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});
const hex=(buf:ArrayBuffer)=>Array.from(new Uint8Array(buf)).map(x=>x.toString(16).padStart(2,"0")).join("");
const randomSecret=()=>{const b=new Uint8Array(32);crypto.getRandomValues(b);return "pliko_whsec_"+Array.from(b).map(x=>x.toString(16).padStart(2,"0")).join("");};
function safeEndpoint(value:string){
 try{
  const u=new URL(value);
  if(u.protocol!=="https:"||u.username||u.password||!u.hostname||u.hostname.startsWith("[")||u.hostname==="localhost"||u.hostname.endsWith(".localhost")||u.hostname.endsWith(".local")||u.hostname.endsWith(".internal")||u.hostname.endsWith(".test")||u.hostname.endsWith(".invalid")||/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname)||u.hostname==="metadata.google.internal")return false;
  return true;
 }catch{return false;}
}
async function signature(secret:string,timestamp:string,body:string){
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return hex(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(timestamp+"."+body)));
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json(405,{error:"POST required."});
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const authHeader=req.headers.get("Authorization")||"",token=authHeader.replace(/^Bearer\s+/i,"");
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const cronSecret=req.headers.get("x-pf-cron-secret")||"";
 let uid:string|null=null,internal=token===service;
 if(!internal&&cronSecret){
  const {data:valid,error}=await db.rpc("pf_validate_scheduler_secret",{p_candidate:cronSecret});
  internal=!error&&valid===true;
 }
 const inboundSecret=req.headers.get("x-pliko-secret")||"";
 const inboundIntegration=req.headers.get("x-pliko-integration")||"";
 let inbound=false;
 if(!internal&&inboundSecret&&inboundIntegration){
  const {data:hook}=await db.from("crm_webhook_integrations").select("id,user_id").eq("id",inboundIntegration).eq("signing_secret",inboundSecret).eq("enabled",true).maybeSingle();
  if(hook){uid=hook.user_id;inbound=true;}
 }
 if(inbound){
  // A per-integration secret authenticates CRM-to-PlikoFlow updates.
 }else if(internal){
  // Internal service/cron requests are authenticated server-to-server.
  uid=null;
 }else{
  const auth=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await auth.auth.getUser(token);
  if(error||!data.user)return json(401,{error:"Sign in again to manage CRM integrations."});
  uid=data.user.id;
 }
 let b:any;try{b=await req.json()}catch{return json(400,{error:"Invalid JSON body."});}
 const action=String(b.action||"");
 if(inbound&&action!=="inbound_update")return json(403,{error:"This credential is only valid for CRM-to-PlikoFlow prospect updates."});
 if(!inbound&&action==="inbound_update")return json(401,{error:"Use the integration ID and inbound secret headers to authenticate."});
 if(internal&&!["dispatch","worker"].includes(action))return json(403,{error:"Internal access is limited to event dispatch and delivery processing."});
 if(uid&&!internal&&["rotate_secret","inbound_update","create","update","delete","test"].includes(action)){const {data:accountResult}=await db.auth.admin.getUserById(uid);const account=accountResult?.user;const lifetime=String(account?.email||"").toLowerCase()==="bahdboidancer@gmail.com"&&account?.app_metadata?.lifetime_access===true&&account?.app_metadata?.access_grant==="complimentary_lifetime";if(!lifetime){const {data:subs,error:subError}=await db.from("subscriptions").select("ends_at").eq("user_id",uid).eq("status","active").order("created_at",{ascending:false}).limit(5);if(subError)throw subError;if(!(subs||[]).some((x:any)=>!x.ends_at||new Date(x.ends_at).getTime()>Date.now()))return json(403,{error:"This Pliko Flow workspace is read-only until its subscription is renewed.",code:"SUBSCRIPTION_EXPIRED",read_only:true});}}
  if(action==="worker"){
  if(!internal)return json(403,{error:"Internal worker access required."});
  const {data:jobs,error:claimError}=await db.rpc("pf_claim_crm_webhook_deliveries",{p_limit:Math.max(1,Math.min(Number(b.limit)||10,30))});
  if(claimError)return json(500,{error:"Could not claim queued webhook deliveries."});
  let delivered=0,retried=0,failed=0;
  const retryMinutes=[1,5,15,60,360];
  for(const job of jobs||[]){
   const {data:hook,error:hookError}=await db.from("crm_webhook_integrations").select("id,endpoint_url,signing_secret,enabled").eq("id",job.integration_id).maybeSingle();
   if(hookError||!hook||!hook.enabled){
    await db.from("crm_webhook_deliveries").update({status:"failed",last_error:"Webhook integration is missing or disabled.",locked_at:null}).eq("id",job.id);
    failed++;continue;
   }
   const eventId=job.event_id||job.event_payload?.id||job.id;
   const payload=job.event_payload&&Object.keys(job.event_payload).length?job.event_payload:{id:eventId,object:"event",type:job.event_type,created_at:new Date().toISOString(),data:{entity_id:job.entity_id}};
   const body=JSON.stringify(payload),timestamp=String(Math.floor(Date.now()/1000)),sig=await signature(hook.signing_secret,timestamp,body);
   try{
    const response=await fetch(hook.endpoint_url,{method:"POST",redirect:"manual",signal:AbortSignal.timeout(10000),headers:{"Content-Type":"application/json","User-Agent":"PlikoFlow-Webhooks/1.0","X-Pliko-Event":job.event_type,"X-Pliko-Delivery":String(eventId),"X-Pliko-Timestamp":timestamp,"X-Pliko-Signature":"sha256="+sig,"Idempotency-Key":String(eventId)},body});
    const responseText=(await response.text()).slice(0,500),ok=response.status>=200&&response.status<300;
    if(ok){
     const {error}=await db.from("crm_webhook_deliveries").update({status:"delivered",http_status:response.status,response_excerpt:responseText,delivered_at:new Date().toISOString(),last_error:null,locked_at:null}).eq("id",job.id);
     if(error){console.error("Could not persist webhook success",job.id,error.message);retried++;}else delivered++;
    }else{
     const transient=response.status===408||response.status===425||response.status===429||response.status>=500;
     const canRetry=transient&&Number(job.attempt_count)<6;
     const patch:any={status:canRetry?"pending":"failed",http_status:response.status,response_excerpt:responseText,last_error:"HTTP "+response.status,locked_at:null};
     if(canRetry){patch.next_attempt_at=new Date(Date.now()+retryMinutes[Math.min(Number(job.attempt_count)-1,retryMinutes.length-1)]*60000).toISOString();retried++;}else failed++;
     await db.from("crm_webhook_deliveries").update(patch).eq("id",job.id);
    }
   }catch(error){
    const canRetry=Number(job.attempt_count)<6;
    const patch:any={status:canRetry?"pending":"failed",last_error:String(error).slice(0,500),locked_at:null};
    if(canRetry){patch.next_attempt_at=new Date(Date.now()+retryMinutes[Math.min(Number(job.attempt_count)-1,retryMinutes.length-1)]*60000).toISOString();retried++;}else failed++;
    await db.from("crm_webhook_deliveries").update(patch).eq("id",job.id);
   }
  }
  return json(200,{success:true,claimed:(jobs||[]).length,delivered,retried,failed});
 }
 if(action==="rotate_secret"){
  const id=String(b.integration_id||"");
  const secret=randomSecret();
  const {data,error}=await db.from("crm_webhook_integrations").update({signing_secret:secret,updated_at:new Date().toISOString()}).eq("id",id).eq("user_id",uid).select("id").maybeSingle();
  if(error||!data)return json(404,{error:"Webhook integration not found."});
  return json(200,{success:true,signing_secret:secret,secret_notice:"The new secret is shown once. Update your CRM endpoint before using it."});
 }
 if(action==="inbound_update"){
  if(!inbound||!uid)return json(401,{error:"Valid integration credentials required."});
  const prospectId=String(b.prospect_id||b.entity_id||"").trim();
  const email=String(b.email||"").trim().toLowerCase();
  if(!prospectId&&!email)return json(400,{error:"Provide prospect_id or email to identify the prospect."});
  const allowedStatus=["new","qualified","contacted","replied","customer","not_interested"];
  const patch:any={updated_at:new Date().toISOString()};
  if(b.status!==undefined){
   const status=String(b.status).trim().toLowerCase().replace(/[ -]+/g,"_");
   if(!allowedStatus.includes(status))return json(400,{error:"Unsupported status. Use new, qualified, contacted, replied, customer or not_interested."});
   patch.status=status;
  }
  if(b.notes!==undefined)patch.notes=String(b.notes).slice(0,10000);
  if(b.contact_name!==undefined)patch.contact_name=String(b.contact_name).slice(0,200);
  if(b.phone!==undefined)patch.phone=String(b.phone).slice(0,80);
  if(b.email!==undefined){if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json(400,{error:"Invalid email address."});patch.email=email||null;}
  if(Object.keys(patch).length===1)return json(400,{error:"No supported prospect fields were supplied."});
  let lookup=db.from("prospects").select("id").eq("user_id",uid);
  if(prospectId)lookup=lookup.eq("id",prospectId);else lookup=lookup.ilike("email",email);
  const {data:matches,error:lookupError}=await lookup.limit(2);
  if(lookupError)return json(500,{error:"Could not find the matching prospect."});
  if(!matches||matches.length===0)return json(404,{error:"No matching prospect belongs to this PlikoFlow account."});
  if(matches.length>1)return json(409,{error:"More than one prospect has this email. Send prospect_id to update the exact record."});
  const {data:updated,error}=await db.from("prospects").update(patch).eq("id",matches[0].id).eq("user_id",uid).select("id,status,updated_at").single();
  if(error||!updated)return json(500,{error:"Could not update this prospect."});
  return json(200,{success:true,prospect:updated});
 }
 if(action==="list"){
  const {data:items,error}=await db.from("crm_webhook_integrations").select("id,name,endpoint_url,events,enabled,created_at,updated_at").eq("user_id",uid).order("created_at",{ascending:false});
  if(error)return json(500,{error:"Could not load webhook integrations."});
  const ids=(items||[]).map((x:any)=>x.id);
  let deliveries:any[]=[];
  if(ids.length){const r=await db.from("crm_webhook_deliveries").select("id,integration_id,event_type,status,http_status,attempt_count,response_excerpt,last_error,next_attempt_at,last_attempt_at,created_at,delivered_at").eq("user_id",uid).in("integration_id",ids).order("created_at",{ascending:false}).limit(40);if(!r.error)deliveries=r.data||[];}
  return json(200,{integrations:items||[],deliveries});
 }
 if(action==="create"){
  const name=String(b.name||"CRM webhook").trim().slice(0,80)||"CRM webhook",endpoint=String(b.endpoint_url||"").trim();
  if(!safeEndpoint(endpoint))return json(400,{error:"Enter a valid public HTTPS webhook URL."});
  const allowed=["prospect.created","lead.captured"];
  const events=Array.isArray(b.events)?b.events.filter((x:string)=>allowed.includes(x)):allowed;
  if(!events.length)return json(400,{error:"Select at least one event."});
  const secret=randomSecret();
  const {data,error}=await db.from("crm_webhook_integrations").insert({user_id:uid,name,endpoint_url:endpoint,signing_secret:secret,events,enabled:true}).select("id,name,endpoint_url,events,enabled,created_at").single();
  if(error)return json(500,{error:"Could not save this webhook. Please try again."});
  return json(200,{success:true,integration:data,signing_secret:secret,secret_notice:"Copy this signing secret now. It will not be shown again."});
 }
 if(action==="update"){
  const id=String(b.integration_id||""),patch:any={updated_at:new Date().toISOString()};
  if(b.name!==undefined)patch.name=String(b.name).trim().slice(0,80);
  if(b.endpoint_url!==undefined){const endpoint=String(b.endpoint_url).trim();if(!safeEndpoint(endpoint))return json(400,{error:"Enter a valid public HTTPS webhook URL."});patch.endpoint_url=endpoint;}
  if(b.events!==undefined){const allowed=["prospect.created","lead.captured"];patch.events=Array.isArray(b.events)?b.events.filter((x:string)=>allowed.includes(x)):[];if(!patch.events.length)return json(400,{error:"Select at least one event."});}
  if(b.enabled!==undefined)patch.enabled=!!b.enabled;
  const {data,error}=await db.from("crm_webhook_integrations").update(patch).eq("id",id).eq("user_id",uid).select("id,name,endpoint_url,events,enabled,updated_at").maybeSingle();
  if(error||!data)return json(404,{error:"Webhook integration not found."});
  return json(200,{success:true,integration:data});
 }
 if(action==="delete"){
  const {error}=await db.from("crm_webhook_integrations").delete().eq("id",String(b.integration_id||"")).eq("user_id",uid);
  if(error)return json(500,{error:"Could not delete this webhook."});
  return json(200,{success:true});
 }
 if(action==="test"||action==="dispatch"){
  const test=action==="test";
  const ownerId=internal?String(b.user_id||""):String(uid||"");
  if(!ownerId)return json(400,{error:"Missing integration owner."});
  let eventType=test?"webhook.test":String(b.event_type||"");
  let entity:any=null,entityId:string|null=null;
  if(!test){
   entityId=String(b.entity_id||"");
   if(eventType==="prospect.created"){
    const r=await db.from("prospects").select("id,company_name,contact_name,email,website,industry,location,source,status,notes,created_at").eq("id",entityId).eq("user_id",ownerId).maybeSingle();
    if(r.error||!r.data)return json(404,{error:"Prospect not found for this account."});
    entity=r.data;
   }else if(eventType==="lead.captured"){
    const r=await db.from("lead_capture_submissions").select("id,name,email,company,message,website,source_url,icp_score,consent,created_at").eq("id",entityId).eq("user_id",ownerId).maybeSingle();
    if(r.error||!r.data)return json(404,{error:"Captured lead not found for this account."});
    entity=r.data;
   }else return json(400,{error:"Unsupported event type."});
  }
  const {data:hooks,error:hookError}=await db.from("crm_webhook_integrations").select("id,name,endpoint_url,signing_secret,events,enabled").eq("user_id",ownerId).eq("enabled",true);
  if(hookError)return json(500,{error:"Could not load configured webhooks."});
  const selected=(hooks||[]).filter((h:any)=>test?h.id===String(b.integration_id||""):h.events.includes(eventType));
  if(!selected.length)return json(200,{success:true,delivered:0,message:"No enabled webhook is subscribed to this event."});
  if(test){
   const hook=selected[0],eventId=crypto.randomUUID(),payload={id:eventId,object:"event",type:"webhook.test",created_at:new Date().toISOString(),data:{message:"This is a Pliko Flow test event.",integration_id:hook.id}};
   const {error}=await db.from("crm_webhook_deliveries").insert({integration_id:hook.id,user_id:ownerId,event_type:"webhook.test",entity_id:null,status:"pending",attempt_count:0,event_id:eventId,event_payload:payload,next_attempt_at:new Date().toISOString()});
   if(error)return json(500,{error:"Could not queue the test delivery."});
   return json(200,{success:true,queued:1,message:"Test event queued for delivery."});
  }
  const {data:queued,error:queueError}=await db.from("crm_webhook_deliveries").select("id,status").eq("user_id",ownerId).eq("event_type",eventType).eq("entity_id",entityId);
  if(queueError)return json(500,{error:"Could not confirm the queued webhook event."});
  return json(200,{success:true,queued:(queued||[]).length,message:(queued||[]).length?"Event safely queued for background delivery.":"No enabled integration is subscribed to this event."});
 }
 return json(400,{error:"Unknown action."});
});