from __future__ import annotations

import html
import ipaddress
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
SOCIALFETCH = Path(os.environ.get("SOCIALFETCH_BIN", ROOT.parent / "socialfetch" / "socialfetch"))
SOCIAL_HOSTS = {
    "instagram.com", "facebook.com", "tiktok.com", "linkedin.com", "pinterest.com",
    "reddit.com", "youtube.com", "youtu.be", "x.com", "twitter.com", "bsky.app",
    "mastodon.social", "lemmy.world", "threads.net", "telegram.me", "t.me",
}
URL_RE = re.compile(r"https?://[^\s<>\"']+", re.I)
EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
TAG_RE = re.compile(r"<[^>]+>")
PROVIDERS = ("reddit", "bsky", "masto", "lemmy", "hn")


def _clean(value: object, limit: int = 1200) -> str:
    text = html.unescape(TAG_RE.sub(" ", str(value or "")))
    return re.sub(r"\s+", " ", text).strip()[:limit]


def _external_url(value: object) -> str | None:
    raw = str(value or "").strip().rstrip(".,;:!?)\"]}")
    try:
        parsed = urlparse(raw)
        host = (parsed.hostname or "").lower().removeprefix("www.")
        if parsed.scheme not in ("http", "https") or not host or any(host == s or host.endswith("." + s) for s in SOCIAL_HOSTS):
            return None
        if host == "localhost" or host.endswith((".local", ".internal", ".test")):
            return None
        try:
            address = ipaddress.ip_address(host)
            if not address.is_global:
                return None
        except ValueError:
            pass
        if host in ("google.com", "bing.com", "duckduckgo.com"):
            return None
        return raw[:1000]
    except Exception:
        return None


def _items(provider: str, data: object) -> list[dict]:
    if not isinstance(data, dict):
        return []
    if provider == "reddit":
        return data.get("posts") if isinstance(data.get("posts"), list) else []
    if provider == "bsky":
        return data.get("posts") if isinstance(data.get("posts"), list) else []
    if provider == "masto":
        return data.get("statuses") if isinstance(data.get("statuses"), list) else []
    if provider == "lemmy":
        return data.get("posts") if isinstance(data.get("posts"), list) else []
    if provider == "hn":
        return data.get("hits") if isinstance(data.get("hits"), list) else []
    return []


def _post_fields(provider: str, post: dict) -> tuple[str, str, str]:
    if provider == "reddit":
        author = str(post.get("author") or "")
        title = _clean(post.get("title") or author, 180)
        body = _clean(post.get("selftext") or post.get("url") or "", 1200)
        source_url = "https://www.reddit.com" + str(post.get("permalink") or "") if post.get("permalink") else str(post.get("url") or "")
        return title, body, source_url
    if provider == "bsky":
        record = post.get("record") or {}
        author = (post.get("author") or {}).get("displayName") or (post.get("author") or {}).get("handle") or ""
        title = _clean(author or record.get("text"), 180)
        body = _clean(record.get("text") or "", 1200)
        source_url = ""
        uri = str(post.get("uri") or "")
        if uri.startswith("at://"):
            bits = uri.split("/")
            if len(bits) >= 5:
                source_url = f"https://bsky.app/profile/{bits[2]}/post/{bits[-1]}"
        return title, body, source_url
    if provider == "masto":
        account = post.get("account") or {}
        author = account.get("display_name") or account.get("acct") or ""
        title = _clean(author or "Mastodon post", 180)
        body = _clean(post.get("content") or "", 1200)
        return title, body, str(post.get("url") or "")
    if provider == "lemmy":
        inner = post.get("post") or post
        community = post.get("community") or {}
        title = _clean(inner.get("name") or community.get("name") or "Lemmy post", 180)
        body = _clean(inner.get("body") or inner.get("url") or "", 1200)
        return title, body, str(inner.get("url") or inner.get("ap_id") or "")
    title = _clean(post.get("title") or post.get("story_title") or post.get("author") or "Hacker News post", 180)
    body = _clean(post.get("story_text") or post.get("comment_text") or "", 1200)
    return title, body, str(post.get("url") or post.get("story_url") or "")



