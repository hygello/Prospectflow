import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.120.0";
const URL=Deno.env.get("SUPABASE_URL")!,ANON=Deno.env.get("SUPABASE_ANON_KEY")!,ROOT=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors={"Access-Control-Allow-Origin":"https://prospectflow-solutions.onrender.com","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const out=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const byteLength=(s:string)=>new TextEncoder().encode(s).length;
function validateImages(value:unknown){
 if(!Array.isArray(value)||value.length>3)throw Error("You can upload a maximum of three images.");
 return value.map((item:any)=>{
  const data=String(item?.data_url||"");
  const m=data.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/);
  if(!m)throw Error("Use a PNG, JPEG, WebP or GIF image.");
  const raw=atob(m[2]);
  if(raw.length>5120)throw Error("Every image must be 5 KB or smaller after compression.");
  return {name:String(item.name||"Image").slice(0,80),type:m[1],data_url:data};
 });
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return out({error:"Method not allowed."},405);
 const authHeader=req.headers.get("Authorization")||"",token=authHeader.replace(/^Bearer\s+/i,"");
 if(!token)return out({error:"Please sign in again."},401);
 const auth=createClient(URL,ANON,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:ue}=await auth.auth.getUser(token);
 if(ue||!user)return out({error:"Please sign in again."},401);
 const db=createClient(URL,ROOT,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const b=await req.json(),action=String(b.action||"");
  if(action==="list"){
   const {data:connections,error:ce}=await db.from("email_connections").select("id,provider,account_email,display_name,status").eq("user_id",user.id).eq("status","connected").in("provider",["gmail","outlook","custom_imap_smtp","resend","brevo"]).order("created_at",{ascending:false});
   if(ce)throw ce;
   const {data:identities,error:ie}=await db.from("mailbox_identities").select("*").eq("user_id",user.id);
   if(ie)throw ie;
   return out({connections:connections||[],identities:identities||[]});
  }
  if(action==="save"){
   const connectionId=String(b.connection_id||"");
   const {data:connection,error:ce}=await db.from("email_connections").select("id").eq("id",connectionId).eq("user_id",user.id).eq("status","connected").maybeSingle();
   if(ce)throw ce;if(!connection)return out({error:"Choose a connected mailbox first."},404);
   const images=validateImages(b.images);
   const {data:existing,error:ee}=await db.from("mailbox_identities").select("id,images").eq("user_id",user.id).neq("connection_id",connectionId);
   if(ee)throw ee;
   const otherCount=(existing||[]).reduce((n:any,x:any)=>n+(Array.isArray(x.images)?x.images.length:0),0);
   if(otherCount+images.length>3)return out({error:"Your account can store three images in total across all mailboxes."},400);
   const clean=(v:any,max:number)=>String(v??"").trim().slice(0,max);
   const payload={user_id:user.id,connection_id:connectionId,sender_name:clean(b.sender_name,120),job_title:clean(b.job_title,120),company_name:clean(b.company_name,160),phone:clean(b.phone,60),website:clean(b.website,300),signature_text:clean(b.signature_text,2000),signature_html:clean(b.signature_html,10000),images,updated_at:new Date().toISOString()};
   const {data:saved,error:se}=await db.from("mailbox_identities").upsert(payload,{onConflict:"user_id,connection_id"}).select("*").single();
   if(se)throw se;
   return out({success:true,identity:saved});
  }
  return out({error:"Unknown action."},400);
 }catch(e){return out({error:e instanceof Error?e.message:"Could not save mailbox identity."},400);}
});
