import http from "k6/http";
import { check, sleep } from "k6";
import { Rate } from "k6/metrics";

const failedChecks = new Rate("failed_checks");

const BASE_URL = (__ENV.BASE_URL || "https://prospectflow-solutions.onrender.com").replace(/\/$/, "");
const SUPABASE_URL = (__ENV.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = __ENV.SUPABASE_ANON_KEY || "";

// Keep 1,000 concurrent sessions, but model human-paced reads rather than
// issuing two database requests every second from every virtual user.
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

  console.log("Preflight passed. Running read-only public-edge checks with a 10-second user think time.");
}

let hasVisitedHome = false;

export default function () {
  const headers = {
    apikey: SUPABASE_ANON_KEY,
    Accept: "application/json",
  };

  // A browser loads the static app at session start, not on every data refresh.
  if (!hasVisitedHome) {
    const home = http.get(BASE_URL + "/", {
      tags: { target: "app" },
      timeout: "20s",
    });
    const homeOk = home.status >= 200 && home.status < 400;
    failedChecks.add(!homeOk, { target: "app" });
    check(home, {
      "app: homepage returns success": () => homeOk,
    }, { target: "app" });
    hasVisitedHome = true;
  }

  const protectedReadParams = {
    headers,
    responseCallback: http.expectedStatuses(200, 401, 403),
    timeout: "20s",
  };

  const requests = [
    {
      url: `${SUPABASE_URL}/rest/v1/prospects?select=id&limit=1`,
      params: { ...protectedReadParams, tags: { target: "prospects" } },
    },
    {
      url: `${SUPABASE_URL}/rest/v1/subscriptions?select=price_id,status,ends_at&order=created_at.desc&limit=10`,
      params: { ...protectedReadParams, tags: { target: "subscriptions" } },
    },
  ];

  const responses = http.batch(requests);
  for (let i = 0; i < responses.length; i++) {
    const name = i === 0 ? "prospects" : "subscriptions";
    const response = responses[i];
    const ok = [200, 401, 403].includes(response.status);
    failedChecks.add(!ok, { target: name });
    check(response, {
      [`${name}: expected success or protected API denial`]: () => ok,
    }, { target: name });
  }

  // One pair of protected API reads per virtual user every 10 seconds.
  sleep(10);
}
