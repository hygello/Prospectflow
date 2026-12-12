import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"GET, POST, OPTIONS"};
const json = (data: unknown, status=200) => new Response(JSON.stringify(data), {status, headers:{...cors,"Content-Type":"application/json"}});
const html = (body:string) => new Response(body,{headers:{...cors,"Content-Type":"text/html; charset=utf-8"}});
function esc(s:string){return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));}
function localToUtc(date:string,time:string,tz:string){
 const target=Date.parse(date+"T"+time+":00Z");
 let guess=target;
 for(let i=0;i<3;i++){
  const p=new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(guess));
  const m=Object.fromEntries(p.map(x=>[x.type,x.value]));
  const represented=Date.parse(m.year+"-"+m.month+"-"+m.day+"T"+m.hour+":"+m.minute+":00Z");
  guess += target-represented;
 }
 return new Date(guess);
}
function dayKey(date:string,tz:string){
 const d=new Date(date+"T12:00:00Z");
 return new Intl.DateTimeFormat("en-US",{timeZone:tz,weekday:"short"}).format(d).toLowerCase().slice(0,3);
}
function slotsFor(link:any,date:string,bookings:any[]){
 const tz=link.timezone||"Africa/Lagos",key=dayKey(date,tz),ranges=link.weekly_availability?.[key]||[];
 const duration=Number(link.duration_minutes||30),step=duration+Number(link.buffer_minutes||0),out=[];
 for(const range of ranges){
  const start=typeof range==="string"?range.split("-")[0]:range.start;
  const end=typeof range==="string"?range.split("-")[1]:range.end;
  if(!start||!end)continue;
  let cursor=Number(start.slice(0,2))*60+Number(start.slice(3,5)),last=Number(end.slice(0,2))*60+Number(end.slice(3,5));
  while(cursor+duration<=last){
   const hh=String(Math.floor(cursor/60)).padStart(2,"0"),mm=String(cursor%60).padStart(2,"0"),at=localToUtc(date,hh+":"+mm,tz),finish=new Date(at.getTime()+duration*60000);
   const conflict=bookings.some(b=>new Date(b.starts_at).getTime()<finish.getTime()+Number(link.buffer_minutes||0)*60000 && new Date(b.ends_at).getTime()+Number(link.buffer_minutes||0)*60000>at.getTime());
   if(!conflict&&at.getTime()>Date.now())out.push({label:hh+":"+mm,starts_at:at.toISOString(),ends_at:finish.toISOString()});
   cursor+=step;
  }
 }
 return out;
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 const url=new URL(req.url),slug=url.searchParams.get("slug")||"";
 if(!/^[a-z0-9-]{3,80}-[a-f0-9]{32}$/i.test(slug))return json({error:"Booking link not found."},404);
 const supabase=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
 const {data:link,error}=await supabase.from("meeting_booking_links").select("*").eq("slug",slug).eq("enabled",true).maybeSingle();
 if(error||!link)return json({error:"This booking link is unavailable."},404);
 if(req.method==="GET"){
  if(url.searchParams.get("action")==="availability"){
   const date=url.searchParams.get("date")||"";
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return json({error:"Choose a valid date."},400);
   const start=localToUtc(date,"00:00",link.timezone),end=new Date(start.getTime()+48*3600000);
   const {data:bookings}=await supabase.from("meeting_bookings").select("starts_at,ends_at").eq("booking_link_id",link.id).eq("status","confirmed").gte("starts_at",start.toISOString()).lt("starts_at",end.toISOString());
   return json({title:link.title,duration_minutes:link.duration_minutes,timezone:link.timezone,slots:slotsFor(link,date,bookings||[])});
  }
  return html(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(link.title)}</title><style>*{box-sizing:border-box}body{margin:0;background:#090909;color:#fff;font:16px Inter,system-ui;padding:28px 16px}.wrap{max-width:520px;margin:auto}.card{background:#181818;border:1px solid #333;border-radius:20px;padding:22px}h1{font-size:28px;margin:0 0 8px}p{color:#aaa}input,select,textarea,button{width:100%;padding:13px;border-radius:10px;border:1px solid #444;background:#101010;color:white;font:inherit;margin:6px 0}button{background:#fff;color:#000;font-weight:700;border:0;cursor:pointer}.slots{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}.slots button{background:#242424;color:#fff;border:1px solid #444}.slots button.on{border-color:#e5484d}.muted{font-size:13px;color:#999}#msg{white-space:pre-wrap;color:#e6e6e6}</style></head><body><main class="wrap"><div class="card"><h1>${esc(link.title)}</h1><p>${link.duration_minutes} minutes · ${esc(link.timezone)}</p><label>Your name<input id="name" autocomplete="name" required></label><label>Email address<input id="email" type="email" autocomplete="email" required></label><label>Company (optional)<input id="company"></label><label>Note (optional)<textarea id="note" rows="3"></textarea></label><label>Choose a date<input id="date" type="date" min="${new Date().toISOString().slice(0,10)}"></label><div class="slots" id="slots"></div><input id="chosen" type="hidden"><button id="book">Request meeting</button><div id="msg" class="muted"></div></div></main><script>
const date=document.getElementById("date"),slots=document.getElementById("slots"),chosen=document.getElementById("chosen"),msg=document.getElementById("msg");
date.addEventListener("change",async()=>{slots.innerHTML="Loading…";chosen.value="";const r=await fetch("?slug=${encodeURIComponent(slug)}&action=availability&date="+encodeURIComponent(date.value));const d=await r.json();slots.innerHTML="";(d.slots||[]).forEach(s=>{const b=document.createElement("button");b.type="button";b.textContent=s.label;b.onclick=()=>{slots.querySelectorAll("button").forEach(x=>x.classList.remove("on"));b.classList.add("on");chosen.value=s.starts_at};slots.appendChild(b)});if(!(d.slots||[]).length)slots.textContent="No available times for this date.";});
document.getElementById("book").onclick=async()=>{msg.textContent="";if(!document.getElementById("name").value.trim()||!document.getElementById("email").value.includes("@")||!chosen.value){msg.textContent="Enter your name and email, choose a date and select a time.";return}const b=document.getElementById("book");b.disabled=true;b.textContent="Booking…";try{const r=await fetch(location.href,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:document.getElementById("name").value,email:document.getElementById("email").value,company:document.getElementById("company").value,note:document.getElementById("note").value,starts_at:chosen.value})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not book this meeting.");msg.textContent="Meeting confirmed. You can close this page.";slots.innerHTML="";b.textContent="Confirmed";}catch(e){msg.textContent=e.message;b.disabled=false;b.textContent="Request meeting"}};
</script></body></html>`);
 }
 if(req.method==="POST"){
  const {data:accountResult}=await supabase.auth.admin.getUserById(link.user_id);const account=accountResult?.user;const lifetime=String(account?.email||"").toLowerCase()==="bahdboidancer@gmail.com"&&account?.app_metadata?.lifetime_access===true&&account?.app_metadata?.access_grant==="complimentary_lifetime";if(!lifetime){const {data:subs,error:subError}=await supabase.from("subscriptions").select("ends_at").eq("user_id",link.user_id).eq("status","active").order("created_at",{ascending:false}).limit(5);if(subError)return json({error:"Could not validate this booking link."},503);if(!(subs||[]).some((x:any)=>!x.ends_at||new Date(x.ends_at).getTime()>Date.now()))return json({error:"This booking link is temporarily unavailable because its workspace subscription has expired."},410);}
  let body:any;try{body=await req.json()}catch{return json({error:"Invalid booking request."},400)}
  const name=String(body.name||"").trim(),email=String(body.email||"").trim().toLowerCase(),starts=String(body.starts_at||"");
  if(name.length<2||name.length>120||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return json({error:"Enter a valid name and email."},400);
  const startDate=new Date(starts);if(!Number.isFinite(startDate.getTime()))return json({error:"Choose an available time."},400);
  const dateParts=new Intl.DateTimeFormat("en-CA",{timeZone:link.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).format(startDate);
  const date=dateParts.replace(/\//g,"-");
  const {data:existing}=await supabase.from("meeting_bookings").select("starts_at,ends_at").eq("booking_link_id",link.id).eq("status","confirmed").gte("starts_at",new Date(startDate.getTime()-2*3600000).toISOString()).lt("starts_at",new Date(startDate.getTime()+2*3600000).toISOString());
  const available=slotsFor(link,date,existing||[]);
  const slot=available.find(x=>x.starts_at===startDate.toISOString());
  if(!slot)return json({error:"That time is no longer available. Please choose another slot."},409);
  const {data:created,error:createError}=await supabase.from("meeting_bookings").insert({booking_link_id:link.id,user_id:link.user_id,guest_name:name,guest_email:email,guest_company:String(body.company||"").slice(0,160),guest_note:String(body.note||"").slice(0,2000),starts_at:slot.starts_at,ends_at:slot.ends_at,status:"confirmed"}).select("id").single();
  if(createError)return json({error:"That time may have just been booked. Refresh the available times and try another slot."},409);
  return json({ok:true,booking_id:created.id});
 }
 return json({error:"Method not allowed."},405);
});