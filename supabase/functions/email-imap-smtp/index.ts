import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
import PostalMime from "npm:postal-mime@2.4.3";
const APP_ORIGIN=(Deno.env.get("APP_ORIGIN")||"").replace(/\/+$/,"");const APP_HOST=APP_ORIGIN?new URL(APP_ORIGIN).hostname:"localhost";const cors={"Access-Control-Allow-Origin":APP_ORIGIN,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-pf-cron-secret","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const out=(s:number,d:unknown)=>new Response(JSON.stringify(d),{status:s,headers:cors});
const te=new TextEncoder(),td=new TextDecoder();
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

const normId=(v:any)=>String(v||"").trim().replace(/^<|>$/g,"").replace(/\s+/g,"").toLowerCase();
function changedFields(previous:any,next:any){const patch:any={};for(const [key,value] of Object.entries(next)){if(JSON.stringify(previous?.[key]??null)!==JSON.stringify(value??null))patch[key]=value;}return patch;}
function analyzeReply(text:string,contactName:string){
 const lines=String(text||"").slice(0,5000).split(/\r?\n/),visible:string[]=[];
 for(const line of lines){if(/^\s*On .+wrote:/i.test(line))break;if(/^\s*>/.test(line))continue;visible.push(line);}
 const lower=visible.join("\n").toLowerCase();
 const sentiment=/unsubscribe|remove me|stop emailing|do not contact|don't contact|opt.?out/.test(lower)?"unsubscribe":/out of office|automatic reply|auto.?reply|on leave|away until|vacation responder/.test(lower)?"out_of_office":/not now|later this year|next quarter|not at the moment|circle back|follow up in|maybe next/.test(lower)?"not_now":/interested|sounds good|let's talk|lets talk|schedule|book a call|send (?:me )?(?:more|details)|pricing|quote|proposal|tell me more/.test(lower)?"interested":"neutral";
 const first=String(contactName||"").trim().split(/\s+/)[0],greeting=first?"Hi "+first+",":"Hi there,";
 const draft=sentiment==="interested"?greeting+" Thanks for getting back to me. I'd be happy to share the relevant details and discuss a suitable next step. What would be most useful for you?":sentiment==="not_now"?greeting+" Thanks for letting me know. I understand the timing may not be right. Would it be alright if I checked back at a more convenient time?":"";
 return {sentiment,draft,confidence:0.68};
}
async function vaultCipher(v:string,key:string,mode:"encrypt"|"decrypt",iv?:Uint8Array){const h=await crypto.subtle.digest("SHA-256",te.encode("prospectflow-email-vault-v1:"+key)),k=await crypto.subtle.importKey("raw",h,"AES-GCM",false,[mode]);if(mode==="encrypt"){const nonce=crypto.getRandomValues(new Uint8Array(12)),ct=await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce},k,te.encode(v)),b=new Uint8Array(12+ct.byteLength);b.set(nonce);b.set(new Uint8Array(ct),12);return btoa(String.fromCharCode(...b));}const bytes=Uint8Array.from(atob(v),c=>c.charCodeAt(0));return td.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12)},k,bytes.slice(12)));}
async function encrypt(v:string,key:string){if(!key)throw new Error("EMAIL_VAULT_KEY is not configured.");return await vaultCipher(v,key,"encrypt") as string}
async function decrypt(v:string,key:string,legacyKey?:string){const keys=[key,legacyKey].filter((x,i,a)=>!!x&&a.indexOf(x)===i);let last:unknown;for(const candidate of keys){try{return await vaultCipher(v,candidate,"decrypt") as string}catch(e){last=e}}throw last||new Error("Mailbox credentials could not be decrypted.");}
function withTimeout<T>(promise:Promise<T>,ms:number,message:string,onTimeout?:()=>void):Promise<T>{let timer:number|undefined;return Promise.race([promise,new Promise<T>((_,reject)=>{timer=setTimeout(()=>{try{onTimeout?.()}catch{}reject(new Error(message))},ms)})]).finally(()=>{if(timer!==undefined)clearTimeout(timer)})}
function privateIpv4(ip:string){const p=ip.split(".").map(Number);if(p.length!==4||p.some(x=>!Number.isInteger(x)||x<0||x>255))return true;const [a,b]=p;return a===0||a===10||a===127||a>=224||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127);}
function privateIpv6(ip:string){const v=ip.toLowerCase().split("%")[0];if(v==="::"||v==="::1"||/^(fc|fd)/.test(v)||/^fe[89ab]/.test(v)||/^ff/.test(v))return true;if(v.startsWith("::ffff:")){const tail=v.slice(7);if(tail.includes("."))return privateIpv4(tail);const g=tail.split(":").filter(Boolean);if(g.length===2){const n=parseInt(g[0],16),m=parseInt(g[1],16);return privateIpv4([n>>8,n&255,m>>8,m&255].join("."));}}return false;}
function privateAddress(ip:string){return ip.includes(":")?privateIpv6(ip):privateIpv4(ip);}
async function resolvePublicHost(host:string){
 const value=host.trim().replace(/^\[|\]$/g,"");
 if(!value||value.length>253)throw Error("Enter a valid mail server hostname.");
 if(value.includes(":")){
  if(privateIpv6(value))throw Error("Private, loopback and link-local mail servers are not allowed.");
  return value;
 }
 if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)){
  if(privateIpv4(value))throw Error("Private, loopback and link-local mail servers are not allowed.");
  return value;
 }
 if(!/^([a-z0-9-]+\.)*[a-z0-9-]+$/i.test(value))throw Error("Enter a valid mail server hostname.");
 const [a,aaaa]=await Promise.all([Deno.resolveDns(value,"A").catch(()=>[]),Deno.resolveDns(value,"AAAA").catch(()=>[])]);
 const addresses=[...a,...aaaa];
 if(!addresses.length)throw Error("Mail server hostname could not be resolved.");
 if(addresses.some((ip:string)=>privateAddress(ip)))throw Error("Mail server host resolves to a private, loopback or link-local address.");
 return addresses[0];
}
async function connectTls(host:string,port:number){if(!host||host.length>253)throw Error("Enter a valid mail server hostname.");if(![465,993].includes(port))throw Error("Use secure IMAP port 993 or implicit-TLS SMTP port 465.");await resolvePublicHost(host);return await withTimeout(Deno.connectTls({hostname:host,port}),12000,"Timed out establishing a secure connection to the mail server.")}
async function smtpConnect(host:string,port:number){if(port===587&&gmailHost(host))port=465;if(port===465){const c=await connectTls(host,465),r=new Reader(c),g=await r.line();if(!g.startsWith("220")){c.close();throw Error("SMTP server did not accept the secure connection.")}await c.write(te.encode("EHLO "+APP_HOST+"\r\n"));let line=await r.line();while(/^250-/.test(line))line=await r.line();if(!line.startsWith("250")){c.close();throw Error("SMTP server rejected EHLO.")}return {c,r}}if(port!==587)throw Error("SMTP port must be 465 (SSL) or 587 (STARTTLS).");await resolvePublicHost(host);const raw=await withTimeout(Deno.connect({hostname:host,port:587}),8000,"Timed out connecting to the mail server."),rr=new Reader(raw);let active:Deno.Conn=raw;try{const greeting=await rr.line();if(!greeting.startsWith("220"))throw Error("SMTP server did not accept the connection.");const command=async(cmd:string,expected:string)=>{await raw.write(te.encode(cmd+"\r\n"));let line=await rr.line();while(/^\d{3}-/.test(line))line=await rr.line();if(!line.startsWith(expected))throw Error("SMTP STARTTLS negotiation failed ("+line.slice(0,3)+").")};await command("EHLO "+APP_HOST,"250");await command("STARTTLS","220");const c=await Deno.startTls(raw,{hostname:host});active=c;const r=new Reader(c);await c.write(te.encode("EHLO "+APP_HOST+"\r\n"));let line=await r.line();while(/^250-/.test(line))line=await r.line();if(!line.startsWith("250"))throw Error("SMTP server rejected EHLO after TLS.");return {c,r}}catch(e){try{active.close()}catch{}try{raw.close()}catch{}throw e}}
class Reader{buf=new Uint8Array(0);constructor(public c:Deno.Conn){}async fill(n:number){while(this.buf.length<n){const b=new Uint8Array(8192),got=await withTimeout(this.c.read(b),10000,"Mail server timed out waiting for a response.",()=>this.c.close());if(got===null)throw Error("Mail server closed the connection.");const next=new Uint8Array(this.buf.length+got);next.set(this.buf);next.set(b.slice(0,got),this.buf.length);this.buf=next}}async bytes(n:number){await this.fill(n);const out=this.buf.slice(0,n);this.buf=this.buf.slice(n);return out}async line(){for(;;){const i=this.buf.findIndex((v,j)=>v===10&&j>0&&this.buf[j-1]===13);if(i>=0){const s=td.decode(this.buf.slice(0,i-1));this.buf=this.buf.slice(i+1);return s}await this.fill(this.buf.length+1);if(this.buf.length>65536)throw Error("Unexpectedly long mail-server response.")}}}
function gmailHost(host:string){return /(^|\.)gmail\.com$/i.test(host)||/(^|\.)googlemail\.com$/i.test(host)}
function mailAuthFailure(host:string,protocol:string,line:string):never{
 const low=String(line||"").toLowerCase();
 if(protocol==="IMAP"&&/imap.*disabled|disabled.*imap|imap access.*disabled/.test(low))throw Error("IMAP is disabled in Gmail settings. Open Gmail Settings → See all settings → Forwarding and POP/IMAP and enable IMAP.");
 if(/2.step verification.*(off|disabled|enable)|two.step.*(off|disabled|enable)/.test(low))throw Error("2-Step Verification is not enabled for this Google account. Enable it, then create a 16-character Google App Password.");
 if(gmailHost(host)&&/application-specific password|app-specific password|app password required/.test(low))throw Error("Google requires an App Password. Confirm that 2-Step Verification is enabled, then use a newly generated 16-character Google App Password.");
 if(gmailHost(host)&&/^535|^534/.test(line))throw Error("Wrong Gmail App Password. Generate a fresh 16-character Google App Password and try again.");
 if(/^535|^534/.test(line))throw Error("Wrong mailbox password or app password. Check the full email username and password.");
 throw Error(protocol+" server rejected authentication ("+String(line||"").slice(0,3)+"). Check the username and app password.");
}
async function smtpCheck(host:string,user:string,pass:string,port:number){const {c,r}=await smtpConnect(host,port);try{const cmd=async(s:string,expected:string)=>{await c.write(te.encode(s+"\r\n"));let x=await r.line();while(/^\d{3}-/.test(x))x=await r.line();if(!x.startsWith(expected))mailAuthFailure(host,"SMTP",x)};await cmd("AUTH LOGIN","334");await cmd(btoa(user),"334");await cmd(btoa(pass),"235");await cmd("QUIT","221")}finally{c.close()}}
async function imapCheck(host:string,user:string,pass:string){const c=await connectTls(host,993);try{const r=new Reader(c);const greeting=await r.line();if(!greeting.startsWith("* OK")){if(/imap.*disabled|disabled.*imap|imap access.*disabled/i.test(greeting))mailAuthFailure(host,"IMAP",greeting);throw Error("IMAP server did not accept the secure connection.");}await c.write(te.encode("A001 LOGIN "+JSON.stringify(user)+" "+JSON.stringify(pass)+"\r\n"));let ok=false,reply="";for(let i=0;i<30;i++){const line=await r.line();reply=line;if(line.startsWith("A001 ")){ok=/^A001 OK/i.test(line);break}}if(!ok)mailAuthFailure(host,"IMAP",reply);await c.write(te.encode("A002 LOGOUT\r\n"))}finally{c.close()}}
async function imapCommand(c:Deno.Conn,r:Reader,tag:string,command:string){
 await c.write(te.encode(tag+" "+command+"\r\n"));
 const lines:string[]=[],literals:string[]=[];
 for(let i=0;i<1000;i++){const line=await r.line();lines.push(line);const m=line.match(/\{(\d+)\}$/);if(m){const n=Number(m[1]);if(n>204800)throw Error("Mailbox message body exceeded the 200 KB sync limit.");literals.push(td.decode(await r.bytes(n)))}if(line.startsWith(tag+" "))return {lines,literals}}
 throw Error("IMAP server did not finish the mailbox command.");
}
function emailAddress(value:string){const s=String(value||"").trim();const angle=s.match(/<([^<>]+)>/);const candidate=(angle?.[1]||s).trim().toLowerCase();const match=candidate.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/i);return (match?.[0]||candidate).toLowerCase()}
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
async function parseHeaders(raw:string){
 const parsed=await PostalMime.parse(raw),headers=(parsed.headers||[]).map((x:any)=>({name:x.key,value:x.value}));
 const fmt=(v:any)=>formatPostalAddresses(v);
 const get=(n:string)=>String(headers.find((x:any)=>String(x.name).toLowerCase()===n.toLowerCase())?.value||"");
 const from=fmt(parsed.from),address=(from.match(/[a-z0-9.!#$%&'*+/=?^`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/i)||[])[0]||from;
 const automated=/(?:noreply|no-reply|donotreply|do-not-reply|notifications|mailer-daemon|postmaster)/i.test(address)||!!get("List-Unsubscribe")||/^bulk$/i.test(get("Precedence"));
 return {from,to:fmt(parsed.to),subject:parsed.subject||"",date:get("Date"),messageId:get("Message-ID"),inReplyTo:get("In-Reply-To"),references:get("References"),text:parsed.text||"",html:parsed.html||"",raw_headers:headers,automated};
}
function pfMailHtml(v:any){return String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
function pfMailSignature(x:any){if(!x)return {html:'',text:''};const details=[x.sender_name,x.job_title,x.company_name,x.phone,x.website].filter(Boolean),text=[x.signature_text,...details].filter(Boolean).join('\n'),images=(Array.isArray(x.images)?x.images:[]).slice(0,3).map((im:any)=>'<img src="'+String(im.data_url||'')+'" alt="'+pfMailHtml(im.name||'Signature image')+'" style="max-width:96px;max-height:64px;margin:6px 8px 0 0">').join(''),html='<div style="margin-top:16px;padding-top:10px;border-top:1px solid #ddd;font:13px/1.5 Arial,sans-serif;color:#333">'+details.map(pfMailHtml).join('<br>')+(x.signature_text?'<p style="white-space:pre-line">'+pfMailHtml(x.signature_text)+'</p>':'')+images+'</div>';return {html:text?html:'',text}}
async function smtpSend(host:string,user:string,pass:string,from:string,to:string,subject:string,body:string,port:number,displayName="",html=""){
 if(/[\r\n]/.test(to+subject+from+displayName)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from))throw Error("Invalid recipient or message headers.");
 const {c,r}=await smtpConnect(host,port),messageId="<"+crypto.randomUUID()+"@"+APP_HOST+">";
 try{
  const response=async(expect:string)=>{let x=await r.line();while(/^\d{3}-/.test(x))x=await r.line();if(!x.startsWith(expect))throw Error("SMTP rejected the message: "+x.slice(0,180));return x};
  const cmd=async(s:string,e:string)=>{await c.write(te.encode(s+"\r\n"));return await response(e)};
  await cmd("AUTH LOGIN","334");await cmd(btoa(user),"334");await cmd(btoa(pass),"235");await cmd("MAIL FROM:<"+from+">","250");await cmd("RCPT TO:<"+to+">","250");await cmd("DATA","354");
  const encSubject="=?UTF-8?B?"+btoa(String.fromCharCode(...te.encode(subject)))+"?=",encName=displayName?"=?UTF-8?B?"+btoa(String.fromCharCode(...te.encode(displayName)))+"?= <"+from+">":from,boundary="pf_"+crypto.randomUUID().replace(/-/g,""),plain=(body||"").replace(/\r?\n/g,"\r\n"),safeHtml=html||"<div>"+plain.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/\r?\n/g,"<br>")+"</div>";
  const msg="From: "+encName+"\r\nTo: "+to+"\r\nReply-To: "+from+"\r\nMessage-ID: "+messageId+"\r\nSubject: "+encSubject+"\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=\""+boundary+"\"\r\nDate: "+new Date().toUTCString()+"\r\n\r\n--"+boundary+"\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n"+plain+"\r\n--"+boundary+"\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n"+safeHtml+"\r\n--"+boundary+"--\r\n.";
  await c.write(te.encode(msg.replace(/^\./gm,"..")+"\r\n.\r\n"));await response("250");await cmd("QUIT","221");return messageId;
 }finally{c.close()}
}
Deno.serve(async(req:Request)=>{if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return out(405,{error:"Method not allowed"});const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,root=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!root)return out(500,{error:"Credential vault is not configured."});const db=createClient(url,root,{auth:{persistSession:false,autoRefreshToken:false}});let syncStep="reading request",actionName="",folderFound:Record<string,number>={},internal=false,uid="";try{const b=await req.json();actionName=String(b.action||"");internal=b.internal_scheduler===true&&!!b.internal_user_id&&!!req.headers.get("x-pf-cron-secret");if(internal){if(b.action!=="sync")return out(403,{error:"Internal access is limited to mailbox sync."});const candidate=req.headers.get("x-pf-cron-secret")||"";const {data:valid,error:secretError}=await db.rpc("pf_validate_scheduler_secret",{p_candidate:candidate});if(secretError||!valid)return out(401,{error:"Invalid scheduler credentials."});uid=String(b.internal_user_id);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uid))return out(400,{error:"Invalid internal mailbox owner."});}else{const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)return out(401,{error:"Sign in again to continue."});const auth=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}}}),{data:u,error:ue}=await auth.auth.getUser(token);if(ue||!u.user)return out(401,{error:"Your session is invalid or expired."});uid=u.user.id;}
 const rateConfig:any={test:{action:"imap_test",limit:5,window:60},connect:{action:"imap_connect",limit:3,window:60},sync:{action:"imap_sync",limit:1,window:15},send:{action:"imap_send",limit:50,window:60}};
 const rule=rateConfig[actionName];
 if(rule&&!internal){const {data:rateAllowed,error:rateError}=await db.rpc("pf_take_user_rate_slot",{p_user_id:uid,p_action:rule.action,p_limit:rule.limit,p_window_seconds:rule.window});if(rateError)throw rateError;if(!rateAllowed)return out(429,{error:"Please wait before repeating this mailbox action."});}
 if(b.action==="test"||b.action==="connect"){if(b.action==="connect"){const connectPlan=await pfMailboxPlan(db,uid);if(!connectPlan.active)return out(403,{error:"Your subscription has expired. Your workspace is read-only until you renew."});}const email=String(b.email||"").trim().toLowerCase(),imapHost=String(b.imap_host||"").trim(),smtpHost=String(b.smtp_host||"").trim(),smtpPort=Number(b.smtp_port||465),username=String(b.username||email).trim(),password=String(b.password||"");if(!/^\S+@\S+\.\S+$/.test(email))return out(400,{error:"Enter a valid email address."});if(!username||!password||password.length>500)return out(400,{error:"Enter the mailbox username and app password."});if(![465,587].includes(smtpPort))return out(400,{error:"SMTP port must be 465 or 587."});syncStep="testing secure IMAP login";await imapCheck(imapHost,username,password);syncStep="testing SMTP login on port "+smtpPort;await smtpCheck(smtpHost,username,password,smtpPort);if(b.action==="test")return out(200,{success:true,message:"Both secure IMAP and SMTP logins succeeded."});syncStep="saving mailbox connection";const {data:existing,error:findError}=await db.from("email_connections").select("id").eq("user_id",uid).eq("provider","custom_imap_smtp").eq("account_email",email).maybeSingle();if(findError)throw findError;const plan=await pfMailboxPlan(db,uid);if(!existing){const {count,error:countError}=await db.from("email_connections").select("id",{count:"exact",head:true}).eq("user_id",uid).eq("status","connected").in("provider",["gmail","outlook","custom_imap_smtp"]);if(countError)throw countError;if(Number(count||0)>=plan.limit)return out(403,{error:"Your plan allows "+plan.limit+" connected mailbox"+(plan.limit===1?"":"es")+". Upgrade your plan or disconnect a mailbox before adding another."});}let connection:any;if(existing){const {data,error}=await db.from("email_connections").update({display_name:"Other Email (IMAP/SMTP)",status:"connected",last_error:null,capabilities:["inbox_read","inbox_sync","send_email"]}).eq("id",existing.id).eq("user_id",uid).select("id,provider,account_email,display_name,status,capabilities,created_at").single();if(error)throw error;connection=data}else{const {data,error}=await db.from("email_connections").insert({user_id:uid,provider:"custom_imap_smtp",account_email:email,display_name:"Other Email (IMAP/SMTP)",status:"connected",capabilities:["inbox_read","inbox_sync","send_email"]}).select("id,provider,account_email,display_name,status,capabilities,created_at").single();if(error)throw error;connection=data}const secret=JSON.stringify({imap_host:imapHost,imap_port:993,smtp_host:smtpHost,smtp_port:smtpPort,username,password});const {error:se}=await db.rpc("store_email_provider_secret",{p_connection_id:connection.id,p_user_id:uid,p_secret_ciphertext:await encrypt(secret,Deno.env.get("EMAIL_VAULT_KEY")||"")});if(se)throw se;return out(200,{success:true,connection,message:"Mailbox connected securely."})}if(b.action==="sync"){
 const mode=String(b.mode||"incremental");syncStep="loading mailbox connection";
 const id=String(b.connection_id||"");
 const {data:co,error:ce}=await db.from("email_connections").select("id,provider,account_email,last_synced_at,pipeline_backfilled_at,last_error").eq("id",id).eq("user_id",uid).eq("provider","custom_imap_smtp").single();
 if(ce||!co)return out(404,{error:"Custom mailbox connection not found."});
 syncStep="reading saved mailbox credentials";const {data:cipher,error:se}=await db.rpc("read_email_provider_secret",{p_connection_id:id,p_user_id:uid});
 if(se||!cipher)return out(400,{error:"Saved mailbox credentials are unavailable. Reconnect the mailbox."});
 syncStep="connecting securely to the IMAP server";const cfg=JSON.parse(await decrypt(cipher,Deno.env.get("EMAIL_VAULT_KEY")||"",root)),c=await connectTls(cfg.imap_host,993);
 const sinceDate=new Date(Date.now()-30*86400000);
 const since=String(sinceDate.getUTCDate()).padStart(2,"0")+"-"+["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][sinceDate.getUTCMonth()]+"-"+sinceDate.getUTCFullYear();
 let found=0,added=0,skippedHidden=0,skippedSent=0,skippedDuplicate=0,skippedBad=0,matched=0,replies=0,unmatched=0;
 try{
  syncStep="reading the IMAP server greeting";const rr=new Reader(c),greeting=await rr.line();
  if(!greeting.startsWith("* OK"))throw Error("IMAP server did not accept the connection.");
  syncStep="logging in to the mailbox";const login=await imapCommand(c,rr,"A001","LOGIN "+JSON.stringify(cfg.username)+" "+JSON.stringify(cfg.password));
  if(!login.lines.some(x=>/^A001 OK/i.test(x)))throw Error("Incorrect mailbox password or app password. IMAP login was rejected.");
  syncStep="discovering Inbox and Spam/Junk folders";const folders=[{name:"INBOX",label:"Inbox",junk:false}];
  if(/gmail\.com|googlemail\.com/i.test(String(co.account_email||""))){
   folders.push({name:"[Gmail]/Spam",label:"Junk / Spam",junk:true});
  }else{
   const listing=await imapCommand(c,rr,"A002",'LIST "" "*"');
   for(const line of listing.lines){
    const m=line.match(/^\* LIST \([^)]*\)\s+(?:"[^"]*"|NIL)\s+(.+)$/i);if(!m)continue;
    const name=m[1].trim().replace(/^"|"$/g,"").replace(/\\\\/g,"\\");
    if(/(^|[./])(?:junk|spam)(?:$|[ .])/i.test(name)&&!folders.some(x=>x.name.toLowerCase()===name.toLowerCase()))folders.push({name,label:"Junk / Spam",junk:true});
   }
  }
  const candidates:any[]=[];
  for(let fi=0;fi<folders.length;fi++){
   const folder=folders[fi],tag="S"+String(fi+1).padStart(3,"0");syncStep="selecting "+folder.label+" folder";
   try{
    const selected=await imapCommand(c,rr,tag,"SELECT "+JSON.stringify(folder.name));
    if(!selected.lines.some(x=>new RegExp("^"+tag+" OK","i").test(x))){if(fi===0)throw Error("Could not open INBOX.");continue;}
    syncStep="searching "+folder.label+" messages since "+since;const search=await imapCommand(c,rr,tag+"Q","UID SEARCH SINCE "+since);
    const hit=search.lines.find(x=>x.startsWith("* SEARCH "));
    const uids=(hit?hit.slice(9).trim().split(/\s+/).filter(Boolean):[]).map(Number).filter(Number.isSafeInteger);
    folderFound[folder.label]=uids.length;for(const uidNum of uids)candidates.push({uid:uidNum,folder});
   }catch(err){throw new Error("Could not complete "+folder.label+" folder search: "+(err instanceof Error?err.message:"IMAP folder error"));}
  }
  const selectedCandidates=folders.flatMap(folder=>candidates.filter(x=>x.folder.name===folder.name).sort((a,b)=>b.uid-a.uid).slice(0,100));
  const headerRows:any[]=[];
  for(let offset=0;offset<selectedCandidates.length;offset+=20){
   const batch=selectedCandidates.slice(offset,offset+20);
   for(const folder of [...new Set(batch.map(x=>x.folder.name))]){
    const inFolder=batch.filter(x=>x.folder.name===folder);
    if(!inFolder.length)continue;
    try{
     const tag="H"+String(offset+1).padStart(3,"0")+String(headerRows.length+1).padStart(2,"0");
     const reselect=await imapCommand(c,rr,tag+"S","SELECT "+JSON.stringify(folder));
     if(!reselect.lines.some(x=>new RegExp("^"+tag+"S OK","i").test(x)))throw Error("Could not reopen "+folder);
     syncStep="fetching message headers from "+folder;const gmailMailbox=/gmail\.com|googlemail\.com/i.test(String(co.account_email||""));const fetch=await imapCommand(c,rr,tag+"F","UID FETCH "+inFolder.map(x=>x.uid).join(",")+" (UID INTERNALDATE "+(gmailMailbox?"X-GM-MSGID ":"")+"BODY.PEEK[])");
     let lit=0;
     for(const line of fetch.lines){
      const um=line.match(/\bUID\s+(\d+)/i);
      if(line.startsWith("* ")&&um){
       const uidNum=Number(um[1]),literal=fetch.literals[lit++]||"";
       const candidate=inFolder.find(x=>x.uid===uidNum);
       if(candidate){const gmailId=line.match(/\bX-GM-MSGID\s+(\d+)/i)?.[1]||null;headerRows.push({...candidate,gmail_message_id:gmailId,headers:await parseHeaders(literal)});}
      }
     }
     for(const item of inFolder)if(!headerRows.some(x=>x.uid===item.uid&&x.folder.name===item.folder.name))skippedBad++;
    }catch(_){for(const item of inFolder){try{const oneTag="R"+String(item.uid).slice(-8);const one=await imapCommand(c,rr,oneTag,"UID FETCH "+item.uid+" (UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID IN-REPLY-TO REFERENCES)])");const line=one.lines.find(x=>x.startsWith("* ")&&/\bUID\s+\d+/i.test(x));const uidMatch=line?.match(/\bUID\s+(\d+)/i);if(!line||!uidMatch)throw Error("Header fetch failed");headerRows.push({...item,headers:await parseHeaders(one.literals[0]||"")});}catch(err){skippedBad++;console.warn("[Pliko Flow] IMAP header fallback failed",{connection_id:id,uid:item.uid,folder:item.folder?.label,error:err instanceof Error?err.message:String(err)});}}}
   }
  }
  found=selectedCandidates.length;
  const senderOf=(v:string)=>{const m=String(v||"").match(/[a-z0-9.!#$%&'*+/=?^_{}~-]+@[a-z0-9.-]+\.[a-z]{2,}/i);return (m?.[0]||"").toLowerCase()};
  const senders=[...new Set(headerRows.map(x=>senderOf(x.headers.from)).filter(x=>x&&x!==String(co.account_email||"").toLowerCase()))];
  syncStep="matching messages to prospects and sent campaigns";const [pr,ev,hi]=await Promise.all([
   senders.length?db.from("prospects").select("id,email,status").eq("user_id",uid).in("email",senders):Promise.resolve({data:[],error:null}),
   senders.length?db.from("email_delivery_events").select("job_id,recipient_email,provider_message_id,event_data,occurred_at").eq("user_id",uid).eq("status","sent").in("recipient_email",senders).order("occurred_at",{ascending:false}):Promise.resolve({data:[],error:null}),
   db.from("user_hidden_items").select("item_key").eq("user_id",uid).eq("item_type","message")
  ]);
  if(pr.error)throw pr.error;if(ev.error)throw ev.error;if(hi.error)throw hi.error;
  const prospects=new Map((pr.data||[]).map((x:any)=>[String(x.email||"").trim().toLowerCase(),x]));
  const jobIds=[...new Set((ev.data||[]).map((x:any)=>x.job_id).filter(Boolean))];
  const jr=jobIds.length?await db.from("email_campaign_jobs").select("id,campaign_id").eq("user_id",uid).in("id",jobIds):{data:[],error:null};
  if(jr.error)throw jr.error;
  const campaigns=new Map((jr.data||[]).map((x:any)=>[x.id,x.campaign_id]));
  const events=new Map<string,any[]>();
  for(const x of ev.data||[]){const key=String(x.recipient_email||"").trim().toLowerCase();if(!events.has(key))events.set(key,[]);events.get(key)!.push(x);}
  const hidden=new Set((hi.data||[]).map((x:any)=>x.item_key));
  const externalIdFor=(x:any)=>x.gmail_message_id?"gmail:"+x.gmail_message_id:(x.headers?.messageId?"rfc822:"+normId(x.headers.messageId):"imap:"+id+":"+x.uid);
  const externalIds=headerRows.map(externalIdFor);
  const internetIds=[...new Set(headerRows.map(x=>normId(x.headers?.messageId)).filter(Boolean))];
  const [ex,byInternet]=await Promise.all([
   externalIds.length?db.from("inbox_messages").select("id,external_message_id,prospect_id,campaign_id,internet_message_id,from_email,to_email,subject,body,text_body,html_body,raw_headers,automated_hidden,folder_label,is_junk,reply_sentiment,sentiment_confidence,ai_reply_draft,classified_at").eq("user_id",uid).eq("connection_id",id).in("external_message_id",externalIds):Promise.resolve({data:[],error:null}),
   internetIds.length?db.from("inbox_messages").select("id,external_message_id,prospect_id,campaign_id,internet_message_id,from_email,to_email,subject,body,text_body,html_body,raw_headers,automated_hidden,folder_label,is_junk,reply_sentiment,sentiment_confidence,ai_reply_draft,classified_at").eq("user_id",uid).eq("connection_id",id).in("internet_message_id",internetIds):Promise.resolve({data:[],error:null})
  ]);
  if(ex.error)throw ex.error;if(byInternet.error)throw byInternet.error;
  const existing=new Map<string,any>();
  for(const x of [...(byInternet.data||[]),...(ex.data||[])]){if(x.external_message_id)existing.set(x.external_message_id,x);if(x.internet_message_id)existing.set("rfc822:"+normId(x.internet_message_id),x);}
  const {data:deletedRows,error:deletedError}=await db.from("inbox_deleted_messages").select("external_message_id").eq("user_id",uid).eq("connection_id",id);
  if(deletedError)throw deletedError;const deletedExternal=new Set((deletedRows||[]).map((x:any)=>x.external_message_id));
  syncStep="saving incoming messages";for(let batchStart=0;batchStart<headerRows.length;batchStart+=20){
   const batch=headerRows.slice(batchStart,batchStart+20);
   for(const item of batch){
    try{
     const h=item.headers,sender=senderOf(h.from),to=String(h.to||"");
     if(!sender){skippedBad++;continue;}
     const toAddresses=(to.match(/[a-z0-9.!#$%&'*+/=?^_{}~-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)||[]).map(x=>x.toLowerCase());
     if(sender===String(co.account_email||"").toLowerCase()&&!toAddresses.includes(sender)){skippedSent++;continue;}
     const externalId=externalIdFor(item);if(deletedExternal.has(externalId))continue;const old=existing.get(externalId)||(item.headers?.messageId?existing.get("rfc822:"+normId(item.headers.messageId)):null);
     const prospect=prospects.get(sender)||null;
     const can=(events.get(sender)||[]).filter((x:any)=>new Date(x.occurred_at).getTime()<=Date.now());
     const headerIds=[String(h.inReplyTo||"").replace(/[<>]/g,"").toLowerCase(),...String(h.references||"").split(/\s+/).map((x:string)=>x.replace(/[<>]/g,"").toLowerCase())].filter(Boolean);
     let event=can.find((x:any)=>headerIds.includes(String(x.provider_message_id||x.event_data?.internet_message_id||"").replace(/[<>]/g,"").toLowerCase()));
     if(!event){const subject=String(h.subject||"").replace(/^(?:\s*(?:re|fw|fwd)\s*:\s*)+/i,"").trim().toLowerCase();event=can.find((x:any)=>String(x.event_data?.subject||"").replace(/^(?:\s*(?:re|fw|fwd)\s*:\s*)+/i,"").trim().toLowerCase()===subject)||null;}
     const prospectId=prospect?.id||event?.event_data?.prospect_id||old?.prospect_id||null;
     const campaignId=event?(campaigns.get(event.job_id)||event.event_data?.campaign_id||null):(old?.campaign_id||null);
     const feedbackText=String(h.subject||"")+" "+String(h.text||"")+" "+String(h.html||"");
     const isComplaint=/spam complaint|abuse report|reported as spam|user complaint|feedback loop/i.test(feedbackText)||/^(?:abuse|complaints?)@/i.test(sender);
     const isBounce=/delivery status notification|undeliverable|delivery failed|returned mail|failure notice|mail delivery subsystem|could not be delivered|permanent delivery failure/i.test(feedbackText)||/^(?:mailer-daemon|postmaster)@/i.test(sender);
     if(isComplaint||isBounce){
      const targets=[...new Set((feedbackText.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\\.[a-z]{2,}/gi)||[]).map((x:string)=>x.toLowerCase()))].filter((x:string)=>x!==String(co.account_email||"").toLowerCase()&&x!==sender);
      for(const target of targets){
       const {error:suppressionError}=await db.from("email_suppressions").upsert({user_id:uid,email:target,reason:isComplaint?"complaint":"bounce"},{onConflict:"user_id,email"});
       if(suppressionError)throw suppressionError;
       for(const ev of events.get(target)||[]){
        const status=isComplaint?"complaint":"bounced";
        const {error:feedbackError}=await db.from("email_delivery_events").update({status,error_message:isComplaint?"Mailbox reported a spam complaint":"Mailbox reported this recipient as undeliverable",event_data:{...(ev.event_data||{}),feedback_source:"custom_imap_delivery_feedback",feedback_message_id:externalId}}).eq("id",ev.id).eq("user_id",uid).eq("status","sent");
        if(feedbackError)throw feedbackError;
       }
      }
      h.automated=true;
     }
     if(h.automated&&!prospect&&!event){if(old){const next:any={automated_hidden:true,from_email:h.from,to_email:h.to,subject:h.subject,body:h.text||"",text_body:h.text||"",html_body:h.html||"",raw_headers:h.raw_headers||[],folder_label:item.folder.label,is_junk:!!item.folder.junk},patch=changedFields(old,next);if(Object.keys(patch).length){patch.decoded_at=new Date().toISOString();patch.synced_at=new Date().toISOString();const {error:hideError}=await db.from("inbox_messages").update(patch).eq("id",old.id).eq("user_id",uid);if(hideError)throw hideError;}}else{const {error:hideError}=await db.from("inbox_messages").insert({user_id:uid,connection_id:id,provider:"custom_imap_smtp",direction:"inbound",from_email:h.from,to_email:h.to,subject:h.subject,body:h.text||"",text_body:h.text||"",html_body:h.html||"",raw_headers:h.raw_headers||[],automated_hidden:true,decoded_at:new Date().toISOString(),status:"unread",received_at:h.date&&!Number.isNaN(Date.parse(h.date))?new Date(h.date).toISOString():new Date().toISOString(),external_message_id:externalId,external_thread_id:"imap:"+id+":"+item.uid,synced_at:new Date().toISOString(),folder_label:item.folder.label,is_junk:!!item.folder.junk});if(hideError&&hideError.code!=="23505")throw hideError;added++;}continue;}
     if(old&&hidden.has(old.id)){skippedHidden++;continue;}
     const replyProspect=prospect||(pr.data||[]).find((x:any)=>x.id===prospectId)||null;
     if(replyProspect&&["new","contacted"].includes(String(replyProspect.status||"").trim().toLowerCase())){
      const {error:stageError}=await db.from("prospects").update({status:"replied",updated_at:new Date().toISOString()}).eq("id",replyProspect.id).eq("user_id",uid).eq("status",replyProspect.status);
      if(stageError)throw stageError;replyProspect.status="replied";
     }
     const isCampaignReply=!!event&&headerIds.length>0,isLead=!!prospect;
     const analysis=await analyzeReply(h.text||"",replyProspect?.contact_name||"");const isUnsubscribe=analysis.sentiment==="unsubscribe";if(isUnsubscribe){const {error:suppError}=await db.from("email_suppressions").upsert({user_id:uid,email:sender,reason:"unsubscribe"},{onConflict:"user_id,email"});if(suppError)throw suppError;}if(old){const next:any={external_message_id:externalId,internet_message_id:h.messageId||null,from_email:h.from,to_email:h.to,subject:h.subject,body:h.text||"",text_body:h.text||"",html_body:h.html||"",raw_headers:h.raw_headers||[],automated_hidden:false,folder_label:item.folder.label,is_junk:!!item.folder.junk,prospect_id:prospectId,campaign_id:campaignId};if(analysis){next.reply_sentiment=analysis.sentiment;next.sentiment_confidence=analysis.confidence;next.ai_reply_draft=analysis.draft||null;}const patch=changedFields(old,next);if(Object.keys(patch).length){patch.decoded_at=new Date().toISOString();patch.synced_at=new Date().toISOString();if("reply_sentiment" in patch||"sentiment_confidence" in patch||"ai_reply_draft" in patch)patch.classified_at=new Date().toISOString();const {error:updateError}=await db.from("inbox_messages").update(patch).eq("id",old.id).eq("user_id",uid);if(updateError)throw updateError;}if(prospectId){matched++;await db.from("campaign_sequence_enrollments").update({status:isUnsubscribe?"unsubscribed":"replied",stopped_reason:isUnsubscribe?"Recipient requested no further email":"Recipient replied",updated_at:new Date().toISOString()}).eq("prospect_id",prospectId).eq("user_id",uid).eq("status","active");}if(isCampaignReply)replies++;skippedDuplicate++;continue;}
     const body=String(h.text||"").slice(0,204800);
     const received=h.date&&!Number.isNaN(Date.parse(h.date))?new Date(h.date).toISOString():new Date().toISOString();
     const row={user_id:uid,connection_id:id,provider:"custom_imap_smtp",direction:"inbound",from_email:h.from,to_email:h.to,subject:h.subject,body,text_body:body,html_body:String(h.html||"").slice(0,204800),raw_headers:h.raw_headers||[],automated_hidden:false,decoded_at:new Date().toISOString(),status:"unread",received_at:received,external_message_id:externalId,external_thread_id:"imap:"+id+":"+item.uid,synced_at:new Date().toISOString(),prospect_id:prospectId,campaign_id:campaignId,internet_message_id:h.messageId||null,in_reply_to:h.inReplyTo||null,references_header:h.references||null,reply_sentiment:analysis.sentiment,sentiment_confidence:analysis.confidence,ai_reply_draft:analysis.draft||null,classified_at:new Date().toISOString(),folder_label:item.folder.label,is_junk:!!item.folder.junk};
     const {error:ins}=await db.from("inbox_messages").insert(row);
     if(ins){if(ins.code==="23505"){skippedDuplicate++;continue;}throw ins;}
     added++;if(isCampaignReply)replies++;if(prospectId){matched++;await db.from("campaign_sequence_enrollments").update({status:isUnsubscribe?"unsubscribed":"replied",stopped_reason:isUnsubscribe?"Recipient requested no further email":"Recipient replied",updated_at:new Date().toISOString()}).eq("prospect_id",prospectId).eq("user_id",uid).eq("status","active");}else unmatched++;
    }catch(err){skippedBad++;console.warn("[Pliko Flow] IMAP message processing failed",{connection_id:id,uid:item.uid,folder:item.folder?.label,error:err instanceof Error?err.message:String(err)});continue;}
   }
  }
  await imapCommand(c,rr,"Z999","LOGOUT");
 }finally{c.close();}
 const syncAt=new Date().toISOString();
 const syncUpdate=await db.from("email_connections").update({last_synced_at:syncAt,pipeline_backfilled_at:co.pipeline_backfilled_at||syncAt,last_error:skippedBad?skippedBad+" message(s) could not be parsed or saved during IMAP sync.":null}).eq("id",id).eq("user_id",uid);if(syncUpdate.error)throw syncUpdate.error;
 return out(200,{success:true,provider:"custom_imap_smtp",mailbox:co.account_email,mode,folders:["INBOX",...(/gmail\.com|googlemail\.com/i.test(String(co.account_email||""))?["[Gmail]/Spam"]:["Junk / Spam"])],folder_counts:folderFound,found,new:added,synced:added,skipped:{hidden_by_you:skippedHidden,sent_by_you:skippedSent,duplicates:skippedDuplicate,bad_messages:skippedBad},matched,replies,unmatched});
}if(b.action==="send"){const plan=await pfMailboxPlan(db,uid);if(!plan.active)return out(403,{error:"Your subscription has expired. Your workspace is read-only until you renew."});const id=String(b.connection_id||""),to=String(b.to||"").trim().toLowerCase(),subject=String(b.subject||""),body=String(b.body||"");if(!id||!subject.trim()||!body.trim())return out(400,{error:"Connection, subject and message are required."});const {data:co,error:ce}=await db.from("email_connections").select("id,provider,account_email").eq("id",id).eq("user_id",uid).eq("provider","custom_imap_smtp").single();if(ce||!co)return out(404,{error:"Custom mailbox connection not found."});const {data:cipher,error:se}=await db.rpc("read_email_provider_secret",{p_connection_id:id,p_user_id:uid});if(se||!cipher)return out(400,{error:"Saved mailbox credentials are unavailable. Reconnect the mailbox."});syncStep="decrypting saved mailbox credentials";const cfg=JSON.parse(await decrypt(cipher,Deno.env.get("EMAIL_VAULT_KEY")||root,root));let senderName=String(b.sender_name||""),html=String(b.html||""),textBody=String(b.text||body);if(!senderName&&!html){const {data:identity,error:identityError}=await db.from("mailbox_identities").select("sender_name,job_title,company_name,phone,website,signature_text,images").eq("user_id",uid).eq("connection_id",id).maybeSingle();if(identityError)throw identityError;if(identity){senderName=String(identity.sender_name||"");const sig=pfMailSignature(identity);html=body.replace(/\r?\n/g,"<br>")+sig.html;textBody=body+(sig.text?"\n\n"+sig.text:"");}}const smtpHost=String(cfg.smtp_host||"").trim(),configuredPort=Number(cfg.smtp_port||465),effectivePort=configuredPort;syncStep="connecting to SMTP server "+smtpHost+":"+effectivePort;const messageId=await smtpSend(smtpHost,cfg.username,cfg.password,co.account_email,to,subject,textBody,effectivePort,senderName,html);syncStep="updating prospect after successful SMTP send";const {data:lead,error:leadError}=await db.from("prospects").select("id,status").eq("user_id",uid).ilike("email",to).maybeSingle();if(leadError)throw leadError;if(lead&&String(lead.status||"").trim().toLowerCase()==="new"){const {error:stageError}=await db.from("prospects").update({status:"contacted",contacted_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",lead.id).eq("user_id",uid).eq("status",lead.status);if(stageError)throw stageError;}return out(200,{success:true,message_id:messageId,message:"Email sent through the connected mailbox."})}return out(400,{error:"Unknown action."})}catch(e){const detail=e instanceof Error?e.message:"Unknown mailbox error.";console.error("[ProspectFlow] mailbox action failed",{action:actionName,step:syncStep,error:detail});return out(400,{error:(actionName==="sync"?"Mailbox sync failed during "+syncStep+". ":actionName==="send"?"Email could not be sent. ": "Mailbox connection failed during "+syncStep+". ")+detail})}});
