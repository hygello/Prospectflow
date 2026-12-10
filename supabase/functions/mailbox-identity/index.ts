import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.120.0";
import {ImageMagick,initializeImageMagick,MagickFormat,MagickReadSettings} from "npm:@imagemagick/magick-wasm@0.0.46";
const wasmBytes=await Deno.readFile(new URL("magick.wasm",import.meta.resolve("npm:@imagemagick/magick-wasm@0.0.46")));
await initializeImageMagick(wasmBytes);
const SUPABASE_URL=Deno.env.get("SUPABASE_URL")!,ANON=Deno.env.get("SUPABASE_ANON_KEY")!,ROOT=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors={"Access-Control-Allow-Origin":"https://prospectflow-solutions.onrender.com","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const out=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const byteLength=(s:string)=>new TextEncoder().encode(s).length;
function decodeBase64(s:string){const raw=atob(s);return Uint8Array.from(raw,c=>c.charCodeAt(0))}
function inspectWebp(bytes:Uint8Array){
 const riffSize=bytes[4]|(bytes[5]<<8)|(bytes[6]<<16)|(bytes[7]<<24),chunkSize=bytes[16]|(bytes[17]<<8)|(bytes[18]<<16)|(bytes[19]<<24);
 if(bytes.length<30||riffSize+8!==bytes.length||chunkSize+20+(chunkSize&1)!==bytes.length||String.fromCharCode(...bytes.slice(0,4))!=="RIFF"||String.fromCharCode(...bytes.slice(8,12))!=="WEBP"||String.fromCharCode(...bytes.slice(12,16))!=="VP8 ")throw Error("Only genuine, static WebP images are accepted. Re-save the picture as WebP and try again.");
 if(bytes[23]!==0x9d||bytes[24]!==0x01||bytes[25]!==0x2a)throw Error("The image is malformed or uses an unsupported WebP variant.");
 const width=(bytes[26]|((bytes[27]&0x3f)<<8)),height=(bytes[28]|((bytes[29]&0x3f)<<8));
 if(!width||!height||width>1024||height>1024||width*height>1048576)throw Error("Images must be no larger than 1024 × 1024 pixels.");
}
function normalizeImage(bytes:Uint8Array){
 inspectWebp(bytes);
 const readSettings=new MagickReadSettings({format:MagickFormat.WebP,syncImageWithExifProfile:false});readSettings.setDefine("profile:skip","*");\n return ImageMagick.read(bytes,readSettings,(img)=>{
  if(img.width<1||img.height<1||img.width>1024||img.height>1024||img.width*img.height>1048576)throw Error("Image dimensions exceed the safe processing limit.");
  img.comment=null;img.label=null;if(img.width>=img.height)img.resize(128,Math.max(1,Math.round(128*img.height/img.width)));else img.resize(Math.max(1,Math.round(128*img.width/img.height)),128);
  let result=new Uint8Array();
  for(const quality of [65,50,35,20,10]){img.quality=quality;result=img.write(MagickFormat.WebP,data=>data);if(result.length<=5120)break;}
  if(!result.length||result.length>5120)throw Error("This image cannot be safely compressed below 5 KB.");
  return result;
 });
}
async function validateImages(value:unknown){
 if(!Array.isArray(value)||value.length>3)throw Error("You can upload a maximum of three images.");
 let total=0;const normalized=[];
 for(const item of value){
  const data=String(item?.data_url||""),m=data.match(/^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/);
  if(!m)throw Error("Only static WebP images are accepted. Unsupported or disguised files are rejected.");
  const raw=atob(m[1]),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));total+=bytes.length;
  if(bytes.length>65536||total>196608)throw Error("Image upload exceeds the safe request size.");
  const safe=await normalizeImage(bytes);let binary="";
  for(let i=0;i<safe.length;i++)binary+=String.fromCharCode(safe[i]);
  normalized.push({name:String(item.name||"Image").replace(/[\\/\\\\\u0000-\u001f]/g,"").slice(0,80),type:"image/webp",data_url:"data:image/webp;base64,"+btoa(binary)});
 }
 return normalized;
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return out({error:"Method not allowed."},405);
 const authHeader=req.headers.get("Authorization")||"",token=authHeader.replace(/^Bearer\s+/i,"");
 if(!token)return out({error:"Please sign in again."},401);
 const auth=createClient(SUPABASE_URL,ANON,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:ue}=await auth.auth.getUser(token);
 if(ue||!user)return out({error:"Please sign in again."},401);
 const db=createClient(SUPABASE_URL,ROOT,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const declaredLength=Number(req.headers.get("content-length")||0);if(declaredLength>262144)return out({error:"Image request is too large."},413);const reader=req.body?.getReader();if(!reader)return out({error:"Request body is missing."},400);const chunks:Uint8Array[]=[];let bodySize=0;while(true){const part=await reader.read();if(part.done)break;bodySize+=part.value.length;if(bodySize>262144){await reader.cancel();return out({error:"Image request is too large."},413);}chunks.push(part.value);}const bodyBytes=new Uint8Array(bodySize);let bodyOffset=0;for(const chunk of chunks){bodyBytes.set(chunk,bodyOffset);bodyOffset+=chunk.length;}const b=JSON.parse(new TextDecoder().decode(bodyBytes)),action=String(b.action||"");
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
   const {data:allowed,error:rateError}=await db.rpc("consume_mailbox_identity_rate_limit",{p_user_id:user.id,p_max:8,p_window_seconds:60});if(rateError)throw rateError;if(!allowed)return out({error:"Too many image updates. Please wait a minute and try again."},429);
   const images=await validateImages(b.images);
   const {data:existing,error:ee}=await db.from("mailbox_identities").select("id,images").eq("user_id",user.id).neq("connection_id",connectionId);
   if(ee)throw ee;
   const otherCount=(existing||[]).reduce((n:any,x:any)=>n+(Array.isArray(x.images)?x.images.length:0),0);
   if(otherCount+images.length>3)return out({error:"Your account can store three images in total across all mailboxes."},400);
   const clean=(v:any,max:number)=>String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,max);
   const payload={user_id:user.id,connection_id:connectionId,sender_name:clean(b.sender_name,120),job_title:clean(b.job_title,120),company_name:clean(b.company_name,160),phone:clean(b.phone,60),website:clean(b.website,300),signature_text:clean(b.signature_text,2000),images,updated_at:new Date().toISOString()};
   const {data:saved,error:se}=await db.from("mailbox_identities").upsert(payload,{onConflict:"user_id,connection_id"}).select("*").single();
   if(se)throw se;
   return out({success:true,identity:saved});
  }
  return out({error:"Unknown action."},400);
 }catch(e){return out({error:"The request could not be processed. Check the image file and try again."},400);}
});
