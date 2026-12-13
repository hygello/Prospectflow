"""Authenticated, location-aware public GitHub organization discovery.

Only returns organization fields published by GitHub's public API. It never
fabricates names, contacts, locations, or websites.
"""
from __future__ import annotations

import asyncio
from time import monotonic
from typing import Any

import httpx

GITHUB_API = "https://api.github.com"
_github_api_call_times: list[float] = []
_github_search_call_times: list[float] = []
_github_api_call_lock = asyncio.Lock()
_GITHUB_LOCAL_LIMIT_PER_HOUR = 48

HEADERS = {
    "Accept": "application/vnd.github+json",
    "User-Agent": "PlikoFlow-KeeLead-Discovery/1.1",
    "X-GitHub-Api-Version": "2022-11-28",
}


def _location_parts(location: str) -> tuple[str, str, tuple[str, ...]]:
    parts = tuple(" ".join(part.split()).strip() for part in str(location or "").split(",") if part.strip())
    if not parts:
        return "", "", ()
    local_parts = parts[:-1] if len(parts) > 1 else parts
    return parts[0], parts[-1], local_parts


async def _github_get(client: httpx.AsyncClient, url: str, **kwargs: Any) -> httpx.Response:
    async with _github_api_call_lock:
        now = monotonic()
        _github_api_call_times[:] = [stamp for stamp in _github_api_call_times if now - stamp < 3600]
        if len(_github_api_call_times) >= _GITHUB_LOCAL_LIMIT_PER_HOUR:
            raise RuntimeError("PlikoFlow GitHub discovery safety limit reached")
        _github_api_call_times.append(now)
    return await client.get(url, **kwargs)



async def _reserve_github_search_slot() -> None:
    async with _github_api_call_lock:
        now = monotonic()
        _github_search_call_times[:] = [stamp for stamp in _github_search_call_times if now - stamp < 60]
        if len(_github_search_call_times) >= 8:
            raise RuntimeError("PlikoFlow GitHub search safety limit reached")
        _github_search_call_times.append(now)

async def search_github_organizations(
    query: str, location: str = "", count: int = 5
) -> list[dict[str, Any]]:
    """Search organizations with GitHub's location qualifier and verify profile location."""
    clean_query = " ".join(str(query or "").split())[:100]
    city, country, local_parts = _location_parts(location)
    if not clean_query or not country:
        return []
    count = max(1, min(int(count), 10))
    await _reserve_github_search_slot()
    search_query = f'{clean_query} type:org location:"{country}"'
    timeout = httpx.Timeout(10.0, connect=4.0)
    limits = httpx.Limits(max_connections=4, max_keepalive_connections=2)
    async with httpx.AsyncClient(timeout=timeout, limits=limits, headers=HEADERS) as client:
        response = await _github_get(
            client, f"{GITHUB_API}/search/users",
            params={"q": search_query, "per_page": count},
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
                org_location = (org.get("location") or "").strip()
                location_text = org_location.casefold()
                if org_location and not any(part.casefold() in location_text for part in local_parts if part):
                    return None
                if not org_location:
                    return None
                website = org.get("blog")
                return {
                    "name": name.strip()[:180],
                    "company": name.strip()[:180],
                    "description": (org.get("description") or "")[:700] or None,
                    "website": website if isinstance(website, str) and website.startswith(("https://", "http://")) else None,
                    "location": org_location[:180],
                    "email": (org.get("email") or "").strip().lower() or None,
                    "source": "KeeLead / GitHub Organizations",
                    "source_url": org.get("html_url"),
                    "public_repos": org.get("public_repos"),
                    "followers": org.get("followers"),
                    "verified_at_source": True,
                }

        results = await asyncio.gather(*(fetch_org(item) for item in items))
        return [item for item in results if item is not None]
