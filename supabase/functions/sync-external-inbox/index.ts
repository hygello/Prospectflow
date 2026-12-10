import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.120.0";
import PostalMime from "npm:postal-mime@2.7.6";
const APP_ORIGIN=(Deno.env.get("APP_ORIGIN")||"").replace(/\/+$/,"");const cors={"Access-Control-Allow-Origin":APP_ORIGIN,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-pf-cron-secret","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const out=(s:number,d:unknown)=>new Response(JSON.stringify(d),{status:s,headers:cors});
const te=new TextEncoder(),td=new TextDecoder();
async function crypt(v:string,key:string,mode:"encrypt"|"decrypt",legacyKey?:string){const run=async(secret:string,action:"encrypt"|"decrypt")=>{const h=await crypto.subtle.digest("SHA-256",te.encode("prospectflow-email-vault-v1:"+secret)),k=await crypto.subtle.importKey("raw",h,"AES-GCM",false,[action]);if(action==="encrypt"){const iv=crypto.getRandomValues(new Uint8Array(12)),ct=await crypto.subtle.encrypt({name:"AES-GCM",iv},k,te.encode(v)),bytes=new Uint8Array(12+ct.byteLength);bytes.set(iv);bytes.set(new Uint8Array(ct),12);return btoa(String.fromCharCode(...bytes));}const bytes=Uint8Array.from(atob(v),c=>c.charCodeAt(0));return td.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12)},k,bytes.slice(12)));};if(mode==="encrypt"){if(!key)throw new Error("EMAIL_VAULT_KEY is not configured.");return await run(key,"encrypt");}const keys=[key,legacyKey].filter((x,i,a)=>!!x&&a.indexOf(x)===i);let last:unknown;for(const candidate of keys){try{return await run(candidate,"decrypt")}catch(e){last=e}}throw last||new Error("Mailbox credentials could not be decrypted.");}
function emails(value:string){return [...String(value||"").matchAll(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)].map(x=>x[0].toLowerCase())}
function normId(v:string){return String(v||"").trim().replace(/^<|>$/g,"").toLowerCase()}
function hval(headers:any[],name:string){return String(headers?.find(x=>String(x.name||"").toLowerCase()===name.toLowerCase())?.value||"").trim()}
function formatPostalAddresses(value:any,fallback:string=""):string{
 const values=Array.isArray(value)?value:(value===null||value===undefined?[]:[value]);
 const formatted=values.map((entry:any)=>{
  if(typeof entry==="string")return entry.trim();
  if(!entry||typeof entry!=="object")return "";
  if(Array.isArray(entry.group)&&entry.group.length)return formatPostalAddresses(entry.group);
  const address=String(entry.address||"").trim(),name=String(entry.name||"").trim();
  return address?(name?name+" <"+address+">":address):name;
 }).filter(Boolean).join(", ");
 return formatted||fallback||"";
}
function gmailBody(payload:any):string{
 if(payload?.body?.data){const raw=atob(payload.body.data.replace(/-/g,"+").replace(/_/g,"/"));return td.decode(Uint8Array.from(raw,c=>c.charCodeAt(0)))}
 for(const part of payload?.parts||[]){const x=gmailBody(part);if(x)return x}return "";
}
function outlookHeaders(headers:any[],name:string){return String(headers?.find(x=>String(x.name||"").toLowerCase()===name.toLowerCase())?.value||"").trim()}
function automatedMail(from:string,headers:any[]){const address=emails(from)[0]||String(from||"").toLowerCase();return /(?:noreply|no-reply|donotreply|do-not-reply|notifications|mailer-daemon|postmaster)/i.test(address)||!!hval(headers,"List-Unsubscribe")||/^bulk$/i.test(hval(headers,"Precedence"));}
function cleanSubject(v:string){return String(v||"").replace(/^(?:\s*(?:re|fw|fwd)\s*:\s*)+/i,"").replace(/\s+/g," ").trim().toLowerCase()}

