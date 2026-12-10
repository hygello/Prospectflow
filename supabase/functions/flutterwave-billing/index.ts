import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const APP_ORIGIN=(Deno.env.get("APP_ORIGIN")||"").replace(/\/+$/,"");
const cors = {
  "Access-Control-Allow-Origin": APP_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, verif-hash",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const addUtcMonths = (date: Date, months: number) => {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  target.setUTCHours(date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds());
  return target;
};
const safeEqual = (a: string, b: string) => {
  const aa = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
};

async function verifyByReference(secretKey: string, txRef: string, transactionId?: string | null) {
  const url = transactionId
    ? `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transactionId)}/verify`
    : `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${secretKey}`, Accept: "application/json" },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.status !== "success" || !payload?.data) {
    console.error("Flutterwave transaction verification request failed", { http_status: response.status });
    return { ok: false, data: null };
  }
  return { ok: true, data: payload.data };
}

async function confirmPayment(admin: any, secretKey: string, tx: any, transactionId?: string | null) {
  const result = await verifyByReference(secretKey, tx.tx_ref, transactionId);
  const payment = result.data;
  if (!result.ok || !payment) return { verified: false, status: "pending" };
  const paidAmount = Number(payment.amount);
  const expectedMinor = Number(tx.amount_minor);
  const paidMinor = paidAmount * 100;
  const valid = payment.status === "successful" &&
    String(payment.tx_ref ?? "") === tx.tx_ref &&
    String(payment.currency ?? "").toUpperCase() === String(tx.currency).toUpperCase() &&
    Number.isSafeInteger(expectedMinor) && expectedMinor > 0 && expectedMinor <= 100_000_000_000 &&
    Number.isFinite(paidMinor) && Math.abs(paidMinor - expectedMinor) < 0.00001 &&
    Math.round(paidMinor) === expectedMinor;
  if (!valid) {
    if (payment.status === "failed" || payment.status === "cancelled") {
      await admin.from("payment_transactions").update({ status: "failed", provider_transaction_id: String(payment.id ?? transactionId ?? "") || null })
        .eq("id", tx.id).eq("status", "pending");
      if (tx.subscription_id) {
        await admin.from("subscriptions").update({ status: "payment_failed", updated_at: new Date().toISOString() })
          .eq("id", tx.subscription_id).eq("status", "pending");
      }
      return { verified: false, status: "failed" };
    }
    return { verified: false, status: "pending" };
  }

  const now = new Date();
  const { data: planSub, error: planSubError } = await admin.from("subscriptions")
    .select("price_id,starts_at,ends_at,status").eq("id", tx.subscription_id).eq("user_id", tx.user_id).maybeSingle();
  if (planSubError || !planSub) return { verified: false, status: "pending", error: "Subscription record could not be found" };
  const { data: plan } = await admin.from("subscription_prices").select("duration_months")
    .eq("id", planSub.price_id).maybeSingle();
  const months = Number(plan?.duration_months ?? 0);
  if (![1, 3, 6, 12].includes(months)) {
    return { verified: false, status: "pending", error: "Subscription duration could not be validated" };
  }

  if (tx.status !== "successful") {
    const { error: txError } = await admin.from("payment_transactions").update({
      status: "successful",
      provider_transaction_id: String(payment.id ?? transactionId ?? ""),
      verified_at: now.toISOString(),
    }).eq("id", tx.id).eq("status", "pending");
    if (txError) return { verified: false, status: "pending", error: "Could not record verified payment" };
  }
  if (planSub.status !== "active") {
    const { data: latestActive, error: latestError } = await admin.from("subscriptions")
      .select("ends_at").eq("user_id", tx.user_id).eq("status", "active").neq("id", tx.subscription_id)
      .order("ends_at", { ascending: false }).limit(1).maybeSingle();
    if (latestError) return { verified: false, status: "pending", error: "Could not load the current subscription end date" };
    const latestEnd = latestActive?.ends_at ? new Date(latestActive.ends_at) : null;
    const start = latestEnd && Number.isFinite(latestEnd.getTime()) && latestEnd > now ? latestEnd : now;
    const end = addUtcMonths(start, months);
    const { error: subError } = await admin.from("subscriptions").update({
      status: "active", starts_at: start.toISOString(), ends_at: end.toISOString(), updated_at: now.toISOString(),
    }).eq("id", tx.subscription_id).eq("user_id", tx.user_id).neq("status", "active");
    if (subError) return { verified: false, status: "pending", error: "Payment verified but subscription activation failed" };
  }
  return { verified: true, status: "successful" };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const secretKey = Deno.env.get("FLW_SECRET_KEY");
  const secretHash = Deno.env.get("FLW_SECRET_HASH");
  const redirectUrl = APP_ORIGIN + "/billing-return.html";

  if (!supabaseUrl || !serviceKey || !anonKey) return json({ error: "Server configuration incomplete" }, 500);
  if (!secretKey) return json({ error: "Flutterwave secret key is missing. Configure FLW_SECRET_KEY in Supabase Function Secrets." }, 503);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  // Standard Checkout webhooks use the verif-hash header configured in Flutterwave Dashboard.
  if (req.headers.has("verif-hash")) {
    const receivedHash = req.headers.get("verif-hash") ?? "";
    if (!secretHash || !safeEqual(receivedHash, secretHash)) return json({ error: "Invalid webhook signature" }, 401);
    const event = await req.json().catch(() => ({}));
    const data = event?.data ?? {};
    const txRef = String(data?.tx_ref ?? "").trim();
    if (!txRef) return json({ received: true, ignored: true });
    const { data: tx } = await admin.from("payment_transactions")
      .select("id,user_id,subscription_id,amount_minor,currency,tx_ref,provider_transaction_id,status")
      .eq("tx_ref", txRef).maybeSingle();
    if (!tx) {
      // Credit bundles share the existing Flutterwave webhook endpoint with subscriptions.
      const { data: creditPurchase } = await admin.from("lead_search_credit_purchases")
        .select("id,user_id,credits,amount_minor,currency,tx_ref,status")
        .eq("tx_ref", txRef).maybeSingle();
      if (creditPurchase) {
        if (creditPurchase.status === "successful") return json({ received: true, verified: true, duplicate: true });
        const verified = await verifyByReference(secretKey, txRef, data?.id ? String(data.id) : null);
        const payment = verified.data;
        const paidMinor = Number(payment?.amount) * 100;
        const expectedMinor = Number(creditPurchase.amount_minor);
        const valid = verified.ok && payment?.status === "successful" &&
          String(payment?.tx_ref ?? "") === txRef &&
          String(payment?.currency ?? "").toUpperCase() === "NGN" &&
          Number.isFinite(paidMinor) && Math.round(paidMinor) === expectedMinor &&
          Math.abs(paidMinor - expectedMinor) < 0.00001;
        if (valid) {
          const { error: grantError } = await admin.rpc("pf_grant_lead_search_credits", {
            p_purchase_id: creditPurchase.id,
            p_provider_transaction_id: String(payment?.id ?? data?.id ?? ""),
          });
          if (grantError) console.error("Flutterwave webhook credit grant failed", grantError);
          await admin.schema("private").from("flutterwave_webhook_events").insert({
            event_id: event?.id ? String(event.id) : null, tx_ref: txRef,
            event_type: event?.event ?? null, signature_valid: true, payload: event,
            processed_at: new Date().toISOString(),
            processing_error: grantError ? "Verified payment; credit grant needs retry" : null,
          });
          return json({ received: true, verified: !grantError });
        }
        if (payment?.status === "failed" || payment?.status === "cancelled") {
          await admin.from("lead_search_credit_purchases").update({
            status: "failed",
            provider_transaction_id: String(payment?.id ?? data?.id ?? "") || null,
          }).eq("id", creditPurchase.id).eq("status", "pending");
        }
        await admin.schema("private").from("flutterwave_webhook_events").insert({
          event_id: event?.id ? String(event.id) : null, tx_ref: txRef,
          event_type: event?.event ?? null, signature_valid: true, payload: event,
          processed_at: new Date().toISOString(),
          processing_error: "Credit payment is not yet verified",
        });
        return json({ received: true, verified: false });
      }
      await admin.schema("private").from("flutterwave_webhook_events").insert({
        event_id: event?.id ? String(event.id) : null, tx_ref: txRef,
        event_type: event?.event ?? null, signature_valid: true, payload: event,
        processing_error: "Payment reference was not found",
      });
      return json({ received: true, ignored: true });
    }
    const outcome = await confirmPayment(admin, secretKey, tx, data?.id ? String(data.id) : null);
    await admin.schema("private").from("flutterwave_webhook_events").insert({
      event_id: event?.id ? String(event.id) : null, tx_ref: txRef,
      event_type: event?.event ?? null, signature_valid: true, payload: event,
      processed_at: new Date().toISOString(),
      processing_error: outcome.verified ? null : (outcome.error ?? "Payment is not yet verified"),
    });
    return json({ received: true, verified: Boolean(outcome.verified) });
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Sign in required" }, 401);
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user?.email) return json({ error: "Invalid session" }, 401);

  const body = await req.json().catch(() => ({}));
  if (body?.action === "verify") {
    const txRef = String(body?.tx_ref ?? "").trim();
    const transactionId = body?.transaction_id ? String(body.transaction_id) : null;
    if (!txRef) return json({ error: "Payment reference is required" }, 400);
    const { data: tx, error: lookupError } = await admin.from("payment_transactions")
      .select("id,user_id,subscription_id,amount_minor,currency,tx_ref,provider_transaction_id,status")
      .eq("tx_ref", txRef).eq("user_id", authData.user.id).maybeSingle();
    if (lookupError || !tx) return json({ error: "Payment record not found" }, 404);
    const outcome = await confirmPayment(admin, secretKey, tx, transactionId ?? tx.provider_transaction_id);
    if (outcome.error) return json({ error: outcome.error }, 500);
    return json(outcome);
  }

  const { data: checkoutAllowed, error: checkoutRateError } = await admin.rpc("pf_take_user_rate_slot", {
    p_user_id: authData.user.id, p_action: "flutterwave_checkout", p_limit: 3, p_window_seconds: 300,
  });
  if (checkoutRateError) return json({ error: "Checkout is temporarily unavailable. Please try again shortly." }, 503);
  if (!checkoutAllowed) return json({ error: "Too many checkout attempts. Please wait a few minutes and try again." }, 429);

  const priceId = body?.price_id;
  const currency = String(body?.currency ?? "USD").toUpperCase();
  if (!["access-1-month", "access-3-months", "access-6-months", "access-12-months"].includes(priceId) ||
      !["USD", "NGN"].includes(currency)) {
    return json({ error: "Choose a valid subscription duration and currency" }, 400);
  }
  const { data: price, error: priceError } = await admin.from("subscription_prices")
    .select("*").eq("id", priceId).eq("active", true).single();
  if (priceError || !price) return json({ error: "Plan unavailable" }, 404);
  const amountMinor = currency === "USD" ? Number(price.usd_amount_minor) : Number(price.ngn_amount_minor);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > 100_000_000_000) {
    return json({ error: "Pricing has not been configured for this currency" }, 409);
  }
  const txRef = `PF-${crypto.randomUUID().replaceAll("-", "")}`;
  const { data: sub, error: subError } = await admin.from("subscriptions").insert({
    user_id: authData.user.id, price_id: price.id, status: "pending", currency, amount_minor: amountMinor,
  }).select("id").single();
  if (subError || !sub) {
    console.error("Could not create pending subscription", subError);
    return json({ error: "Could not prepare your subscription. Please try again." }, 500);
  }
  const { error: txError } = await admin.from("payment_transactions").insert({
    user_id: authData.user.id, subscription_id: sub.id, provider: "flutterwave",
    tx_ref: txRef, currency, amount_minor: amountMinor, status: "pending",
  });
  if (txError) {
    await admin.from("subscriptions").update({ status: "payment_failed", updated_at: new Date().toISOString() }).eq("id", sub.id);
    return json({ error: "Could not prepare your payment. Please try again." }, 500);
  }

  try {
    const checkoutPayload = {
      tx_ref: txRef,
      amount: amountMinor / 100,
      currency,
      redirect_url: redirectUrl,
      customer: { email: authData.user.email },
    };
    console.log("Flutterwave checkout request shape", {
      keys: Object.keys(checkoutPayload),
      amount: checkoutPayload.amount,
      currency: checkoutPayload.currency,
      tx_ref_length: checkoutPayload.tx_ref.length,
      redirect_url_valid: (() => { try { const u = new URL(checkoutPayload.redirect_url); return u.protocol === "https:" && Boolean(u.hostname); } catch { return false; } })(),
      customer_email_present: Boolean(checkoutPayload.customer.email),
      customer_email_format_valid: checkoutPayload.customer.email === checkoutPayload.customer.email.trim() && !/\s/.test(checkoutPayload.customer.email) && checkoutPayload.customer.email.indexOf("@") > 0 && checkoutPayload.customer.email.split("@")[1]?.includes("."),
    });
    const response = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(checkoutPayload),
    });
    const payload = await response.json().catch(() => ({}));
    const checkoutUrl = payload?.data?.link;
    if (!response.ok || payload?.status !== "success" || !checkoutUrl) {
      console.error("Flutterwave Standard Checkout rejected", { http_status: response.status });
      throw new Error("Flutterwave hosted checkout creation failed.");
    }
    const { error: saveError } = await admin.from("payment_transactions")
      .update({ checkout_url: checkoutUrl }).eq("tx_ref", txRef);
    if (saveError) throw new Error("Checkout was created, but ProspectFlow could not save its payment reference.");
    return json({ checkout_url: checkoutUrl, tx_ref: txRef });
  } catch (error) {
    console.error("Flutterwave hosted checkout exception");
    await admin.from("payment_transactions").update({ status: "failed" }).eq("tx_ref", txRef);
    await admin.from("subscriptions").update({ status: "payment_failed", updated_at: new Date().toISOString() }).eq("id", sub.id);
    return json({ error: "Flutterwave checkout setup failed. Please try again." }, 502);
  }
});
