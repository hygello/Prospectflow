import unittest
from time import monotonic
from unittest.mock import patch

import httpx

from keelead_adapter import search_github_organizations


class FakeResponse:
    def __init__(self, payload, status_code=200, headers=None):
        self.payload = payload
        self.status_code = status_code
        self.headers = headers or {}

    def json(self):
        return self.payload

    def raise_for_status(self):
        if self.status_code >= 400:
            request = httpx.Request("GET", "https://api.github.com/test")
            response = httpx.Response(self.status_code, request=request)
            raise httpx.HTTPStatusError("request failed", request=request, response=response)


class FakeAsyncClient:
    def __init__(self, *args, **kwargs):
        self.calls = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    async def get(self, url, params=None):
        self.calls.append((url, params))
        if url.endswith("/search/users"):
            return FakeResponse({
                "items": [
                    {"login": "real-org"},
                    {"login": "missing-org"},
                ]
            })
        if url.endswith("/orgs/real-org"):
            return FakeResponse({
                "login": "real-org",
                "name": "Real Organization",
                "description": "Public software project",
                "blog": "https://real.example",
                "location": "Warri, Nigeria",
                "email": None,
                "html_url": "https://github.com/real-org",
                "public_repos": 12,
                "followers": 34,
            })
        if url.endswith("/orgs/missing-org"):
            return FakeResponse({}, status_code=404)
        raise AssertionError("Unexpected URL: " + url)


class RateLimitedClient(FakeAsyncClient):
    async def get(self, url, params=None):
        return FakeResponse({}, status_code=403, headers={"X-RateLimit-Remaining": "0"})


class KeeLeadAdapterTests(unittest.IsolatedAsyncioTestCase):
    async def test_returns_only_real_public_fields_and_skips_missing_profiles(self):
        with patch("keelead_adapter.httpx.AsyncClient", FakeAsyncClient):
            results = await search_github_organizations("  software   Nigeria  ", 99)

        self.assertEqual(len(results), 1)
        result = results[0]
        self.assertEqual(result["name"], "Real Organization")
        self.assertEqual(result["company"], "Real Organization")
        self.assertEqual(result["website"], "https://real.example")
        self.assertEqual(result["location"], "Warri, Nigeria")
        self.assertIsNone(result["email"])
        self.assertEqual(result["source_url"], "https://github.com/real-org")
        self.assertTrue(result["verified_at_source"])
        self.assertNotIn("phone", result)

    async def test_blank_query_returns_no_results_without_network(self):
        with patch("keelead_adapter.httpx.AsyncClient") as client:
            results = await search_github_organizations("   ")
        self.assertEqual(results, [])
        client.assert_not_called()

    async def test_github_rate_limit_is_reported(self):
        with patch("keelead_adapter.httpx.AsyncClient", RateLimitedClient):
            with self.assertRaisesRegex(RuntimeError, "rate limit"):
                await search_github_organizations("software", 3)


    async def test_local_hourly_safety_budget_stops_before_network(self):
        with patch("keelead_adapter._github_api_call_times", [monotonic()] * 48):
            with patch("keelead_adapter.httpx.AsyncClient") as client:
                with self.assertRaisesRegex(RuntimeError, "safety limit"):
                    await search_github_organizations("software", 3)
        client.return_value.get.assert_not_called()

if __name__ == "__main__":
    unittest.main()