async function analyzeReply(text:string,contactName:string){
 const body=String(text||"").slice(0,5000),lower=body.toLowerCase();
 const fallback=/unsubscribe|remove me|stop emailing|do not contact|don't contact|opt.?out/.test(lower)?"unsubscribe":/out of office|automatic reply|auto.?reply|on leave|away until|vacation responder/.test(lower)?"out_of_office":/not now|later this year|next quarter|not at the moment|circle back|follow up in|maybe next/.test(lower)?"not_now":/interested|sounds good|let's talk|lets talk|schedule|book a call|send (?:me )?(?:more|details)|pricing|quote|proposal|tell me more/.test(lower)?"interested":"neutral";
 let sentiment=fallback,draft="";
 const groq=Deno.env.get("GROQ_API_KEY")||Deno.env.get("GROQ_API_TOKEN")||"",gemini=Deno.env.get("GEMINI_API_KEY")||Deno.env.get("GOOGLE_GEMINI_API_KEY")||"";
 const prompt='Classify this inbound sales email as exactly one of interested, not_now, unsubscribe, out_of_office, neutral. Draft one short polite reply using only email facts. Never reply to unsubscribe or out-of-office. Return JSON with sentiment and draft. Email: '+body;
 const parse=(raw:string)=>{const fence=String.fromCharCode(96).repeat(3),v=JSON.parse(raw.split(fence).join("").trim()),allowed=["interested","not_now","unsubscribe","out_of_office","neutral"];return {sentiment:allowed.includes(v.sentiment)?v.sentiment:fallback,draft:String(v.draft||"").trim().slice(0,2500)}};
 if(groq){try{const r=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+groq,"Content-Type":"application/json"},body:JSON.stringify({model:"llama-3.3-70b-versatile",temperature:0.2,max_tokens:350,messages:[{role:"system",content:"Classify inbound email accurately. Never draft a reply to an unsubscribe or out-of-office message. Return valid JSON only."},{role:"user",content:prompt}]}),signal:AbortSignal.timeout(6500)}),d=await r.json().catch(()=>({}));if(r.ok){const x=parse(String(d.choices?.[0]?.message?.content||""));sentiment=x.sentiment;draft=x.draft}}catch(_){console.warn("Reply classification fell back to local rules")}}
 else if(gemini){try{const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key="+encodeURIComponent(gemini),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0.2,maxOutputTokens:350}}),signal:AbortSignal.timeout(6500)}),d=await r.json().catch(()=>({}));if(r.ok){const raw=String(d.candidates?.[0]?.content?.parts?.map((x:any)=>x.text||"").join("")||""),x=parse(raw);sentiment=x.sentiment;draft=x.draft}}catch(_){console.warn("Reply classification fell back to local rules")}}
 if(!draft&&sentiment==="interested"){const greeting=contactName?"Hi "+contactName.split(/\s+/)[0]+",":"Hi there,";draft=greeting+" Thanks for getting back to me. I appreciate your interest. I'd be happy to share the relevant details and discuss a suitable next step. What would be most useful for you?";}
 if(!draft&&sentiment==="not_now"){const greeting=contactName?"Hi "+contactName.split(/\s+/)[0]+",":"Hi there,";draft=greeting+" Thanks for letting me know. I understand the timing may not be right. Would it be alright if I checked back at a more convenient time?";}
 return {sentiment,draft,confidence:sentiment===fallback?0.68:0.91};
}

Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return out(405,{error:"Method not allowed"});
 const root=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),vaultKey=Deno.env.get("EMAIL_VAULT_KEY")||"",url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!;
 if(!root)return out(500,{error:"Mailbox sync is not configured."});
 const db=createClient(url,root,{auth:{persistSession:false,autoRefreshToken:false}});
 let b:any={};try{b=await req.json()}catch{return out(400,{error:"Invalid request body."})}
 const internal=b.internal_scheduler===true&&!!b.internal_user_id&&!!req.headers.get("x-pf-cron-secret");
 let uid="";
 if(internal){
  if(b.action!=="sync")return out(403,{error:"Internal access is limited to mailbox sync."});
  const candidate=req.headers.get("x-pf-cron-secret")||"",{data:valid,error:secretError}=await db.rpc("pf_validate_scheduler_secret",{p_candidate:candidate});
  if(secretError||!valid)return out(401,{error:"Invalid scheduler credentials."});
  uid=String(b.internal_user_id);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uid))return out(400,{error:"Invalid internal mailbox owner."});
 }else{
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\\s+/i,""),auth=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}}}),{data:u,error:ue}=await auth.auth.getUser(token);
  if(ue||!u.user)return out(401,{error:"Please sign in again."});
  uid=u.user.id;
 }
 let connectionId="";
 try{
   const isRedecode=b.action==="redecode";
   const {data:rateAllowed,error:rateError}=await db.rpc("pf_take_user_rate_slot",{p_user_id:uid,p_action:isRedecode?"inbox_redecode":"inbox_sync",p_limit:isRedecode?10:1,p_window_seconds:isRedecode?60:15});
   if(rateError)throw rateError;
   if(!rateAllowed)return out(429,{error:isRedecode?"Please wait before refreshing inbox previews.":"Please wait 15 seconds before syncing your inbox again."});
   if(b.action==="redecode"){
   const [mr,pr,hr]=await Promise.all([db.from("inbox_messages").select("id,from_email,to_email,subject,body,text_body,html_body,raw_headers,prospect_id,decoded_at").eq("user_id",uid).order("received_at",{ascending:false}).limit(1000),db.from("prospects").select("id,email,status").eq("user_id",uid),db.from("user_hidden_items").select("item_key").eq("user_id",uid).eq("item_type","message")]);
   if(mr.error)throw mr.error;if(pr.error)throw pr.error;if(hr.error)throw hr.error;
   const hiddenIds=new Set((hr.data||[]).map((x:any)=>x.item_key));
   const leads=new Map((pr.data||[]).map((p:any)=>[String(p.email||"").trim().toLowerCase(),p]));let decoded=0,hidden=0,leadReplies=0;
   for(const m of (mr.data||[]).filter((x:any)=>!x.decoded_at||[x.subject,x.from_email,x.to_email].some((v:any)=>String(v||"")==="[object Object]"))){try{
    const rawBody=String(m.body||""),headers=(m.raw_headers||[]).map((h:any)=>({name:h.name||h.key||"",value:h.value||h.text||""}));
    const rawHeaderText=headers.filter((h:any)=>h.name).map((h:any)=>String(h.name)+": "+String(h.value)).join("\r\n");
    const parsed=await PostalMime.parse((rawHeaderText?rawHeaderText+"\r\n":"")+"MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n"+rawBody);
    const fmt=(v:any,fallback:string)=>formatPostalAddresses(v,fallback);
    const from=fmt(parsed.from,m.from_email),to=fmt(parsed.to,m.to_email),subject=String(parsed.subject||m.subject||"").trim();let textBody=String(parsed.text||m.text_body||rawBody),htmlBody=String(parsed.html||m.html_body||"");
    if(/=(?:[0-9A-F]{2}|\r?\n)/i.test(rawBody)){const qp=await PostalMime.parse("From: "+from+"\r\nSubject: "+subject+"\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n"+rawBody);if(qp.text)textBody=qp.text;}else if(/^[A-Za-z0-9+/\r\n]+={0,2}$/.test(rawBody.trim())&&rawBody.trim().length>80){const b64=await PostalMime.parse("From: "+from+"\r\nSubject: "+subject+"\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"+rawBody);if(b64.text&&!b64.text.includes("Content-Transfer-Encoding"))textBody=b64.text;}if(/<\s*(?:html|body|div|p)\b/i.test(rawBody)&&!htmlBody){htmlBody=rawBody;textBody=rawBody.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim();}
    const address=(String(from).match(/[a-z0-9.!#$%&'*+/=?^_{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/i)||[])[0]?.toLowerCase()||"",lead=leads.get(address)||null;
    const automated=/(?:noreply|no-reply|donotreply|do-not-reply|notifications|mailer-daemon|postmaster)/i.test(address)||headers.some((h:any)=>String(h.name).toLowerCase()==="list-unsubscribe")||headers.some((h:any)=>String(h.name).toLowerCase()==="precedence"&&/^bulk$/i.test(String(h.value)));
    const patch:any={from_email:from,to_email:to,subject:subject&&subject!=="[object Object]"?subject:"",body:textBody,text_body:textBody,html_body:htmlBody,decoded_at:new Date().toISOString(),automated_hidden:!!(automated&&!lead)};
    if(automated&&!lead)hidden++;if(automated&&lead){patch.prospect_id=lead.id;leadReplies++;if(!hiddenIds.has(m.id)&&["new","contacted"].includes(String(lead.status||"").toLowerCase())){const {error}=await db.from("prospects").update({status:"replied",updated_at:new Date().toISOString()}).eq("id",lead.id).eq("user_id",uid).eq("status",lead.status);if(error)throw error;lead.status="replied";}}
    const {error}=await db.from("inbox_messages").update(patch).eq("id",m.id).eq("user_id",uid);if(error)throw error;decoded++;
   }catch(_){await db.from("inbox_messages").update({decoded_at:new Date().toISOString()}).eq("id",m.id).eq("user_id",uid);}}
   return out(200,{success:true,decoded,hidden_automated:hidden,automated_lead_replies:leadReplies});
  }
  connectionId=String(b.connection_id||"");const mode=String(b.mode||"incremental");
  const {data:conn,error:ce}=await db.from("email_connections").select("id,provider,account_email,status,last_synced_at,pipeline_backfilled_at,last_error").eq("id",connectionId).eq("user_id",uid).single();
  if(ce||!conn)return out(404,{error:"Mailbox connection not found."});
  if(!["gmail","outlook"].includes(conn.provider))return out(400,{error:"Choose a Gmail or Outlook mailbox."});
  const {data:secretCipher,error:se}=await db.rpc("read_email_provider_secret",{p_connection_id:connectionId,p_user_id:uid});
  if(se||!secretCipher)throw Error("Mailbox authorization has expired. Reconnect it.");
  let tokens=JSON.parse(await crypt(secretCipher,vaultKey,"decrypt",root));
  let gmailFetch:(url:string,init?:RequestInit)=>Promise<Response>=async()=>new Response(null,{status:500});
  const refreshGmail=async()=>{
   if(!tokens.refresh_token){await db.from("email_connections").update({status:"needs_reauth",last_error:"Gmail authorization needs reconnecting."}).eq("id",connectionId).eq("user_id",uid);throw Object.assign(new Error("Gmail needs reconnecting. Select Reconnect Gmail in Settings."),{code:"needs_reauth"})}
   const clientId=Deno.env.get("GOOGLE_CLIENT_ID"),clientSecret=Deno.env.get("GOOGLE_CLIENT_SECRET");
   if(!clientId||!clientSecret)throw Error("Google token renewal is not configured. Contact the workspace administrator.");
   const rr=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:tokens.refresh_token,grant_type:"refresh_token"})}),fresh=await rr.json().catch(()=>({}));
   if(!rr.ok){
    if(fresh.error==="invalid_grant"){await db.from("email_connections").update({status:"needs_reauth",last_error:"Gmail authorization was revoked or expired. Reconnect Gmail."}).eq("id",connectionId).eq("user_id",uid);throw Object.assign(new Error("Gmail needs reconnecting. Select Reconnect Gmail in Settings."),{code:"needs_reauth"})}
    throw Error("Gmail could not renew its access. Try again shortly.");
   }
   tokens={...tokens,...fresh,refresh_token:fresh.refresh_token||tokens.refresh_token,expires_at:Date.now()+Number(fresh.expires_in||3600)*1000};
   const encrypted=await crypt(JSON.stringify(tokens),vaultKey,"encrypt"),{error:save}=await db.rpc("store_email_provider_secret",{p_connection_id:connectionId,p_user_id:uid,p_secret_ciphertext:encrypted});
   if(save)throw save;
   console.info("[ProspectFlow] Gmail access token refreshed",{connection_id:connectionId});
  };
  if(conn.provider==="gmail"){
   if(!Number(tokens.expires_at||0)||Number(tokens.expires_at)<Date.now()+120000)await refreshGmail();
   gmailFetch=async(url:string,init:RequestInit={})=>{
    if(!Number(tokens.expires_at||0)||Number(tokens.expires_at)<Date.now()+60000)await refreshGmail();
    const request=()=>fetch(url,{...init,headers:{...(init.headers||{}),Authorization:"Bearer "+tokens.access_token}});
    let response=await request();
    if(response.status===401){await refreshGmail();response=await request()}
    return response;
   };
  }else if(!Number(tokens.expires_at||0)||Number(tokens.expires_at)<Date.now()+120000){
   if(!tokens.refresh_token)throw Error("Mailbox authorization expired and no refresh token is saved. Reconnect your mailbox.");
   const clientId=Deno.env.get("MICROSOFT_CLIENT_ID"),clientSecret=Deno.env.get("MICROSOFT_CLIENT_SECRET");
   if(!clientId||!clientSecret)throw Error("Mailbox token refresh is not configured. Reconnect your mailbox.");
   const endpoint="https://login.microsoftonline.com/common/oauth2/v2.0/token",params=new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:tokens.refresh_token,grant_type:"refresh_token",scope:"openid profile email offline_access User.Read Mail.ReadWrite Mail.Send"});
   const rr=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:params}),fresh=await rr.json().catch(()=>({}));
   if(!rr.ok)throw Error("Mailbox token refresh failed. Reconnect your mailbox.");
   tokens={...tokens,...fresh,refresh_token:fresh.refresh_token||tokens.refresh_token,expires_at:Date.now()+Number(fresh.expires_in||3600)*1000};
   const encrypted=await crypt(JSON.stringify(tokens),vaultKey,"encrypt"),{error:save}=await db.rpc("store_email_provider_secret",{p_connection_id:connectionId,p_user_id:uid,p_secret_ciphertext:encrypted});
   if(save)throw save;
  }
  const retrySweep=/skipped|could not be parsed|sync failed/i.test(String(conn.last_error||""));const after=mode==="last30"||!conn.pipeline_backfilled_at||retrySweep?new Date(Date.now()-30*86400000):(conn.last_synced_at?new Date(new Date(conn.last_synced_at).getTime()-86400000):null);
  let items:any[]=[];
  if(conn.provider==="outlook"){
   const folders=[{id:"inbox",label:"Inbox",junk:false},{id:"junkemail",label:"Junk / Spam",junk:true}];
   for(const folder of folders){
    let next="https://graph.microsoft.com/v1.0/me/mailFolders/"+folder.id+"/messages?$top=100&$orderby=receivedDateTime%20desc&$select=id,internetMessageId,internetMessageHeaders,conversationId,subject,from,toRecipients,body,receivedDateTime,isRead,inferenceClassification";
    if(after)next+="&$filter=receivedDateTime%20ge%20"+encodeURIComponent(after.toISOString());
    let pages=0;
    while(next&&pages++<100){
     const response=await fetch(next,{headers:{Authorization:"Bearer "+tokens.access_token}}),data=await response.json().catch(()=>({}));
     if(!response.ok)throw Error(data.error?.message||"Could not read Outlook "+folder.label+".");
     for(const m of data.value||[]){
      const headers=m.internetMessageHeaders||[],from=m.from?.emailAddress?.name?m.from.emailAddress.name+" <"+(m.from.emailAddress.address||"")+">":m.from?.emailAddress?.address||"",to=(m.toRecipients||[]).map((x:any)=>x.emailAddress?.address||"").filter(Boolean).join(", "),html=m.body?.contentType==="html"?m.body?.content||"": "",plain=m.body?.contentType==="text"?m.body?.content||"": "";
      items.push({external_message_id:m.id,external_thread_id:m.conversationId,from_email:from,to_email:to,subject:m.subject||"",body:plain||html,text_body:plain,html_body:html,raw_headers:headers,automated:automatedMail(from,headers),received_at:m.receivedDateTime||new Date().toISOString(),status:m.isRead?"read":"unread",internet_message_id:m.internetMessageId||outlookHeaders(headers,"Message-ID"),in_reply_to:outlookHeaders(headers,"In-Reply-To"),references_header:outlookHeaders(headers,"References"),folder_label:folder.junk?"Junk / Spam":("Inbox"+(m.inferenceClassification==="focused"?" · Focused":m.inferenceClassification==="other"?" · Other":"")),is_junk:folder.junk});
     }
     next=data["@odata.nextLink"]||null;
    }
   }
  }else{
   const folders=[{q:"in:inbox",label:"Inbox",junk:false},{q:"in:spam",label:"Spam / Junk",junk:true},{q:"in:trash",label:"Trash",junk:true}];
   for(const folder of folders){
    let pageToken="",pages=0;
    do{
     const params=new URLSearchParams({maxResults:"100",q:folder.q,includeSpamTrash:"true"});if(after)params.set("q",folder.q+" after:"+Math.floor(after.getTime()/1000));if(pageToken)params.set("pageToken",pageToken);
     const response=await gmailFetch("https://gmail.googleapis.com/gmail/v1/users/me/messages?"+params.toString()),data=await response.json().catch(()=>({}));
     if(!response.ok)throw Error(data.error?.message||"Could not list Gmail "+folder.label+".");
     for(const m of data.messages||[]){
      const r=await gmailFetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/"+m.id+"?format=raw"),d=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(d.error?.message||"Could not read a Gmail message.");
      const raw=Uint8Array.from(atob(String(d.raw||"").replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
      const parsed=await PostalMime.parse(raw),headers=(parsed.headers||[]).map((x:any)=>({name:x.key,value:x.value})),from=formatPostalAddresses(parsed.from);
      const to=formatPostalAddresses(parsed.to),labels=d.labelIds||[];
      items.push({external_message_id:d.id,external_thread_id:d.threadId,from_email:from,to_email:to,subject:parsed.subject||"",body:parsed.text||parsed.html||"",text_body:parsed.text||"",html_body:parsed.html||"",raw_headers:headers,automated:automatedMail(from,headers),received_at:new Date(Number(d.internalDate||Date.now())).toISOString(),status:labels.includes("UNREAD")?"unread":"read",internet_message_id:hval(headers,"Message-ID"),in_reply_to:hval(headers,"In-Reply-To"),references_header:hval(headers,"References"),folder_label:folder.label,is_junk:folder.junk||labels.includes("SPAM")});
     }
     pageToken=data.nextPageToken||"";pages++;
    }while(pageToken&&pages<100);
   }
  }
  const own=new Set([conn.account_email,tokens.email,tokens.user_email,tokens.mailbox_email,tokens.sender_email,tokens.preferred_username,tokens.upn].flatMap((x:any)=>emails(String(x||""))));
  const senderAddresses=[...new Set(items.flatMap(m=>emails(m.from_email)).filter((x:string)=>!own.has(x)))];
  const [prospectsResult,eventsResult,hiddenResult,bounceEventsResult]=await Promise.all([
   db.from("prospects").select("id,email,status").eq("user_id",uid),
   senderAddresses.length?db.from("email_delivery_events").select("job_id,recipient_email,provider_message_id,event_data,occurred_at").eq("user_id",uid).eq("status","sent").order("occurred_at",{ascending:false}):Promise.resolve({data:[],error:null}),
   db.from("email_delivery_events").select("id,job_id,recipient_email,status,occurred_at,event_data").eq("user_id",uid).in("status",["sent","bounced","complaint"]).gte("occurred_at",new Date(Date.now()-30*86400000).toISOString()).order("occurred_at",{ascending:false}).limit(1000),
   db.from("user_hidden_items").select("item_key").eq("user_id",uid).eq("item_type","message")
  ]);
  if(prospectsResult.error)throw prospectsResult.error;if(eventsResult.error)throw eventsResult.error;if(hiddenResult.error)throw hiddenResult.error;
  const prospectByEmail=new Map<string,any>();for(const p of prospectsResult.data||[])if(p.email)prospectByEmail.set(String(p.email).trim().toLowerCase(),p);
  const stageReplied=async(prospect:any)=>{if(!prospect)return;const st=String(prospect.status||"").trim().toLowerCase();if(st==="new"||st==="contacted"){const {error}=await db.from("prospects").update({status:"replied",updated_at:new Date().toISOString()}).eq("id",prospect.id).eq("user_id",uid).eq("status",prospect.status);if(error)throw error;prospect.status="replied";}};
  if(bounceEventsResult.error)throw bounceEventsResult.error;
  const jobsIds=[...new Set([...(eventsResult.data||[]),...(bounceEventsResult.data||[])].map((x:any)=>x.job_id).filter(Boolean))];
  const jobsResult=jobsIds.length?await db.from("email_campaign_jobs").select("id,campaign_id,connection_id").eq("user_id",uid).in("id",jobsIds):{data:[],error:null};
  if(jobsResult.error)throw jobsResult.error;
  const campaignByJob=new Map((jobsResult.data||[]).map((x:any)=>[x.id,x.campaign_id]));
  const eventsByRecipient=new Map<string,any[]>();
  for(const e of eventsResult.data||[]){const key=String(e.recipient_email||"").toLowerCase();(eventsByRecipient.get(key)||eventsByRecipient.set(key,[]).get(key)!).push(e)}
  const hiddenKeys=new Set((hiddenResult.data||[]).map((x:any)=>x.item_key));
  const ids=items.map(x=>x.external_message_id).filter(Boolean);
  let existingByExternal=new Map<string,any>();
  if(ids.length){
   const {data:existing,error}=await db.from("inbox_messages").select("id,external_message_id").eq("user_id",uid).eq("connection_id",connectionId).in("external_message_id",ids);
   if(error)throw error;existingByExternal=new Map((existing||[]).map((x:any)=>[x.external_message_id,x]));
  }
  const {data:deletedRows,error:deletedError}=await db.from("inbox_deleted_messages").select("external_message_id").eq("user_id",uid).eq("connection_id",connectionId);
  if(deletedError)throw deletedError;const deletedExternal=new Set((deletedRows||[]).map((x:any)=>x.external_message_id));
  let added=0,skippedHidden=0,skippedSent=0,skippedDuplicate=0,matched=0,unmatched=0;
  const ownEmail=emails(conn.account_email)[0]||"";
  for(const m of items){
   if(deletedExternal.has(m.external_message_id))continue;
   const feedbackText=String(m.subject||"")+" "+String(m.text_body||m.body||"");
   const isComplaint=/spam complaint|abuse report|reported as spam|user complaint|feedback loop/i.test(feedbackText)||/^(?:abuse|complaints?)@/i.test(emails(m.from_email)[0]||"");
   const isBounce=/delivery status notification|undeliverable|delivery failed|returned mail|failure notice|mail delivery subsystem|could not be delivered|permanent delivery failure/i.test(feedbackText)||/^(?:mailer-daemon|postmaster)@/i.test(emails(m.from_email)[0]||"");
   if(isComplaint||isBounce){
    const targets=[...new Set(emails(feedbackText).filter((x:string)=>!own.has(x)))];
    if(targets.length){for(const target of targets){const {error:suppressionError}=await db.from("email_suppressions").upsert({user_id:uid,email:target,reason:isComplaint?"complaint":"bounce"},{onConflict:"user_id,email"});if(suppressionError)throw suppressionError;}}
    const matchedEvents=(bounceEventsResult.data||[]).filter((e:any)=>e.status==="sent"&&targets.includes(String(e.recipient_email||"").toLowerCase()));
    const affected=new Set<string>();
    for(const ev of matchedEvents){
     const status=isComplaint?"complaint":"bounced";
     const {error:feedbackError}=await db.from("email_delivery_events").update({status,error_message:isComplaint?"Recipient reported this message as spam":"Mailbox reported this recipient as undeliverable",event_data:{...(ev.event_data||{}),feedback_source:"inbox_delivery_feedback",feedback_message_id:m.external_message_id}}).eq("id",ev.id).eq("user_id",uid).eq("status","sent");
     if(feedbackError)throw feedbackError;
     const job=(jobsResult.data||[]).find((x:any)=>x.id===ev.job_id);if(job?.connection_id)affected.add(job.connection_id);
    }
    for(const connectionId of affected){
     const connectionEvents=(bounceEventsResult.data||[]).filter((e:any)=>{const job=(jobsResult.data||[]).find((x:any)=>x.id===e.job_id);return job?.connection_id===connectionId;});
     const totalCount=connectionEvents.filter((e:any)=>["sent","bounced","complaint"].includes(e.status)).length;
     const priorBad=connectionEvents.filter((e:any)=>["bounced","complaint"].includes(e.status)).length;
     const newBad=matchedEvents.filter((e:any)=>{const job=(jobsResult.data||[]).find((x:any)=>x.id===e.job_id);return job?.connection_id===connectionId;}).length;
     const bounceRate=(priorBad+newBad)/Math.max(1,totalCount);
     const risk=isComplaint?"paused":totalCount>=10&&bounceRate>=0.05?"watch":null;
     if(risk){const patch:any={warmup_risk_state:risk,warmup_last_reviewed_at:new Date().toISOString()};if(risk==="paused")patch.paused_until=new Date(Date.now()+24*3600000).toISOString();const {error:riskError}=await db.from("email_connections").update(patch).eq("id",connectionId).eq("user_id",uid);if(riskError)throw riskError;}
    }
   }
   const sender=emails(m.from_email)[0]||"",recipients=emails(m.to_email),fromOwn=!!sender&&own.has(sender),toOwn=recipients.some((x:string)=>own.has(x));
   if(!sender)continue;
   if(fromOwn&&!toOwn){skippedSent++;continue}
   const prospect=prospectByEmail.get(sender)||null;
   const existing=existingByExternal.get(m.external_message_id);
   if(m.automated&&!prospect){if(existing){const {error:hideError}=await db.from("inbox_messages").update({automated_hidden:true,from_email:m.from_email,to_email:m.to_email,subject:m.subject,body:m.text_body||m.body,text_body:m.text_body||"",html_body:m.html_body||"",raw_headers:m.raw_headers||[],decoded_at:new Date().toISOString()}).eq("id",existing.id).eq("user_id",uid);if(hideError)throw hideError;}else{const {error:hideError}=await db.from("inbox_messages").insert({user_id:uid,connection_id:connectionId,provider:conn.provider,direction:"inbound",from_email:m.from_email,to_email:m.to_email,subject:m.subject,body:m.text_body||m.body,text_body:m.text_body||"",html_body:m.html_body||"",raw_headers:m.raw_headers||[],automated_hidden:true,decoded_at:new Date().toISOString(),status:m.status,received_at:m.received_at,external_message_id:m.external_message_id,external_thread_id:m.external_thread_id,synced_at:new Date().toISOString(),folder_label:m.folder_label||"Inbox",is_junk:!!m.is_junk});if(hideError&&hideError.code!=="23505")throw hideError;added++;}continue;}
   if(existing&&hiddenKeys.has(existing.id)){skippedHidden++;continue}
   await stageReplied(prospect);
   if(existing){const {error:updateError}=await db.from("inbox_messages").update({from_email:m.from_email,to_email:m.to_email,subject:m.subject,body:m.text_body||m.body,text_body:m.text_body||"",html_body:m.html_body||"",raw_headers:m.raw_headers||[],automated_hidden:false,decoded_at:new Date().toISOString()}).eq("id",existing.id).eq("user_id",uid);if(updateError)throw updateError;if(hiddenKeys.has(existing.id))skippedHidden++;else skippedDuplicate++;continue}
   const candidates=(eventsByRecipient.get(sender)||[]).filter((e:any)=>new Date(e.occurred_at).getTime()<=new Date(m.received_at).getTime());
   const headerIds=[normId(m.in_reply_to),...String(m.references_header||"").split(/\s+/).map(normId)].filter(Boolean);
   let event=candidates.find((e:any)=>headerIds.includes(normId(e.provider_message_id))||headerIds.includes(normId(e.event_data?.internet_message_id)));
   if(!event){const subject=cleanSubject(m.subject);event=candidates.find((e:any)=>cleanSubject(e.event_data?.subject||"")===subject)||candidates[0]||null}
   const eventProspectId=event?.event_data?.prospect_id||null;
   const prospectId=prospect?.id||eventProspectId;
   const campaignId=event?(campaignByJob.get(event.job_id)||event.event_data?.campaign_id||null):null;
   const row={user_id:uid,connection_id:connectionId,provider:conn.provider,direction:"inbound",from_email:m.from_email,to_email:m.to_email,subject:m.subject,body:m.text_body||m.body,text_body:m.text_body||"",html_body:m.html_body||"",raw_headers:m.raw_headers||[],automated_hidden:false,decoded_at:new Date().toISOString(),status:m.is_junk?"unread":m.status,received_at:m.received_at,external_message_id:m.external_message_id,external_thread_id:m.external_thread_id,synced_at:new Date().toISOString(),prospect_id:prospectId,campaign_id:campaignId,internet_message_id:m.internet_message_id||null,in_reply_to:m.in_reply_to||null,references_header:m.references_header||null,folder_label:m.folder_label||"Inbox",is_junk:!!m.is_junk};
   const {error:insertError}=await db.from("inbox_messages").insert(row);
   if(insertError){if(insertError.code==="23505"){skippedDuplicate++;continue}throw insertError}
   added++;const analysis=await analyzeReply(m.text_body||m.body||"",prospect?.contact_name||"");const {error:classificationError}=await db.from("inbox_messages").update({reply_sentiment:analysis.sentiment,sentiment_confidence:analysis.confidence,ai_reply_draft:analysis.draft||null,classified_at:new Date().toISOString()}).eq("external_message_id",m.external_message_id).eq("connection_id",connectionId).eq("user_id",uid);if(classificationError)throw classificationError;if(analysis.sentiment==="unsubscribe"){const senderAddress=emails(m.from_email)[0]||sender;const {error:suppError}=await db.from("email_suppressions").upsert({user_id:uid,email:senderAddress,reason:"recipient_unsubscribe"},{onConflict:"user_id,email"});if(suppError)throw suppError;}if(prospectId){matched++;const matchedProspect=(prospectsResult.data||[]).find((x:any)=>x.id===prospectId);await stageReplied(matchedProspect);const {error:stopError}=await db.from("campaign_sequence_enrollments").update({status:analysis.sentiment==="unsubscribe"?"unsubscribed":"replied",stopped_reason:analysis.sentiment==="unsubscribe"?"Recipient requested no further email":"Recipient replied",updated_at:new Date().toISOString()}).eq("prospect_id",prospectId).eq("user_id",uid).eq("status","active");if(stopError)throw stopError;}else unmatched++;
  }
  await db.from("email_connections").update({last_synced_at:new Date().toISOString(),pipeline_backfilled_at:conn.pipeline_backfilled_at||new Date().toISOString(),last_error:null}).eq("id",connectionId).eq("user_id",uid);
  return out(200,{success:true,provider:conn.provider,mailbox:conn.account_email,mode,folders:conn.provider==="outlook"?["Inbox (Focused + Other)","Junk / Spam"]:["Inbox","Spam / Junk","Trash"],found:items.length,scanned:items.length,new:added,synced:added,skipped:{hidden_by_you:skippedHidden,sent_by_you:skippedSent,duplicates:skippedDuplicate},matched,unmatched});
 }catch(e){
  const message=e instanceof Error?e.message:"Mailbox synchronization failed.";
  if(connectionId)await db.from("email_connections").update({last_error:message}).eq("id",connectionId).eq("user_id",uid);
  if((e as any)?.code==="needs_reauth")return out(401,{code:"needs_reauth",error:message});
  return out(500,{error:"Inbox sync failed. Please try again in a moment."});
 }
});
