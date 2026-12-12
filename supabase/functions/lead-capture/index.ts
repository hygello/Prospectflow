import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type, x-supabase-api-version","Access-Control-Allow-Methods":"GET, POST, OPTIONS"};
const json=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});
const esc=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const html=(body:string,status=200)=>new Response(body,{status,headers:{...cors,"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors *"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,root=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!root)return json(500,{error:"Lead capture is not configured."});
 const db=createClient(url,root,{auth:{persistSession:false,autoRefreshToken:false}});
 const embedUrl=(key:string)=>url.replace(/\/+$/,"")+"/functions/v1/lead-capture?key="+encodeURIComponent(key)+"&format=script";
 if(req.method==="GET"){

  const requestUrl=new URL(req.url);
  const key=requestUrl.searchParams.get("key")||"";
  if(requestUrl.searchParams.get("format")==="script"){
   if(!/^[a-f0-9]{24,64}$/i.test(key))return new Response("/* Invalid Pliko Flow form key. */",{status:404,headers:{...cors,"Content-Type":"application/javascript; charset=utf-8"}});
   const endpoint=requestUrl.origin+requestUrl.pathname;
   const js="(function(){var s=document.currentScript;if(!s)return;var key="+JSON.stringify(key)+";var base="+JSON.stringify(endpoint)+";var frame=document.createElement('iframe');frame.src=base+'?key='+encodeURIComponent(key);frame.title=s.getAttribute('data-title')||'Lead capture form';frame.loading='lazy';frame.width='100%';frame.height=s.getAttribute('data-height')||'560';frame.style.cssText='display:block;width:100%;max-width:100%;height:'+frame.height+'px;border:0;border-radius:14px;background:transparent;';frame.setAttribute('loading','lazy');s.parentNode.insertBefore(frame,s.nextSibling);})();";
   return new Response(js,{headers:{...cors,"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"public, max-age=300","X-Content-Type-Options":"nosniff"}});
  }
  const formKey=requestUrl.searchParams.get("key")||"";
  if(!/^[a-f0-9]{24,64}$/i.test(formKey))return html("<!doctype html><title>Form unavailable</title><p>This form link is invalid.</p>",404);
  const {data:f}=await db.from("lead_capture_forms").select("id,name,fields,enabled").eq("public_key",formKey).maybeSingle();
  if(!f||!f.enabled)return html("<!doctype html><title>Form unavailable</title><p>This form is currently unavailable.</p>",404);
  const fields=Array.isArray(f.fields)?f.fields:["name","email","company","message"];
  const inputs=fields.filter((x:string)=>["name","email","company","message","website"].includes(x)).map((x:string)=>{
   const label=x==="name"?"Your name":x==="email"?"Email address":x==="company"?"Company":x==="website"?"Website":"How can we help?";
   const type=x==="email"?"email":"text",required=x==="email"?"required":"";
   return x==="message"?'<label>'+label+'<textarea name="message" rows="4"></textarea></label>':'<label>'+label+'<input name="'+x+'" type="'+type+'" '+required+'></label>';
  }).join("");
  return html(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
  *{box-sizing:border-box}body{margin:0;padding:16px;background:transparent;color:#171717;font:15px/1.45 Inter,system-ui,sans-serif}
  form{max-width:520px;margin:auto;padding:20px;border:1px solid #e5e5e5;border-radius:18px;background:#fff;display:grid;gap:13px}
  h2{font-size:19px;margin:0 0 2px}p{color:#666;margin:0;font-size:13px}
  label{display:grid;gap:6px;font-size:13px;font-weight:600}
  input,textarea{width:100%;padding:12px;border:1px solid #ddd;border-radius:10px;font:inherit;color:#171717;background:#fff}
  button{border:0;border-radius:11px;padding:13px 16px;background:#171717;color:white;font:600 14px inherit;cursor:pointer}
  #status{font-size:13px;color:#555;min-height:18px}.hp{position:absolute;left:-10000px}
  </style></head><body><form id="capture"><h2>${esc(f.name||"Get in touch")}</h2><p>Leave your details and we'll be in touch.</p>${inputs}<label class="hp" aria-hidden="true">Leave this empty<input name="company_website" tabindex="-1" autocomplete="off"></label><label style="display:flex;grid-template-columns:auto 1fr;align-items:center;gap:8px;font-weight:400"><input name="consent" type="checkbox" required style="width:16px;height:16px"> I agree to be contacted about this enquiry.</label><button type="submit">Send enquiry</button><div id="status" role="status"></div></form>
  <script>
  const form=document.getElementById('capture'),status=document.getElementById('status');
  form.addEventListener('submit',async e=>{e.preventDefault();const btn=form.querySelector('button');btn.disabled=true;status.textContent='Sending…';const data=Object.fromEntries(new FormData(form).entries());data.action='submit';data.public_key=${JSON.stringify(key)};data.source_url=document.referrer||'';try{const r=await fetch('https://skwpjtbqanhfngvoniqh.supabase.co/functions/v1/lead-capture?key='+encodeURIComponent(data.public_key),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const j=await r.json();if(!r.ok||!j.success)throw new Error(j.error||'Could not submit.');form.innerHTML='<h2>Thank you.</h2><p>Your details have been sent successfully.</p>'}catch(err){status.textContent=err.message||'Please try again.';btn.disabled=false}});
  </script></body></html>`);
 }
 if(req.method!=="POST")return json(405,{error:"POST required"});
 let b:any;try{b=await req.json()}catch{return json(400,{error:"Invalid request body."})}
 if(b.action==="submit"){
  const key=String(b.public_key||""),email=String(b.email||"").trim().toLowerCase();
  if(String(b.company_website||"").trim())return json(200,{success:true});
  if(!/^[a-f0-9]{24,64}$/i.test(key)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json(400,{error:"Enter a valid email address."});if(!["on","true",true].includes(b.consent))return json(400,{error:"Please agree to be contacted about this enquiry."});
  const {data:f,error:fe}=await db.from("lead_capture_forms").select("id,user_id,enabled").eq("public_key",key).maybeSingle();
  if(fe||!f||!f.enabled)return json(404,{error:"This form is no longer available."});
  const {data:accountResult}=await db.auth.admin.getUserById(f.user_id);const account=accountResult?.user;const lifetime=String(account?.email||"").toLowerCase()==="bahdboidancer@gmail.com"&&account?.app_metadata?.lifetime_access===true&&account?.app_metadata?.access_grant==="complimentary_lifetime";if(!lifetime){const {data:subs,error:subError}=await db.from("subscriptions").select("ends_at").eq("user_id",f.user_id).eq("status","active").order("created_at",{ascending:false}).limit(5);if(subError)return json(500,{error:"Could not validate this form."});if(!(subs||[]).some((x:any)=>!x.ends_at||new Date(x.ends_at).getTime()>Date.now()))return json(410,{error:"This form is temporarily unavailable because its workspace subscription has expired."});}
  const {data:allowed,error:rateError}=await db.rpc("pf_take_capture_rate_slot",{p_form_id:f.id,p_email:email,p_limit:3,p_window_seconds:900});if(rateError)return json(500,{error:"Could not validate this submission. Please try again."});if(!allowed)return json(429,{error:"Too many submissions from this email. Please wait 15 minutes and try again."});const name=String(b.name||"").trim().slice(0,120),company=String(b.company||"").trim().slice(0,160),message=String(b.message||"").trim().slice(0,4000),website=String(b.website||"").trim().slice(0,500);
  const source=String(b.source_url||"").trim();let sourceUrl=null;try{const u=new URL(source);if(["http:","https:"].includes(u.protocol))sourceUrl=u.toString().slice(0,1000)}catch{}
  const {data:submission,error:subError}=await db.from("lead_capture_submissions").insert({form_id:f.id,user_id:f.user_id,name:name||null,email,company:company||null,message:message||null,website:website||null,source_url:sourceUrl,consent:true,followup_status:"pending"}).select("id").single();
  if(subError)return json(500,{error:"Could not save your enquiry. Please try again."});
  const {data:existing}=await db.from("prospects").select("id").eq("user_id",f.user_id).ilike("email",email).limit(1).maybeSingle();
  if(existing){await db.from("prospects").update({updated_at:new Date().toISOString(),notes:message||undefined}).eq("id",existing.id).eq("user_id",f.user_id);}
  else{
   const {error:prospectError}=await db.from("prospects").insert({user_id:f.user_id,company_name:company||name||email,contact_name:name||null,email,website:website||null,source:"Website capture",status:"new",notes:message||null});
   if(prospectError)return json(500,{error:"Your enquiry was saved, but the lead could not be added to the list."});
  }

  try{
   const {data:profile}=await db.from("icp_profiles").select("*").eq("user_id",f.user_id).eq("enabled",true).maybeSingle();
   if(profile){
    const industry="",location="",nameText=String(company||name||"").toLowerCase(),desc=String(message||"").toLowerCase(),websiteText=String(website||"").toLowerCase(),hay=[nameText,industry,location,desc].join(" ");
    const matched:string[]=[],excluded:string[]=[];let score=0;
    const has=(arr:string[],value:string)=>Array.isArray(arr)&&arr.some(x=>value.includes(String(x).toLowerCase()));
    if(profile.target_industries?.length){if(has(profile.target_industries,industry)||has(profile.target_industries,hay)){score+=30;matched.push("Target industry matched (+30)");}}else{score+=15;matched.push("No industry restriction (+15)");}
    if(profile.target_locations?.length){if(has(profile.target_locations,location)){score+=25;matched.push("Target location matched (+25)");}}else{score+=10;matched.push("No location restriction (+10)");}
    if(profile.keywords?.length){const hits=profile.keywords.filter((k:string)=>hay.includes(String(k).toLowerCase()));if(hits.length){score+=Math.min(25,hits.length*10);matched.push("Keywords: "+hits.join(", "));}}else{score+=10;matched.push("No keyword restriction (+10)");}
    if(websiteText){score+=10;matched.push("Website available (+10)");}
    if(email){score+=10;matched.push("Email available (+10)");}
    for(const term of profile.excluded_industries||[])if(hay.includes(String(term).toLowerCase()))excluded.push("Excluded industry/term: "+term);
    for(const term of profile.excluded_locations||[])if(location.includes(String(term).toLowerCase()))excluded.push("Excluded location: "+term);
    for(const term of profile.excluded_keywords||[])if(hay.includes(String(term).toLowerCase()))excluded.push("Excluded keyword: "+term);
    score=Math.max(0,Math.min(100,score));
    const qualified=excluded.length===0&&score>=Number(profile.minimum_score||60);
    const {data:scoredProspect}=await db.from("prospects").select("id").eq("user_id",f.user_id).ilike("email",email).limit(1).maybeSingle();
    if(scoredProspect){
      await db.from("icp_scores").upsert({user_id:f.user_id,lead_type:"prospect",lead_id:scoredProspect.id,score,qualified,excluded:excluded.length>0,matched_rules:matched,exclusion_reasons:excluded,evaluated_at:new Date().toISOString()},{onConflict:"user_id,lead_type,lead_id"});
    }
    if(submission?.id)await db.from("lead_capture_submissions").update({icp_score:score}).eq("id",submission.id).eq("user_id",f.user_id);
   }
  }catch(scoreError){console.warn("Inbound ICP scoring deferred",String(scoreError));}
  try{
   await fetch(url+"/functions/v1/crm-webhooks",{method:"POST",headers:{"Authorization":"Bearer "+root,"apikey":root,"Content-Type":"application/json"},body:JSON.stringify({action:"dispatch",user_id:f.user_id,event_type:"lead.captured",entity_id:submission.id})});
  }catch(webhookError){console.warn("CRM webhook dispatch deferred",String(webhookError));}
  return json(200,{success:true});
 }
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 const auth=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}}});
 const {data:u,error:ue}=await auth.auth.getUser(token);
 if(ue||!u.user)return json(401,{error:"Sign in again to manage your forms."});
 const uid=u.user.id;
 if(b.action!=="list"){const {data:accountResult}=await db.auth.admin.getUserById(uid);const account=accountResult?.user;const lifetime=String(account?.email||"").toLowerCase()==="bahdboidancer@gmail.com"&&account?.app_metadata?.lifetime_access===true&&account?.app_metadata?.access_grant==="complimentary_lifetime";if(!lifetime){const {data:subs,error:subError}=await db.from("subscriptions").select("ends_at").eq("user_id",uid).eq("status","active").order("created_at",{ascending:false}).limit(5);if(subError)return json(500,{error:"Could not verify the subscription."});if(!(subs||[]).some((x:any)=>!x.ends_at||new Date(x.ends_at).getTime()>Date.now()))return json(403,{error:"Your subscription has expired. Lead capture settings are read-only until you renew.",code:"SUBSCRIPTION_EXPIRED",read_only:true});}}
 if(b.action==="list"){
  const {data,error}=await db.from("lead_capture_forms").select("id,name,public_key,fields,enabled,created_at").eq("user_id",uid).order("created_at",{ascending:false});
  if(error)return json(500,{error:"Could not load capture forms."});
  return json(200,{forms:(data||[]).map((form:any)=>({...form,embed_url:embedUrl(form.public_key)}))});
 }
 if(b.action==="create"){
  const name=String(b.name||"Website lead form").trim().slice(0,100)||"Website lead form";
  const {data,error}=await db.from("lead_capture_forms").insert({user_id:uid,name,fields:["name","email","company","message"],enabled:true}).select("id,name,public_key,fields,enabled,created_at").single();
  if(error)return json(500,{error:"Could not create the capture form."});
  return json(200,{success:true,form:{...data,embed_url:embedUrl(data.public_key)}});
 }
 if(b.action==="update"){
  const id=String(b.form_id||"");const patch:any={updated_at:new Date().toISOString()};
  if(b.name!==undefined)patch.name=String(b.name).trim().slice(0,100);
  if(b.enabled!==undefined)patch.enabled=!!b.enabled;
  const {data,error}=await db.from("lead_capture_forms").update(patch).eq("id",id).eq("user_id",uid).select("id,name,public_key,fields,enabled").single();
  if(error||!data)return json(404,{error:"Capture form not found."});
  return json(200,{success:true,form:{...data,embed_url:embedUrl(data.public_key)}});
 }
 return json(400,{error:"Unknown action."});
});