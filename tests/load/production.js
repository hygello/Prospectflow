import http from "k6/http";
import { check, fail, sleep } from "k6";
import { Rate } from "k6/metrics";

const failedChecks = new Rate("failed_checks");

const BASE_URL = (__ENV.BASE_URL || "https://prospectflow-solutions.onrender.com").replace(/\/$/, "");
const SUPABASE_URL = (__ENV.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = __ENV.SUPABASE_ANON_KEY || "";
const JWT = __ENV.PLIKOFLOW_TEST_JWT || "";

export const options = {
  stages: [
    { duration: "30s", target: 100 },
    { duration: "30s", target: 250 },
    { duration: "30s", target: 500 },
    { duration: "30s", target: 750 },
    { duration: "30s", target: 1000 },
    { duration: "60s", target: 1000 },
    { duration: "30s", target: 0 },
  ],
  gracefulRampDown: "20s",
  thresholds: {
    http_req_failed: ["rate<0.05"],
    failed_checks: ["rate<0.05"],
    "http_req_duration{target:app}": ["p(95)<3000"],
    "http_req_duration{target:prospects}": ["p(95)<3000"],
    "http_req_duration{target:subscriptions}": ["p(95)<3000"],
  },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
};

export function setup() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !JWT) {
    fail("Configure SUPABASE_URL, SUPABASE_ANON_KEY and PLIKOFLOW_TEST_JWT as GitHub Actions secrets.");
  }

  const auth = http.get(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${JWT}`,
    },
    tags: { target: "auth_preflight" },
    timeout: "15s",
  });

  if (auth.status !== 200) {
    fail(`Test JWT validation failed (HTTP ${auth.status}). No load was generated.`);
  }

  const subscriptions = http.get(
    `${SUPABASE_URL}/rest/v1/subscriptions?select=price_id,status,ends_at&order=created_at.desc&limit=10`,
    {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${JWT}`,
      },
      tags: { target: "subscription_preflight" },
      timeout: "15s",
    },
  );

  if (subscriptions.status !== 200) {
    fail(`Could not verify the test account subscription (HTTP ${subscriptions.status}). No load was generated.`);
  }

  let rows;
  try {
    rows = subscriptions.json();
  } catch (_) {
    fail("Subscription preflight returned invalid JSON. No load was generated.");
  }

  const now = Date.now();
  const active = Array.isArray(rows) && rows.some((row) =>
    row.status === "active" && (!row.ends_at || new Date(row.ends_at).getTime() > now)
  );

  if (!active) {
    fail("The supplied test account has no active subscription row. Use a dedicated highest-tier test account JWT. No load was generated.");
  }

  console.log("Preflight passed: authenticated test account has an active subscription. The load phase uses read-only requests.");
  return { startedAt: new Date().toISOString() };
}

export default function () {
  const headers = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${JWT}`,
    Accept: "application/json",
  };

  const requests = [
    ["app", {
      method: "GET",
      url: BASE_URL + "/",
      params: { tags: { target: "app" }, timeout: "20s" },
    }],
    ["prospects", {
      method: "GET",
      url: `${SUPABASE_URL}/rest/v1/prospects?select=id&limit=1`,
      params: { headers, tags: { target: "prospects" }, timeout: "20s" },
    }],
    ["subscriptions", {
      method: "GET",
      url: `${SUPABASE_URL}/rest/v1/subscriptions?select=price_id,status,ends_at&order=created_at.desc&limit=10`,
      params: { headers, tags: { target: "subscriptions" }, timeout: "20s" },
    }],
  ];

  const responses = http.batch(requests.map(([, request]) => request));

  for (let i = 0; i < responses.length; i++) {
    const [name] = requests[i];
    const response = responses[i];
    const ok = name === "app"
      ? response.status >= 200 && response.status < 400
      : response.status === 200;

    failedChecks.add(!ok, { target: name });
    check(response, {
      [`${name}: expected successful response`]: () => ok,
    }, { target: name });
  }

  sleep(1);
}
