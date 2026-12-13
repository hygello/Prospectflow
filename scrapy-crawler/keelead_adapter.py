"""Narrow, authenticated KeeLead-compatible GitHub discovery adapter.

Only returns data present in GitHub's public API. It never fabricates emails,
phone numbers, names, domains, or company affiliations.
"""
from __future__ import annotations

import asyncio
from time import monotonic
from typing import Any

import httpx

GITHUB_API = "https://api.github.com"
_github_api_call_times: list[float] = []
_github_api_call_lock = asyncio.Lock()
_GITHUB_LOCAL_LIMIT_PER_HOUR = 48  # Stay below GitHub's unauthenticated 60/hour limit.


async def _github_get(client: httpx.AsyncClient, url: str, **kwargs: Any) -> httpx.Response:
    async with _github_api_call_lock:
        now = monotonic()
        _github_api_call_times[:] = [stamp for stamp in _github_api_call_times if now - stamp < 3600]
        if len(_github_api_call_times) >= _GITHUB_LOCAL_LIMIT_PER_HOUR:
            raise RuntimeError("PlikoFlow GitHub discovery safety limit reached")
        _github_api_call_times.append(now)
    return await client.get(url, **kwargs)


HEADERS = {
    "Accept": "application/vnd.github+json",
    "User-Agent": "PlikoFlow-KeeLead-Discovery/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
}


async def search_github_organizations(
    query: str, count: int = 5
) -> list[dict[str, Any]]:
    """Search real public GitHub organizations and return verified API fields."""
    clean_query = " ".join(query.split())[:120]
    if not clean_query:
        return []
    count = max(1, min(int(count), 10))

    timeout = httpx.Timeout(10.0, connect=4.0)
    limits = httpx.Limits(max_connections=4, max_keepalive_connections=2)
    async with httpx.AsyncClient(timeout=timeout, limits=limits, headers=HEADERS) as client:
        response = await _github_get(
            client, f"{GITHUB_API}/search/users",
            params={"q": f"{clean_query} type:org", "per_page": count},
        )
        if response.status_code == 403 and response.headers.get("X-RateLimit-Remaining") == "0":
            raise RuntimeError("GitHub public API rate limit reached")
        response.raise_for_status()
        items = response.json().get("items", [])

        semaphore = asyncio.Semaphore(3)

        async def fetch_org(item: dict[str, Any]) -> dict[str, Any] | None:
            login = item.get("login")
            if not isinstance(login, str) or not login or len(login) > 100:
                return None
            async with semaphore:
                detail = await _github_get(client, f"{GITHUB_API}/orgs/{login}")
                if detail.status_code == 404:
                    return None
                if detail.status_code == 403 and detail.headers.get("X-RateLimit-Remaining") == "0":
                    raise RuntimeError("GitHub public API rate limit reached")
                detail.raise_for_status()
                org = detail.json()
                name = org.get("name") or org.get("login")
                if not isinstance(name, str) or not name.strip():
                    return None
                website = org.get("blog")
                return {
                    "name": name.strip()[:180],
                    "company": name.strip()[:180],
                    "description": (org.get("description") or "")[:700] or None,
                    "website": website if isinstance(website, str) and website.startswith(("https://", "http://")) else None,
                    "location": (org.get("location") or "")[:180] or None,
                    "email": (org.get("email") or "").strip().lower() or None,
                    "source": "KeeLead / GitHub Organizations",
                    "source_url": org.get("html_url"),
                    "public_repos": org.get("public_repos"),
                    "followers": org.get("followers"),
                    "verified_at_source": True,
                }

        results = await asyncio.gather(*(fetch_org(item) for item in items))
        return [item for item in results if item is not None]
