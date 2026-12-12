import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.120.0";
const SUPABASE_URL=Deno.env.get("SUPABASE_URL")!,ANON=Deno.env.get("SUPABASE_ANON_KEY")!,ROOT=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,BASE=SUPABASE_URL+"/functions/v1/email-oauth";
const APP_ORIGIN=(Deno.env.get("APP_ORIGIN")||"").replace(/\/+$/,"");const cors={"Access-Control-Allow-Origin":APP_ORIGIN,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-supabase-api-version","Access-Control-Allow-Methods":"POST, GET, OPTIONS","Access-Control-Max-Age":"86400","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const te=new TextEncoder(),td=new TextDecoder(),VAULT_KEY=Deno.env.get("EMAIL_VAULT_KEY")||"";
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
async function signState(payload:string,secret:string){const k=await crypto.subtle.importKey("raw",te.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return b64(new Uint8Array(await crypto.subtle.sign("HMAC",k,te.encode(payload))))}
async function encrypt(value:string){if(!VAULT_KEY)throw new Error("EMAIL_VAULT_KEY is not configured.");const h=await crypto.subtle.digest("SHA-256",te.encode("prospectflow-email-vault-v1:"+VAULT_KEY)),k=await crypto.subtle.importKey("raw",h,"AES-GCM",false,["encrypt"]),iv=crypto.getRandomValues(new Uint8Array(12)),ct=await crypto.subtle.encrypt({name:"AES-GCM",iv},k,te.encode(value)),all=new Uint8Array(12+ct.byteLength);all.set(iv);all.set(new Uint8Array(ct),12);return btoa(String.fromCharCode(...all))}
async function decryptWithKey(value:string,key:string){const b=Uint8Array.from(atob(value),c=>c.charCodeAt(0)),h=await crypto.subtle.digest("SHA-256",te.encode("prospectflow-email-vault-v1:"+key)),k=await crypto.subtle.importKey("raw",h,"AES-GCM",false,["decrypt"]);return td.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:b.slice(0,12)},k,b.slice(12)))}
async function decrypt(value:string){const keys=[VAULT_KEY,ROOT].filter((x,i,a)=>!!x&&a.indexOf(x)===i);let last:unknown;for(const key of keys){try{return await decryptWithKey(value,key)}catch(e){last=e}}throw last||new Error("Mailbox credentials could not be decrypted.")}
const APP_URL=APP_ORIGIN+"/";
async function pfMailboxPlan(admin:any,userId:string){
 const {data:userResult}=await admin.auth.admin.getUserById(userId);
 const account=userResult?.user;
 const lifetime=String(account?.email||"").toLowerCase()==="bahdboidancer@gmail.com"&&account?.app_metadata?.lifetime_access===true&&account?.app_metadata?.access_grant==="complimentary_lifetime";
 if(lifetime)return {active:true,limit:5};
 const {data:subs,error}=await admin.from("subscriptions").select("price_id,ends_at").eq("user_id",userId).eq("status","active").order("created_at",{ascending:false}).limit(5);
 if(error)throw error;
 const active=(subs||[]).find((x:any)=>!x.ends_at||new Date(x.ends_at).getTime()>Date.now());
 if(!active)return {active:false,limit:0};
 const limits:Record<string,number>={"starter-monthly":1,"professional-monthly":3,"business-monthly":5,"access-1-month":1000,"access-2-months":1000,"access-3-months":1000,"access-6-months":1000,"access-12-months":1000};
 return {active:true,limit:limits[String(active.price_id||"")]||1000};
}
async function pfCanAddMailbox(admin:any,userId:string,provider:string,email:string){
 const plan=await pfMailboxPlan(admin,userId);
 if(!plan.active)return {allowed:false,reason:"Your subscription has expired. Renew to make changes to your workspace."};
 const {data:existing,error:existingError}=await admin.from("email_connections").select("id").eq("user_id",userId).eq("provider",provider).eq("account_email",email.toLowerCase()).maybeSingle();
 if(existingError)throw existingError;
 if(existing)return {allowed:true,limit:plan.limit};
 const {count,error}=await admin.from("email_connections").select("id",{count:"exact",head:true}).eq("user_id",userId).eq("status","connected").in("provider",["gmail","outlook","custom_imap_smtp"]);
 if(error)throw error;
 return {allowed:Number(count||0)<plan.limit,limit:plan.limit,used:Number(count||0)};
}

