import asyncio
import ipaddress
import json
import os
import socket
import tempfile
from pathlib import Path
from urllib.parse import urlparse

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field, HttpUrl

app = FastAPI(title="Pliko Flow Scrapy Crawler", version="0.1.0")
API_KEY = os.getenv("CRAWLER_API_KEY", "")
SPIDER = Path(__file__).with_name("spider.py")

class CrawlRequest(BaseModel):
    urls: list[HttpUrl] = Field(min_length=1, max_length=8)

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
        ip = ipaddress.ip_address(address)
        if not ip.is_global:
            raise ValueError("Private or reserved network destinations are not allowed")
    return value

@app.get("/health")
async def health():
    return {"ok": True, "service": "pliko-scrapy-crawler", "crawler": "Scrapy 2.20", "robots_txt": "obeyed"}

@app.post("/crawl")
async def crawl(payload: CrawlRequest, x_crawler_key: str | None = Header(default=None)):
    if not API_KEY:
        raise HTTPException(status_code=503, detail="Crawler service is not configured")
    if not x_crawler_key or x_crawler_key != API_KEY:
        raise HTTPException(status_code=401, detail="Unauthorized")
    try:
        urls = list(dict.fromkeys(validate_public_url(str(url)) for url in payload.urls))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    async with asyncio.timeout(55):
        with tempfile.TemporaryDirectory(prefix="pliko-crawl-") as tmp:
            output = Path(tmp) / "results.json"
            env = os.environ.copy()
            env["PLIKO_OUTPUT_FILE"] = str(output)
            command = [
                "scrapy", "runspider", str(SPIDER),
                "-a", "urls_json=" + json.dumps(urls),
                "-s", "PLIKO_OUTPUT_FILE=" + str(output),
                "-O", str(Path(tmp) / "scrapy-feed.json"),
                "-t", "json",
            ]
            process = await asyncio.create_subprocess_exec(
                *command, cwd=str(SPIDER.parent), env=env,
                stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
            )
            _, stderr = await process.communicate()
            if process.returncode != 0:
                # Technical details remain server-side; callers receive a safe error.
                print("Scrapy process failed:", (stderr or b"").decode("utf-8", "replace")[-3000:])
                raise HTTPException(status_code=502, detail="The crawl could not be completed")
            if not output.exists():
                return {"ok": True, "count": 0, "results": []}
            results = json.loads(output.read_text(encoding="utf-8"))
            return {"ok": True, "count": len(results), "results": results}
