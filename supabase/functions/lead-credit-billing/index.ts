import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const APP_ORIGIN=(Deno.env.get("APP_ORIGIN")||"").replace(/\/+$/,"");
const cors={
 "Access-Control-Allow-Origin":APP_ORIGIN,
 "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, verif-hash",
 "Access-Control-Allow-Methods":"POST, OPTIONS",
 "Vary":"Origin"
};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const safeEqual=(a:string,b:string)=>{const x=new TextEncoder().encode(a),y=new TextEncoder().encode(b);if(x.length!==y.length)return false;let n=0;for(let i=0;i<x.length;i++)n|=x[i]^y[i];return n===0;};
const bundlePrices:Record<number,number>={10:700000,20:1400000,30:2100000,40:2800000,50:3500000,60:4200000,100:7000000};

async function verifyFlutterwave(secret:string,txRef:string,transactionId?:string|null){
 const endpoint=transactionId
  ? "https://api.flutterwave.com/v3/transactions/"+encodeURIComponent(transactionId)+"/verify"
  : "https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref="+encodeURIComponent(txRef);
 const response=await fetch(endpoint,{headers:{Authorization:"Bearer "+secret,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
 const payload=await response.json().catch(()=>({}));
 if(!response.ok||payload?.status!=="success"||!payload?.data)return {ok:false,data:null};
 return {ok:true,data:payload.data};
}
async function settle(admin:any,secret:string,purchase:any,transactionId?:string|null){
 if(purchase.status==="successful"){
  const {data:wallet}=await admin.from("lead_search_credit_wallets").select("balance").eq("user_id",purchase.user_id).maybeSingle();
  return {verified:true,status:"successful",balance:Number(wallet?.balance||0),duplicate:true};
 }
 const result=await verifyFlutterwave(secret,purchase.tx_ref,transactionId);
 const payment=result.data;
 if(!result.ok||!payment)return {verified:false,status:"pending"};
 const paidMinor=Number(payment.amount)*100,expected=Number(purchase.amount_minor);
 const valid=payment.status==="successful"&&String(payment.tx_ref||"")===purchase.tx_ref&&String(payment.currency||"").toUpperCase()==="NGN"&&Number.isFinite(paidMinor)&&Math.round(paidMinor)===expected&&Math.abs(paidMinor-expected)<0.00001;
 if(!valid){
  if(payment.status==="failed"||payment.status==="cancelled"){
   await admin.from("lead_search_credit_purchases").update({status:"failed",provider_transaction_id:String(payment.id||transactionId||"")||null}).eq("id",purchase.id).eq("status","pending");
   return {verified:false,status:"failed"};
  }
  return {verified:false,status:"pending"};
 }
 const {data:grant,error}=await admin.rpc("pf_grant_lead_search_credits",{p_purchase_id:purchase.id,p_provider_transaction_id:String(payment.id||transactionId||"")});
 if(error){console.error("Credit grant RPC failed",error);return {verified:false,status:"pending",error:"Payment verified but credits are still being applied. Please retry verification."};}
 return {verified:true,status:"successful",balance:Number(grant?.[0]?.balance||0),credits:Number(grant?.[0]?.credits||purchase.credits)};
}

Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const supabaseUrl=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),anonKey=Deno.env.get("SUPABASE_ANON_KEY"),secretKey=Deno.env.get("FLW_SECRET_KEY"),secretHash=Deno.env.get("FLW_SECRET_HASH");
 if(!APP_ORIGIN||!supabaseUrl||!serviceKey||!anonKey)return json({error:"Server configuration incomplete"},500);
 if(!secretKey)return json({error:"Flutterwave secret key is missing. Configure FLW_SECRET_KEY in Supabase Function Secrets."},503);
 const admin=createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});

 // Flutterwave server webhook: validate the configured verif-hash, then verify the transaction directly with Flutterwave.
 if(req.headers.has("verif-hash")){
  const received=req.headers.get("verif-hash")||"";
  if(!secretHash||!safeEqual(received,secretHash))return json({error:"Invalid webhook signature"},401);
  const event=await req.json().catch(()=>({})),data=event?.data||{},txRef=String(data.tx_ref||"").trim();
  if(!txRef)return json({received:true,ignored:true});
  const {data:purchase}=await admin.from("lead_search_credit_purchases").select("*").eq("tx_ref",txRef).maybeSingle();
  if(!purchase)return json({received:true,ignored:true});
  if(purchase.status==="successful")return json({received:true,verified:true,duplicate:true});
  const outcome=await settle(admin,secretKey,purchase,data.id?String(data.id):null);
  return json({received:true,verified:!!outcome.verified});
 }

 const authHeader=req.headers.get("Authorization")||"";
 if(!authHeader)return json({error:"Sign in required"},401);
 const userClient=createClient(supabaseUrl,anonKey,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:authData,error:authError}=await userClient.auth.getUser();
 if(authError||!authData.user?.email)return json({error:"Invalid session"},401);
 const user=authData.user,body=await req.json().catch(()=>({})),action=String(body?.action||"");

 if(action==="wallet"){
  const {data:wallet,error}=await admin.from("lead_search_credit_wallets").select("balance").eq("user_id",user.id).maybeSingle();
  if(error)return json({error:"Could not load your credit balance."},500);
  const {data:ledger}=await admin.from("lead_search_credit_ledger").select("id,entry_type,credits_delta,balance_after,description,created_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(15);
  const lifetime=String(user.email||"").toLowerCase()==="bahdboidancer@gmail.com"&&user.app_metadata?.lifetime_access===true&&user.app_metadata?.access_grant==="complimentary_lifetime";let monthlyLimit=lifetime?30:0;
  if(!lifetime){const {data:subs,error:subError}=await admin.from("subscriptions").select("price_id,ends_at").eq("user_id",user.id).eq("status","active").order("created_at",{ascending:false}).limit(5);if(subError)return json({error:"Could not load your subscription allowance."},500);const active=(subs||[]).find((x:any)=>!x.ends_at||new Date(x.ends_at).getTime()>Date.now());if(active){const limits:Record<string,number>={"starter-monthly":20,"professional-monthly":40,"business-monthly":50};monthlyLimit=limits[String(active.price_id||"")]||30;}}
  return json({balance:Number(wallet?.balance||0),ledger:ledger||[],monthly_search_limit:monthlyLimit});
 }
 if(action==="create"){
  const credits=Number(body?.credits),amountMinor=bundlePrices[credits];
  if(!amountMinor)return json({error:"Choose one of the available credit bundles."},400);
  const txRef="PLT-CRED-"+crypto.randomUUID().replaceAll("-","");
  const {data:purchase,error:insertError}=await admin.from("lead_search_credit_purchases").insert({
   user_id:user.id,credits,currency:"NGN",amount_minor:amountMinor,tx_ref:txRef,status:"pending"
  }).select("id,credits,amount_minor,tx_ref").single();
  if(insertError||!purchase){console.error("Credit purchase record failed",insertError);return json({error:"Could not prepare your credit purchase. Please try again."},500);}
  try{
   const payload={tx_ref:txRef,amount:amountMinor/100,currency:"NGN",redirect_url:APP_ORIGIN+"/billing-return.html?type=credits",customer:{email:user.email},customizations:{title:"Pliko Flow Lead Finder credits",description:credits+" additional Lead Finder searches"}};
   const response=await fetch("https://api.flutterwave.com/v3/payments",{method:"POST",headers:{Authorization:"Bearer "+secretKey,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
   const result=await response.json().catch(()=>({})),checkout=result?.data?.link;
   if(!response.ok||result?.status!=="success"||!checkout)throw new Error("Flutterwave checkout could not be created.");
   const {error:saveError}=await admin.from("lead_search_credit_purchases").update({checkout_url:checkout}).eq("id",purchase.id);
   if(saveError)throw new Error("Checkout was created but the reference could not be saved.");
   return json({checkout_url:checkout,tx_ref:txRef,credits,amount_minor:amountMinor,currency:"NGN"});
  }catch(e){
   console.error("Flutterwave credit checkout failed",String(e));
   await admin.from("lead_search_credit_purchases").update({status:"failed"}).eq("id",purchase.id).eq("status","pending");
   return json({error:"Flutterwave checkout could not be prepared. Please try again."},502);
  }
 }
 if(action==="verify"){
  const txRef=String(body?.tx_ref||"").trim();
  if(!txRef)return json({error:"Payment reference is required."},400);
  const {data:purchase,error}=await admin.from("lead_search_credit_purchases").select("*").eq("tx_ref",txRef).eq("user_id",user.id).maybeSingle();
  if(error||!purchase)return json({error:"Credit purchase not found."},404);
  if(purchase.status==="successful"){
   const {data:wallet}=await admin.from("lead_search_credit_wallets").select("balance").eq("user_id",user.id).maybeSingle();
   return json({verified:true,status:"successful",balance:Number(wallet?.balance||0),credits:purchase.credits});
  }
  const outcome=await settle(admin,secretKey,purchase,body?.transaction_id?String(body.transaction_id):null);
  if(outcome.error)return json({error:outcome.error},500);
  return json(outcome);
 }
 return json({error:"Unknown action."},400);
});