function returnToApp(params:Record<string,string>){const target=new URL(APP_URL);for(const [k,v] of Object.entries(params))target.searchParams.set(k,v);return new Response(null,{status:302,headers:{...cors,"Location":target.toString(),"Cache-Control":"no-store"}})}
Deno.serve(async(req:Request)=>{
 const u=new URL(req.url);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(!ROOT)return returnToApp({pf_email_connection:"error",message:"Email connection is not configured."});
 const oauthSecret=ROOT;
 
 if(req.method==="POST"){
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,""),auth=createClient(SUPABASE_URL,ANON,{global:{headers:{Authorization:"Bearer "+token}}}),{data:user,error}=await auth.auth.getUser(token);
  if(error||!user.user)return json({error:"Please sign in again."},401);
  const {provider}=await req.json();if(!["gmail","outlook"].includes(provider))return json({error:"Choose Gmail or Outlook."},400);
  const admin=createClient(SUPABASE_URL,ROOT,{auth:{persistSession:false,autoRefreshToken:false}}),plan=await pfMailboxPlan(admin,user.user.id);
  if(!plan.active)return json({error:"Your subscription has expired. Your workspace is read-only until you renew."},403);
  const clientId=Deno.env.get(provider==="gmail"?"GOOGLE_CLIENT_ID":"MICROSOFT_CLIENT_ID");
  if(!clientId)return json({error:provider==="gmail"?"Google OAuth credentials are not configured yet.":"Microsoft OAuth credentials are not configured yet."},503);
  const statePayload=b64(te.encode(JSON.stringify({uid:user.user.id,provider,iat:Date.now(),nonce:crypto.randomUUID()}))),sig=await signState(statePayload,oauthSecret),state=statePayload+"."+sig,redirect=BASE;
  const params=new URLSearchParams({client_id:clientId,redirect_uri:redirect,response_type:"code",response_mode:"query",scope:provider==="gmail"?"openid email profile https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send":"openid profile email offline_access User.Read Mail.ReadWrite Mail.Send",state});
  if(provider==="gmail"){params.set("access_type","offline");params.set("prompt","consent");return json({url:"https://accounts.google.com/o/oauth2/v2/auth?"+params})}
  params.set("prompt","select_account");return json({url:"https://login.microsoftonline.com/common/oauth2/v2.0/authorize?"+params});
 }
 if(req.method==="GET"&&u.searchParams.has("code")){
  try{
   const code=u.searchParams.get("code")!,state=u.searchParams.get("state")||"",parts=state.split(".");if(parts.length!==2)throw Error("Invalid OAuth state.");
   const sig=await signState(parts[0],oauthSecret);if(sig!==parts[1])throw Error("OAuth state verification failed.");
   const payload=JSON.parse(td.decode(Uint8Array.from(atob(parts[0].replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0))));if(Date.now()-payload.iat>10*60*1000)throw Error("This connection request expired. Try again.");
   const provider=payload.provider,clientId=Deno.env.get(provider==="gmail"?"GOOGLE_CLIENT_ID":"MICROSOFT_CLIENT_ID")!,clientSecret=Deno.env.get(provider==="gmail"?"GOOGLE_CLIENT_SECRET":"MICROSOFT_CLIENT_SECRET")!;
   if(!clientId||!clientSecret)throw Error("OAuth client credentials are incomplete.");
   const tokenUrl=provider==="gmail"?"https://oauth2.googleapis.com/token":"https://login.microsoftonline.com/common/oauth2/v2.0/token";
   const tok=await fetch(tokenUrl,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,code,redirect_uri:BASE,grant_type:"authorization_code"})});
   const tokens=await tok.json();if(!tok.ok)throw Error(tokens.error_description||tokens.error||"Could not exchange OAuth code.");
   let email="",name="";
   if(provider==="gmail"){const p=await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile",{headers:{Authorization:"Bearer "+tokens.access_token}});const profile=await p.json();if(!p.ok)throw Error("Could not read Gmail profile.");email=profile.emailAddress}
   else{const p=await fetch("https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName",{headers:{Authorization:"Bearer "+tokens.access_token}});const profile=await p.json();if(!p.ok)throw Error("Could not read Microsoft mailbox profile.");email=profile.mail||profile.userPrincipalName;name=profile.displayName||""}
   const admin=createClient(SUPABASE_URL,ROOT,{auth:{persistSession:false,autoRefreshToken:false}}),mailboxAccess=await pfCanAddMailbox(admin,payload.uid,provider,email);
   if(!mailboxAccess.allowed)throw Error(mailboxAccess.reason||("Your plan allows "+mailboxAccess.limit+" connected mailboxes. Disconnect one before adding another."));
   const {data:conn,error:ce}=await admin.from("email_connections").upsert({user_id:payload.uid,provider,account_email:email.toLowerCase(),display_name:name||provider,status:"connected",capabilities:["inbox_read","inbox_sync","send_email"]},{onConflict:"user_id,provider,account_email"}).select("id").single();if(ce)throw ce;
   let prior:any={};const {data:priorCipher}=await admin.rpc("read_email_provider_secret",{p_connection_id:conn.id,p_user_id:payload.uid});if(priorCipher){try{prior=JSON.parse(await decrypt(priorCipher))}catch{prior={}}}const refreshToken=tokens.refresh_token||prior.refresh_token||"";if(provider==="gmail"&&!refreshToken){await admin.from("email_connections").update({status:"needs_reauth",last_error:"Google did not provide a refresh token. Reconnect Gmail and approve the access screen."}).eq("id",conn.id).eq("user_id",payload.uid);throw Error("Google did not return a refresh token. Select Reconnect Gmail in Settings and approve the Google access screen.");}
   const encrypted=await encrypt(JSON.stringify({access_token:tokens.access_token,refresh_token:refreshToken,expires_at:Date.now()+Number(tokens.expires_in||3600)*1000,token_type:tokens.token_type||prior.token_type,scope:tokens.scope||prior.scope}));
   const {error:se}=await admin.rpc("store_email_provider_secret",{p_connection_id:conn.id,p_user_id:payload.uid,p_secret_ciphertext:encrypted});if(se)throw se;
   return returnToApp({pf_email_connection:"success",provider,email});
  }catch(e){return returnToApp({pf_email_connection:"error",message:"Email connection failed. Please try again from Settings."})}
 }
 if(u.searchParams.has("error"))return returnToApp({pf_email_connection:"error",message:"Email connection was cancelled or denied. Please try again."});
 return new Response("ProspectFlow email OAuth callback",{status:200});
});