def _instagram_hashtag_search(niche: str, location: str, limit: int = 12) -> tuple[dict, list[dict]]:
    try:
        import instaloader
    except Exception as exc:
        return {"ok": False, "count": 0, "error": "Instaloader unavailable: " + str(exc)[:200]}, []

    loader = instaloader.Instaloader(
        download_pictures=False, download_videos=False,
        download_video_thumbnails=False, save_metadata=False,
        compress_json=False, quiet=True,
    )
    city = location.split(",")[0].strip().lower() if location else ""
    niche_terms = [x.lower() for x in re.findall(r"[a-z0-9]{3,}", niche.lower()) if x not in {"the", "and", "for", "with"}]
    tags = []
    for value in (niche, niche + " " + city if city else ""):
        tag = re.sub(r"[^a-z0-9]", "", value.lower())
        if len(tag) >= 3 and tag not in tags:
            tags.append(tag)

    found: list[dict] = []
    errors: list[str] = []
    scanned = 0
    for tag in tags[:2]:
        try:
            hashtag = instaloader.Hashtag.from_name(loader.context, tag)
            for post in hashtag.get_posts():
                scanned += 1
                caption = _clean(getattr(post, "caption", "") or "", 1600)
                owner = post.owner_profile
                bio = _clean(getattr(owner, "biography", "") or "", 700)
                combined = (caption + " " + bio).lower()
                if niche_terms and not any(term in combined for term in niche_terms):
                    if scanned >= 60:
                        break
                    continue
                if city and city not in combined:
                    if scanned >= 60:
                        break
                    continue
                external = _external_url(getattr(owner, "external_url", None))
                if not external:
                    if scanned >= 60:
                        break
                    continue
                profile_url = "https://www.instagram.com/" + str(getattr(owner, "username", "")).strip("/") + "/"
                emails = list(dict.fromkeys(EMAIL_RE.findall(caption + " " + bio)))[:3]
                found.append({
                    "title": _clean(getattr(owner, "full_name", "") or getattr(owner, "username", "") or "Instagram business profile", 180),
                    "link": external,
                    "website": external,
                    "source_url": str(getattr(post, "url", "") or profile_url)[:1000],
                    "snippet": (caption + (" | Bio: " + bio if bio else ""))[:900],
                    "email": emails[0] if emails else None,
                    "location": location,
                    "source": "social_media",
                    "platform": "instagram",
                    "profile_url": profile_url,
                    "confidence": 0.5 if getattr(owner, "is_business_account", False) else 0.4,
                })
                if len(found) >= limit:
                    break
                if scanned >= 60:
                    break
            if len(found) >= limit or scanned >= 60:
                break
        except Exception as exc:
            errors.append(str(exc)[:250])
    if found:
        return {"ok": True, "count": len(found), "scanned": scanned, "error": ""}, found[:limit]
    return {"ok": False if errors else True, "count": 0, "scanned": scanned, "error": "; ".join(errors[:2])[:350]}, []


def search_social_posts(niche: str, location: str, limit: int = 8) -> dict:
    query = " ".join(x.strip() for x in (niche, location) if x and x.strip())[:180]
    if not query or not SOCIALFETCH.exists():
        return {"status": "unavailable" if not SOCIALFETCH.exists() else "skipped", "providers": {}, "results": [], "errors": ["socialfetch binary missing"] if not SOCIALFETCH.exists() else []}

    provider_status: dict[str, dict] = {}
    results: list[dict] = []
    errors: list[str] = []
    niche_terms = [x.lower() for x in re.findall(r"[a-z0-9]{3,}", niche.lower()) if x not in {"the", "and", "for", "with"}]
    location_term = (location.split(",")[0].strip().lower() if location else "")

    for provider in PROVIDERS:
        command = [sys.executable, str(SOCIALFETCH), provider, "search", query, "--limit", str(max(1, min(limit, 8))), "--timeout", "12", "--json"]
        try:
            proc = subprocess.run(command, capture_output=True, text=True, timeout=28, check=False)
            try:
                envelope = json.loads(proc.stdout)
            except json.JSONDecodeError:
                envelope = {}
            ok = envelope.get("ok") is True
            data = envelope.get("data") if ok else {}
            posts = _items(provider, data)
            provider_status[provider] = {"ok": ok, "count": len(posts), "error": str(envelope.get("error") or proc.stderr or "")[:350] if not ok else ""}
            if not ok:
                errors.append(provider + ": " + provider_status[provider]["error"])
                continue
            for post in posts:
                if not isinstance(post, dict):
                    continue
                title, body, source_url = _post_fields(provider, post)
                combined = (title + " " + body).lower()
                if niche_terms and not any(term in combined for term in niche_terms):
                    continue
                if location_term and location_term not in combined:
                    continue
                links = [_external_url(x) for x in URL_RE.findall(body)]
                links += [_external_url(post.get("url")), _external_url(post.get("link"))]
                website = next((x for x in links if x), None)
                if not website:
                    continue
                emails = list(dict.fromkeys(EMAIL_RE.findall(body)))[:3]
                results.append({
                    "title": title or "Public social post",
                    "link": website,
                    "website": website,
                    "source_url": source_url[:1000],
                    "snippet": body[:900],
                    "email": emails[0] if emails else None,
                    "location": location,
                    "source": "social_media",
                    "platform": provider,
                    "confidence": 0.45,
                })
        except subprocess.TimeoutExpired:
            provider_status[provider] = {"ok": False, "count": 0, "error": "provider timed out"}
            errors.append(provider + ": timed out")
        except Exception as exc:
            provider_status[provider] = {"ok": False, "count": 0, "error": str(exc)[:350]}
            errors.append(provider + ": " + str(exc)[:350])

    ig_status, ig_results = _instagram_hashtag_search(niche, location, min(12, limit + 4))
    provider_status["instagram"] = ig_status
    results.extend(ig_results)
    if ig_status.get("error"):
        errors.append("instagram: " + str(ig_status["error"])[:350])

    unique: dict[str, dict] = {}
    for item in results:
        key = item["website"].lower().split("?")[0].rstrip("/")
        unique.setdefault(key, item)
    final = list(unique.values())[:40]
    return {
        "status": "working" if final else ("empty" if any(x.get("ok") for x in provider_status.values()) else "unavailable"),
        "query": query,
        "providers": provider_status,
        "results": final,
        "errors": errors[:5],
    }
