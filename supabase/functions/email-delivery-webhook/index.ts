import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const URL = Deno.env.get("SUPABASE_URL")!;
const ROOT = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const te = new TextEncoder();
const json = (data: unknown, status=200) => new Response(JSON.stringify(data), {status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const b64 = (bytes:Uint8Array) => btoa(String.fromCharCode(...bytes));
const safeEqual = (a:string,b:string) => {const x=te.encode(a),y=te.encode(b);if(x.length!==y.length)return false;let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0;};
async function verifyResend(raw:string,req:Request,secret:string){
 const id=req.headers.get("svix-id")||"",ts=req.headers.get("svix-timestamp")||"",sig=req.headers.get("svix-signature")||"";
 const seconds=Number(ts);if(!id||!ts||!sig||!Number.isFinite(seconds)||Math.abs(Date.now()/1000-seconds)>300)return false;
 const keyText=secret.replace(/^whsec_/,"");let keyBytes:Uint8Array;
 try{const padded=keyText.replace(/-/g,"+").replace(/_/g,"/");keyBytes=Uint8Array.from(atob(padded),c=>c.charCodeAt(0));}catch{return false;}
 const key=await crypto.subtle.importKey("raw",keyBytes,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const signed=new Uint8Array(await crypto.subtle.sign("HMAC",key,te.encode(id+"."+ts+"."+raw)));
 const expected=b64(signed);
 return sig.split(" ").some(part=>{const bits=part.split(",");return bits.length===2&&bits[0]==="v1"&&safeEqual(bits[1],expected);});
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok");
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 if(!URL||!ROOT)return json({error:"Email delivery webhook is not configured"},503);
 try{
  const raw=await req.text(),body=JSON.parse(raw||"{}");
  const resendSecret=Deno.env.get("RESEND_WEBHOOK_SECRET")||"";
  const brevoSecret=Deno.env.get("BREVO_WEBHOOK_SECRET")||"";
  const genericSecret=Deno.env.get("EMAIL_DELIVERY_WEBHOOK_SECRET")||"";
  const resendEvent=String(body.type||body.event||"").toLowerCase();
  let provider="",verified=false;
  if(resendSecret&&req.headers.has("svix-id")){provider="resend";verified=await verifyResend(raw,req,resendSecret);}
  else if(brevoSecret&&safeEqual(req.headers.get("x-brevo-webhook-key")||"",brevoSecret)){provider="brevo";verified=true;}
  else if(genericSecret&&safeEqual(req.headers.get("x-pliko-webhook-secret")||"",genericSecret)){provider=String(body.provider||"").toLowerCase();verified=["resend","brevo"].includes(provider);}
  if(!verified)return json({error:"Invalid webhook signature"},401);
  const data=body.data||body;
  const event=String(body.type||body.event||data.event||"").toLowerCase();
  const bounced=provider==="resend"?["email.bounced","email.complained","email.failed"].includes(event):["hard_bounce","hardbounce","blocked","invalid","spam","complaint","unsubscribed"].includes(event);
  if(!bounced)return json({received:true,ignored:true,event});
  const rawEmail=provider==="resend"?(Array.isArray(data.to)?data.to[0]:data.to||data.email):(data.email||data.recipient||data.to);
  const email=String(rawEmail||"").trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({received:true,ignored:true,reason:"Recipient email missing or invalid"});
  const sender=String(data.from||data.sender?.email||data.sender||"").replace(/^.*<([^>]+)>.*$/,"$1").trim().toLowerCase();
  const messageId=String(data.email_id||data.message_id||data.messageId||data["message-id"]||"");
  const db=createClient(URL,ROOT,{auth:{persistSession:false,autoRefreshToken:false}});
  let matchedUserIds:string[]=[];
  if(messageId){
   const {data:matchedEvents,error:matchedError}=await db.from("email_delivery_events").select("user_id").eq("provider",provider).eq("provider_message_id",messageId).eq("recipient_email",email).limit(20);
   if(matchedError)throw matchedError;
   matchedUserIds=[...new Set((matchedEvents||[]).map((x:any)=>String(x.user_id)))];
  }
  let q=db.from("email_connections").select("id,user_id,provider,account_email").eq("provider",provider).eq("status","connected");
  if(matchedUserIds.length)q=q.in("user_id",matchedUserIds);
  else if(sender.includes("@"))q=q.eq("account_email",sender);
  else return json({received:true,matched:false,reason:"Could not safely match this delivery event to a sending mailbox"});
  const {data:connections,error:connectionError}=await q.limit(20);
  if(connectionError)throw connectionError;
  if(!connections?.length)return json({received:true,matched:false,reason:"No connected mailbox matched this delivery event"});
  const outcomes=[];
  const suppressionReason=event.includes("complain")||event==="spam"?"complaint":"bounce";
  const deliveryStatus=suppressionReason==="complaint"?"complaint":"bounced";
  for(const connection of connections){
   const {error:suppressError}=await db.from("email_suppressions").upsert({user_id:connection.user_id,email,reason:suppressionReason},{onConflict:"user_id,email"});
   if(suppressError)throw suppressError;
   if(messageId){
    const {data:deliveryRows,error:deliveryError}=await db.from("email_delivery_events").select("id,event_data").eq("user_id",connection.user_id).eq("provider",provider).eq("provider_message_id",messageId).eq("recipient_email",email).limit(10);
    if(deliveryError)throw deliveryError;
    for(const row of deliveryRows||[]){
     const {error:updateError}=await db.from("email_delivery_events").update({status:deliveryStatus,error_message:suppressionReason==="complaint"?"Provider reported a spam complaint.":"Provider reported a hard bounce or failed delivery.",event_data:{...(row.event_data||{}),delivery_event:event,bounced_at:new Date().toISOString()}}).eq("id",row.id).eq("user_id",connection.user_id);
     if(updateError)throw updateError;
    }
   }
   outcomes.push({user_id:connection.user_id,suppressed:true});
  }
  return json({received:true,suppressed:outcomes.length,event});
 }catch(error){console.error("email-delivery-webhook failed",error);return json({error:"Could not process delivery event"},500);}
});