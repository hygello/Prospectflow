import asyncio
import ipaddress
import json
import os
import socket
import sys
import tempfile

import scrapy
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlparse

import httpx
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field, HttpUrl

from keelead_adapter import search_github_organizations
from overture_adapter import search_overture_places

app = FastAPI(title="Pliko Flow Scrapy Crawler", version="0.1.0")
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_PUBLISHABLE_KEY = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")
SPIDER = Path(__file__).with_name("spider.py")
crawl_slots = asyncio.Semaphore(2)
overture_slots = asyncio.Semaphore(1)
request_windows: dict[str, list[float]] = defaultdict(list)

class CrawlRequest(BaseModel):
    urls: list[HttpUrl] = Field(min_length=1, max_length=18)

class KeeLeadGitHubRequest(BaseModel):
    query: str = Field(min_length=2, max_length=120)
    location: str = Field(default="", max_length=180)
    count: int = Field(default=5, ge=1, le=10)

class OverturePlacesRequest(BaseModel):
    niche: str = Field(min_length=2, max_length=120)
    location: str = Field(min_length=2, max_length=180)
    bounds: list[float] = Field(min_length=4, max_length=4)
    count: int = Field(default=40, ge=1, le=100)

def validate_public_url(value: str) -> str:
    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("Only public HTTP(S) URLs are accepted")
    host = parsed.hostname.lower().rstrip(".")
    if host in {"localhost", "metadata.google.internal"} or host.endswith((".localhost", ".local", ".internal")):
        raise ValueError("Private destinations are not allowed")
    try:
        addresses = {item[4][0] for item in socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)}
    except socket.gaierror:
        raise ValueError("The website hostname could not be resolved")
    if not addresses:
        raise ValueError("The website hostname could not be resolved")
    for address in addresses:
        if not ipaddress.ip_address(address).is_global:
            raise ValueError("Private or reserved network destinations are not allowed")
    return value

async def authenticated_user(authorization: str | None) -> dict:
    if not SUPABASE_URL or not SUPABASE_PUBLISHABLE_KEY:
        raise HTTPException(status_code=503, detail="Crawler authentication is not configured")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Sign in required")
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            response = await client.get(
                SUPABASE_URL + "/auth/v1/user",
                headers={"apikey": SUPABASE_PUBLISHABLE_KEY, "Authorization": authorization},
            )
        if response.status_code != 200:
            raise HTTPException(status_code=401, detail="Your session is invalid or expired")
        return response.json()
    except httpx.HTTPError:
        raise HTTPException(status_code=503, detail="Authentication service is temporarily unavailable")

@app.get("/")
async def root():
    return {"ok": True, "service": "pliko-scrapy-crawler", "health": "/health"}

@app.get("/health")
async def health():
    return {"ok": True, "service": "pliko-scrapy-crawler", "crawler": "Scrapy " + scrapy.__version__, "python": sys.version.split()[0], "robots_txt": "obeyed"}

@app.post("/keelead/github-organizations")
async def keelead_github_organizations(
    payload: KeeLeadGitHubRequest,
    authorization: str | None = Header(default=None),
):
    # Keep the same Supabase-session gate and per-user limiter as /crawl.
    user = await authenticated_user(authorization)
    now = asyncio.get_running_loop().time()
    window = [stamp for stamp in request_windows[user["id"]] if now - stamp < 60]
    if len(window) >= 8:
        raise HTTPException(status_code=429, detail="Discovery request limit reached. Please retry shortly.")
    window.append(now)
    request_windows[user["id"]] = window
    try:
        async with asyncio.timeout(22):
            results = await search_github_organizations(payload.query, payload.location, payload.count)
        return {
            "ok": True,
            "provider": "keelead-github-organizations",
            "count": len(results),
            "results": results,
        }
    except RuntimeError as exc:
        raise HTTPException(status_code=429, detail=str(exc))
    except httpx.HTTPStatusError:
        raise HTTPException(status_code=502, detail="The GitHub discovery source is temporarily unavailable")
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="The GitHub discovery source is temporarily unavailable")
    except TimeoutError:
        raise HTTPException(status_code=504, detail="GitHub discovery timed out. Please retry.")


@app.post("/places/overture")
async def overture_places(
    payload: OverturePlacesRequest,
    authorization: str | None = Header(default=None),
):
    user = await authenticated_user(authorization)
    now = asyncio.get_running_loop().time()
    window = [stamp for stamp in request_windows[user["id"]] if now - stamp < 60]
    if len(window) >= 8:
        raise HTTPException(status_code=429, detail="Discovery request limit reached. Please retry shortly.")
    window.append(now)
    request_windows[user["id"]] = window
    west, south, east, north = payload.bounds
    if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
        raise HTTPException(status_code=400, detail="Invalid geographic bounds")
    if east - west > 0.8 or north - south > 0.8:
        raise HTTPException(status_code=400, detail="Search area is too large")
    try:
        async with overture_slots:
            async with asyncio.timeout(52):
                results = await search_overture_places(
                    payload.bounds, payload.niche, payload.location, payload.count
                )
        return {"ok": True, "provider": "overture-maps-places", "count": len(results), "results": results}
    except TimeoutError:
        raise HTTPException(status_code=504, detail="Overture place search timed out. Please retry.")
    except RuntimeError as exc:
        print("Overture place search unavailable:", str(exc)[:1200])
        raise HTTPException(status_code=502, detail="The open place-data source is temporarily unavailable")

@app.post("/crawl")
async def crawl(payload: CrawlRequest, authorization: str | None = Header(default=None)):
    user = await authenticated_user(authorization)
    now = asyncio.get_running_loop().time()
    window = [stamp for stamp in request_windows[user["id"]] if now - stamp < 60]
    if len(window) >= 8:
        raise HTTPException(status_code=429, detail="Crawl request limit reached. Please retry shortly.")
    window.append(now)
    request_windows[user["id"]] = window
    try:
        urls = list(dict.fromkeys(validate_public_url(str(url)) for url in payload.urls))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    async with crawl_slots:
        try:
            async with asyncio.timeout(55):
                with tempfile.TemporaryDirectory(prefix="pliko-crawl-") as tmp:
                    output = Path(tmp) / "results.json"
                    env = os.environ.copy()
                    command = [
                        "scrapy", "runspider", str(SPIDER),
                        "-a", "urls_json=" + json.dumps(urls),
                        "-s", "PLIKO_OUTPUT_FILE=" + str(output),
                        "-s", "LOG_LEVEL=INFO",
                        "-O", str(Path(tmp) / "scrapy-feed.json"),
                    ]
                    process = await asyncio.create_subprocess_exec(
                        *command, cwd=str(SPIDER.parent), env=env,
                        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                    )
                    stdout, stderr = await process.communicate()
                    if process.returncode != 0:
                        details = ((stdout or b"") + b"\n" + (stderr or b"")).decode("utf-8", "replace")
                        print(f"Scrapy process failed (exit={process.returncode}):", details[-6000:])
                        raise HTTPException(status_code=502, detail="The crawl could not be completed")
                    if not output.exists():
                        return {"ok": True, "count": 0, "results": []}
                    results = json.loads(output.read_text(encoding="utf-8"))
                    return {"ok": True, "count": len(results), "results": results}
        except TimeoutError:
            raise HTTPException(status_code=504, detail="The crawl took too long. Please retry.")
