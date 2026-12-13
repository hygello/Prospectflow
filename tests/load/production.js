import http from "k6/http";
import { check, sleep } from "k6";
import { Rate } from "k6/metrics";

const failedChecks = new Rate("failed_checks");

const BASE_URL = (__ENV.BASE_URL || "https://prospectflow-solutions.onrender.com").replace(/\/$/, "");
const SUPABASE_URL = (__ENV.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = __ENV.SUPABASE_ANON_KEY || "";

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
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error("Configure SUPABASE_URL and SUPABASE_ANON_KEY as GitHub Actions secrets.");
  }

  const settings = http.get(`${SUPABASE_URL}/auth/v1/settings`, {
    headers: { apikey: SUPABASE_ANON_KEY },
    tags: { target: "supabase_preflight" },
    timeout: "15s",
  });

  if (settings.status !== 200) {
    throw new Error(`Supabase public API key preflight failed (HTTP ${settings.status}). No load was generated.`);
  }

  console.log("Preflight passed. Running public, read-only load checks; no user JWT or paid test account is required.");
}

export default function () {
  const headers = {
    apikey: SUPABASE_ANON_KEY,
    Accept: "application/json",
  };

  const protectedReadParams = {
    headers,
    responseCallback: http.expectedStatuses(200, 401, 403),
    timeout: "20s",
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
      params: { ...protectedReadParams, tags: { target: "prospects" } },
    }],
    ["subscriptions", {
      method: "GET",
      url: `${SUPABASE_URL}/rest/v1/subscriptions?select=price_id,status,ends_at&order=created_at.desc&limit=10`,
      params: { ...protectedReadParams, tags: { target: "subscriptions" } },
    }],
  ];

  const responses = http.batch(requests.map(([, request]) => request));

  for (let i = 0; i < responses.length; i++) {
    const [name] = requests[i];
    const response = responses[i];
    const ok = name === "app"
      ? response.status >= 200 && response.status < 400
      : [200, 401, 403].includes(response.status);

    failedChecks.add(!ok, { target: name });
    check(response, {
      [`${name}: expected app success or protected API response`]: () => ok,
    }, { target: name });
  }

  sleep(1);
}
