import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
const APP_ORIGIN=(Deno.env.get("APP_ORIGIN")||"").replace(/\/+$/,"");
const cors={"Access-Control-Allow-Origin":APP_ORIGIN,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-pf-cron-secret","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const out=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:cors});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return out(405,{error:"POST required"});
 const root=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY");
 if(!APP_ORIGIN||!root||!url||!anon)return out(500,{error:"Scheduler is not configured."});
 const secret=req.headers.get("x-pf-cron-secret")||"";
 const db=createClient(url,root,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:valid,error:ve}=await db.rpc("pf_validate_scheduler_secret",{p_candidate:secret});
 if(ve||!valid)return out(401,{error:"Invalid scheduler credentials."});
 const now=new Date().toISOString();
 const {data:due,error:de}=await db.from("campaign_sequence_enrollments").select("id,user_id,campaign_id,prospect_id,recipient_email,current_step,next_send_at,last_sent_at,status,deliverability_acknowledged").eq("status","active").lte("next_send_at",now).order("next_send_at",{ascending:true}).limit(20);
 if(de)return out(500,{error:"Could not load due follow-ups."});
 let sent=0,stopped=0,paused=0,failed=0,completed=0;
 for(const e of due||[]){
  try{
   const {data:accountResult}=await db.auth.admin.getUserById(e.user_id);const account=accountResult?.user;const lifetime=String(account?.email||"").toLowerCase()==="bahdboidancer@gmail.com"&&account?.app_metadata?.lifetime_access===true&&account?.app_metadata?.access_grant==="complimentary_lifetime";
   if(!lifetime){const {data:subs,error:subError}=await db.from("subscriptions").select("ends_at").eq("user_id",e.user_id).eq("status","active").order("created_at",{ascending:false}).limit(5);if(subError)throw subError;const active=(subs||[]).some((x:any)=>!x.ends_at||new Date(x.ends_at).getTime()>Date.now());if(!active){await db.from("campaign_sequence_enrollments").update({status:"paused",next_send_at:null,stopped_reason:"Subscription expired. Renew to resume automatic follow-ups.",updated_at:now}).eq("id",e.id).eq("status","active");paused++;continue;}}
   const {data:p,error:pe}=await db.from("prospects").select("id,email,company_name,contact_name,website,industry,location,status").eq("id",e.prospect_id).eq("user_id",e.user_id).maybeSingle();
   if(pe)throw pe;
   if(!p){await db.from("campaign_sequence_enrollments").update({status:"stopped",stopped_reason:"Prospect no longer exists",updated_at:now}).eq("id",e.id);stopped++;continue;}
   const since=e.last_sent_at||e.next_send_at||e.created_at||now;
   const {data:reply,error:re}=await db.from("inbox_messages").select("id").eq("user_id",e.user_id).eq("prospect_id",e.prospect_id).eq("direction","inbound").gte("received_at",since).limit(1).maybeSingle();
   if(re)throw re;
   if(String(p.status||"").toLowerCase()==="replied"||reply){
    await db.from("campaign_sequence_enrollments").update({status:"replied",stopped_reason:"Recipient replied; automatic follow-ups stopped",updated_at:now}).eq("id",e.id).eq("status","active");stopped++;continue;
   }
   const {data:supp,error:se}=await db.from("email_suppressions").select("email").eq("user_id",e.user_id).ilike("email",String(e.recipient_email||p.email||"")).limit(1).maybeSingle();
   if(se)throw se;
   if(supp){await db.from("campaign_sequence_enrollments").update({status:"unsubscribed",stopped_reason:"Recipient is on the suppression list",updated_at:now}).eq("id",e.id);stopped++;continue;}
   const nextStep=Number(e.current_step||0)+1;
   const {data:step,error:ste}=await db.from("campaign_sequence_steps").select("id,step_number,delay_days,subject,body").eq("campaign_id",e.campaign_id).eq("user_id",e.user_id).eq("step_number",nextStep).maybeSingle();
   if(ste)throw ste;
   if(!step){await db.from("campaign_sequence_enrollments").update({status:"completed",stopped_reason:"All configured follow-up steps have been sent",updated_at:now}).eq("id",e.id);completed++;continue;}
   if(!step.subject||!step.body){await db.from("campaign_sequence_enrollments").update({status:"paused",stopped_reason:"Follow-up step is missing a subject or message",updated_at:now}).eq("id",e.id);paused++;continue;}
   const {data:baseCampaign}=await db.from("campaigns").select("name").eq("id",e.campaign_id).eq("user_id",e.user_id).maybeSingle();
   const {data:campaign,error:ce}=await db.from("campaigns").insert({user_id:e.user_id,name:"Follow-up "+nextStep+" · "+String(baseCampaign?.name||"Campaign").slice(0,80),subject:step.subject,body:step.body,status:"draft"}).select("id").single();
   if(ce||!campaign)throw ce||new Error("Could not create follow-up send record");
   const {error:linkError}=await db.from("campaign_prospects").insert({campaign_id:campaign.id,prospect_id:p.id,user_id:e.user_id,status:"queued",personalized_subject:step.subject,personalized_body:step.body,site_insight:"Scheduled follow-up step "+nextStep});
   if(linkError)throw linkError;
   const response=await fetch(url+"/functions/v1/send-email-campaign",{method:"POST",headers:{"Authorization":"Bearer "+root,"apikey":root,"Content-Type":"application/json","x-pf-cron-secret":secret},body:JSON.stringify({campaign_id:campaign.id,internal_scheduler:true,internal_user_id:e.user_id,acknowledge_deliverability:!!e.deliverability_acknowledged}) ,signal:AbortSignal.timeout(55000)});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.success||Number(result.sent||0)<1){
    const needsReview=!!result.requires_confirmation;
    await db.from("campaign_sequence_enrollments").update({status:needsReview?"paused":"active",next_send_at:needsReview?e.next_send_at:new Date(Date.now()+30*60*1000).toISOString(),stopped_reason:needsReview?"Deliverability warnings require review before the follow-up can send":String(result.error||"Follow-up send failed").slice(0,300),last_deliverability_audit:needsReview?(result.audit||null):null,updated_at:new Date().toISOString()}).eq("id",e.id);
    if(needsReview)paused++;else failed++;
    continue;
   }
   const {data:following}=await db.from("campaign_sequence_steps").select("step_number,delay_days").eq("campaign_id",e.campaign_id).eq("user_id",e.user_id).eq("step_number",nextStep+1).maybeSingle();
   const patch:any={current_step:nextStep,last_sent_at:new Date().toISOString(),updated_at:new Date().toISOString(),stopped_reason:null,deliverability_acknowledged:false,last_deliverability_audit:null};
   if(following){patch.next_send_at=new Date(Date.now()+Math.max(1,Number(following.delay_days||1))*86400000).toISOString();patch.status="active";}
   else{patch.next_send_at=null;patch.status="completed";patch.stopped_reason="All configured follow-up steps have been sent";completed++;}
   await db.from("campaign_sequence_enrollments").update(patch).eq("id",e.id).eq("status","active");
   sent+=Number(result.sent||0);
  }catch(err){failed++;console.error("Follow-up enrollment failed",e.id,err instanceof Error?err.message:"unknown");await db.from("campaign_sequence_enrollments").update({next_send_at:new Date(Date.now()+30*60*1000).toISOString(),stopped_reason:"Temporary scheduler error; retry queued",updated_at:new Date().toISOString()}).eq("id",e.id).eq("status","active");}
 }
 return out(200,{success:true,checked:(due||[]).length,sent,stopped,paused,failed,completed,ran_at:now});
});