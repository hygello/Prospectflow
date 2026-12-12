import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.120.0";
let magickRuntime: Promise<any> | null = null;
async function getMagickRuntime(){
 if(!magickRuntime){
  magickRuntime=(async()=>{
   const {ImageMagick,initializeImageMagick,MagickFormat,MagickReadSettings}=await import("npm:@imagemagick/magick-wasm@0.0.46");
   const packageUrl=import.meta.resolve("npm:@imagemagick/magick-wasm@0.0.46");
   const wasmBytes=await Deno.readFile(new URL("magick.wasm",packageUrl));
   await initializeImageMagick(wasmBytes);
   return {ImageMagick,MagickFormat,MagickReadSettings};
  })();
 }
 return await magickRuntime;
}
const SUPABASE_URL=Deno.env.get("SUPABASE_URL")!,ANON=Deno.env.get("SUPABASE_ANON_KEY")!,ROOT=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_ORIGIN=(Deno.env.get("APP_ORIGIN")||"").replace(/\/+$/,"");const cors={"Access-Control-Allow-Origin":APP_ORIGIN,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-supabase-api-version","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const out=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
function decodeBase64(s:string){const raw=atob(s);return Uint8Array.from(raw,c=>c.charCodeAt(0))}
function inspectWebp(bytes:Uint8Array){
 const u32=(o:number)=>bytes[o]|(bytes[o+1]<<8)|(bytes[o+2]<<16)|(bytes[o+3]<<24);
 const tag=(o:number)=>String.fromCharCode(...bytes.slice(o,o+4));
 if(bytes.length<30||tag(0)!=="RIFF"||tag(8)!=="WEBP"||u32(4)+8!==bytes.length)throw Error("Only genuine WebP images are accepted.");
 let offset=12,width=0,height=0,extended=false,frame=false,alpha=false,alphaFlag=false;
 while(offset+8<=bytes.length){
  const kind=tag(offset),size=u32(offset+4),start=offset+8,end=start+size;
  if(size<0||end>bytes.length)throw Error("The image is malformed.");
  if(offset===12&&kind==="VP8X"){
   if(size!==10)throw Error("The image is malformed.");
   const flags=bytes[start];
   if(flags&0xef)throw Error("Images containing embedded metadata, animation or reserved flags are not accepted.");alphaFlag=!!(flags&0x10);
   width=1+bytes[start+4]+(bytes[start+5]<<8)+(bytes[start+6]<<16);
   height=1+bytes[start+7]+(bytes[start+8]<<8)+(bytes[start+9]<<16);
   extended=true;
  }else if(kind==="ALPH"&&extended&&!alpha&&!frame){alpha=true;}
  else if(kind==="VP8 "&&!frame){
   if(size<10||bytes[start+3]!==0x9d||bytes[start+4]!==0x01||bytes[start+5]!==0x2a)throw Error("The image is malformed.");
   const frameWidth=bytes[start+6]|((bytes[start+7]&0x3f)<<8),frameHeight=bytes[start+8]|((bytes[start+9]&0x3f)<<8);
   if(!extended){width=frameWidth;height=frameHeight;}else if(width!==frameWidth||height!==frameHeight)throw Error("The image dimensions are inconsistent.");
   frame=true;
  }else throw Error("Unsupported image chunks, metadata or animation were detected.");
  offset=end+(size&1);
 }
 if(offset!==bytes.length||!frame||alphaFlag!==alpha||!width||!height||width>1024||height>1024||width*height>1048576)throw Error("Images must be static and no larger than 1024 × 1024 pixels.");
}
async function normalizeImage(bytes:Uint8Array){
 inspectWebp(bytes);
 const runtime=await getMagickRuntime(),ImageMagick=runtime.ImageMagick,MagickFormat=runtime.MagickFormat,MagickReadSettings=runtime.MagickReadSettings;
 const readSettings=new MagickReadSettings({format:MagickFormat.WebP,syncImageWithExifProfile:false});readSettings.setDefine("profile:skip","*");
 return await ImageMagick.read(bytes,readSettings,(img)=>{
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
  if(action!=="list"){const lifetime=String(user.email||"").toLowerCase()==="bahdboidancer@gmail.com"&&user.app_metadata?.lifetime_access===true&&user.app_metadata?.access_grant==="complimentary_lifetime";if(!lifetime){const {data:subs,error:subError}=await db.from("subscriptions").select("ends_at").eq("user_id",user.id).eq("status","active").order("created_at",{ascending:false}).limit(5);if(subError)throw subError;if(!(subs||[]).some((x:any)=>!x.ends_at||new Date(x.ends_at).getTime()>Date.now()))return out({error:"Your subscription has expired. Mailbox identity changes are paused until you renew.",code:"SUBSCRIPTION_EXPIRED",read_only:true},403);}}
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
