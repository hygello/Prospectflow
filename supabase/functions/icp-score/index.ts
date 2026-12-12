import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const clean=(v:unknown)=>Array.isArray(v)?v.map(x=>String(x).trim()).filter(Boolean).slice(0,30):[];
const norm=(v:unknown)=>String(v??"").toLowerCase();
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 const url=Deno.env.get("SUPABASE_URL")!, key=Deno.env.get("SUPABASE_ANON_KEY")!;
 const auth=req.headers.get("Authorization")||"";
 if(!auth.startsWith("Bearer "))return reply({error:"Sign in required"},401);
 const db=createClient(url,key,{global:{headers:{Authorization:auth}}});
 const {data:{user},error:userErr}=await db.auth.getUser();
 if(userErr||!user)return reply({error:"Your session is invalid. Sign in again."},401);
 try{
  const body=await req.json();
  const lifetime=String(user.email||"").toLowerCase()==="bahdboidancer@gmail.com"&&user.app_metadata?.lifetime_access===true&&user.app_metadata?.access_grant==="complimentary_lifetime";if(!lifetime){const {data:subs,error:subError}=await db.from("subscriptions").select("ends_at").eq("user_id",user.id).eq("status","active").order("created_at",{ascending:false}).limit(5);if(subError)throw subError;if(!(subs||[]).some((x:any)=>!x.ends_at||new Date(x.ends_at).getTime()>Date.now()))return reply({error:"Your subscription has expired. Your workspace is read-only until you renew.",code:"SUBSCRIPTION_EXPIRED",read_only:true},403);}
  if(body.action==="save_profile"){
   const profile={
    user_id:user.id,
    target_industries:clean(body.target_industries),
    target_locations:clean(body.target_locations),
    keywords:clean(body.keywords),
    excluded_industries:clean(body.excluded_industries),
    excluded_locations:clean(body.excluded_locations),
    excluded_keywords:clean(body.excluded_keywords),
    businesses_only:body.businesses_only!==false,
    minimum_score:Math.max(0,Math.min(100,Number(body.minimum_score??60))),
    enabled:body.enabled!==false,
    updated_at:new Date().toISOString()
   };
   const {data,error}=await db.from("icp_profiles").upsert(profile,{onConflict:"user_id"}).select().single();
   if(error)throw error;
   return reply({profile:data});
  }
  if(body.action!=="score")return reply({error:"Unknown action"},400);
  const type=body.lead_type==="prospect"?"prospect":body.lead_type==="discovered"?"discovered":null;
  const ids=Array.isArray(body.lead_ids)?[...new Set(body.lead_ids.map(String))].slice(0,250):[];
  if(!type||!ids.length)return reply({error:"Choose lead type and at least one lead."},400);
  const {data:profile,error:profileErr}=await db.from("icp_profiles").select("*").eq("user_id",user.id).maybeSingle();
  if(profileErr)throw profileErr;
  if(!profile||!profile.enabled)return reply({error:"Set up and enable your Ideal Customer Profile first."},400);
  const table=type==="prospect"?"prospects":"discovered_leads";
  const {data:leads,error:leadErr}=await db.from(table).select("*").in("id",ids).eq("user_id",user.id);
  if(leadErr)throw leadErr;
  const includes=(arr: string[],value:string)=>arr.some(x=>value.includes(x.toLowerCase()));
  const exact=(arr:string[],value:string)=>arr.some(x=>value.includes(x.toLowerCase()));
  const output=[];
  for(const lead of leads||[]){
   const industry=norm(type==="prospect"?lead.industry:lead.industry);
   const location=norm(lead.location);
   const name=norm(type==="prospect"?lead.company_name:lead.business_name);
   const desc=norm(lead.description);
   const website=norm(lead.website);
   const email=norm(lead.email);
   const hay=[name,industry,location,desc].join(" ");
   let score=0;const matched:string[]=[];const excluded:string[]=[];
   if(profile.target_industries?.length){
    if(exact(profile.target_industries,industry)||includes(profile.target_industries,hay)){score+=30;matched.push("Target industry matched (+30)")}
   }else{score+=15;matched.push("No industry restriction (+15)")}
   if(profile.target_locations?.length){
    if(exact(profile.target_locations,location)){score+=25;matched.push("Target location matched (+25)")}
   }else{score+=10;matched.push("No location restriction (+10)")}
   if(profile.keywords?.length){
    const hits=profile.keywords.filter((k:string)=>hay.includes(k.toLowerCase()));
    if(hits.length){score+=Math.min(25,hits.length*10);matched.push("Keywords: "+hits.join(", "))}
   }else{score+=10;matched.push("No keyword restriction (+10)")}
   if(website){score+=10;matched.push("Website available (+10)")}
   if(email){score+=10;matched.push("Public email available (+10)")}
   for(const term of profile.excluded_industries||[])if(hay.includes(term.toLowerCase()))excluded.push("Excluded industry/term: "+term);
   for(const term of profile.excluded_locations||[])if(location.includes(term.toLowerCase()))excluded.push("Excluded location: "+term);
   for(const term of profile.excluded_keywords||[])if(hay.includes(term.toLowerCase()))excluded.push("Excluded keyword: "+term);
   if(profile.businesses_only&&type==="discovered"&&lead.raw_result?.is_personal_profile===true)excluded.push("Personal profile excluded");
   score=Math.max(0,Math.min(100,score));
   const isExcluded=excluded.length>0;
   const record={user_id:user.id,lead_type:type,lead_id:lead.id,score,qualified:!isExcluded&&score>=Number(profile.minimum_score||60),excluded:isExcluded,matched_rules:matched,exclusion_reasons:excluded,evaluated_at:new Date().toISOString()};
   const {error:saveErr}=await db.from("icp_scores").upsert(record,{onConflict:"user_id,lead_type,lead_id"});
   if(saveErr)throw saveErr;
   output.push(record);
  }
  return reply({evaluated:output.length,results:output});
 }catch(e){console.error("icp-score request failed");return reply({error:"ICP evaluation failed. Please try again."},500)}
});