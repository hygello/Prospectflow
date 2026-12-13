import unittest
from time import monotonic
from unittest.mock import patch

import httpx

from keelead_adapter import search_github_organizations


class FakeResponse:
    def __init__(self, payload, status_code=200, headers=None):
        self.payload, self.status_code, self.headers = payload, status_code, headers or {}
    def json(self): return self.payload
    def raise_for_status(self):
        if self.status_code >= 400:
            request = httpx.Request("GET", "https://api.github.com/test")
            response = httpx.Response(self.status_code, request=request)
            raise httpx.HTTPStatusError("request failed", request=request, response=response)


class FakeAsyncClient:
    calls = []
    def __init__(self, *args, **kwargs): self.calls = []
    async def __aenter__(self): return self
    async def __aexit__(self, exc_type, exc, tb): return False
    async def get(self, url, params=None):
        self.calls.append((url, params))
        FakeAsyncClient.calls.append((url, params))
        if url.endswith("/search/users"):
            return FakeResponse({"items":[{"login":"warri-org"},{"login":"lagos-org"},{"login":"missing-org"}]})
        if url.endswith("/orgs/warri-org"):
            return FakeResponse({"login":"warri-org","name":"Warri Software Org","description":"Web development company","blog":"https://warri.example","location":"Warri, Nigeria","email":None,"html_url":"https://github.com/warri-org","public_repos":12,"followers":34})
        if url.endswith("/orgs/lagos-org"):
            return FakeResponse({"login":"lagos-org","name":"Lagos Software Org","description":"Web development company","location":"Lagos, Nigeria","html_url":"https://github.com/lagos-org"})
        if url.endswith("/orgs/missing-org"): return FakeResponse({},status_code=404)
        raise AssertionError("Unexpected URL: "+url)


class RateLimitedClient(FakeAsyncClient):
    async def get(self, url, params=None):
        return FakeResponse({},status_code=403,headers={"X-RateLimit-Remaining":"0"})


class KeeLeadAdapterTests(unittest.IsolatedAsyncioTestCase):
    async def test_location_qualifier_and_profile_location_are_enforced(self):
        FakeAsyncClient.calls=[]
        with patch("keelead_adapter.httpx.AsyncClient",FakeAsyncClient):
            results=await search_github_organizations("web developer","Warri, Delta, Nigeria",99)
        self.assertEqual(len(results),1)
        self.assertEqual(results[0]["name"],"Warri Software Org")
        self.assertEqual(results[0]["location"],"Warri, Nigeria")
        search_call=next(call for call in FakeAsyncClient.calls if call[0].endswith("/search/users"))
        self.assertIn('location:"Nigeria"',search_call[1]["q"])
        self.assertIn("type:org",search_call[1]["q"])
        self.assertIsNone(results[0]["email"])
        self.assertNotIn("phone",results[0])

    async def test_missing_location_skips_network(self):
        with patch("keelead_adapter.httpx.AsyncClient") as client:
            self.assertEqual(await search_github_organizations("software",""),[])
        client.assert_not_called()

    async def test_github_rate_limit_is_reported(self):
        with patch("keelead_adapter.httpx.AsyncClient",RateLimitedClient):
            with self.assertRaisesRegex(RuntimeError,"rate limit"):
                await search_github_organizations("software","Nigeria",3)

    async def test_search_minute_safety_budget_stops_before_network(self):
        with patch("keelead_adapter._github_search_call_times",[monotonic()]*8):
            with patch("keelead_adapter.httpx.AsyncClient") as client:
                with self.assertRaisesRegex(RuntimeError,"search safety limit"):
                    await search_github_organizations("software","Nigeria",3)
        client.assert_not_called()

    async def test_local_hourly_safety_budget_stops_before_network(self):
        with patch("keelead_adapter._github_api_call_times",[monotonic()]*48):
            with patch("keelead_adapter.httpx.AsyncClient") as client:
                with self.assertRaisesRegex(RuntimeError,"safety limit"):
                    await search_github_organizations("software","Nigeria",3)
        client.return_value.get.assert_not_called()

if __name__=="__main__": unittest.main()
