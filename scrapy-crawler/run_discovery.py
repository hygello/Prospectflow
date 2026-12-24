from __future__ import annotations

import asyncio
import json
import os
import signal
import subprocess
import tempfile
from pathlib import Path

from overture_adapter import search_overture_places, get_last_scan_diagnostics\nfrom social_discovery import search_social_posts

ROOT = Path(__file__).resolve().parent
OUT = Path(os.environ.get("PLIKO_OUTPUT", "discovery-results.json"))


def env_json(name: str, default):
    try:
        return json.loads(os.environ.get(name, ""))
    except (TypeError, json.JSONDecodeError):
        return default


def run_scrapy(urls: list[str]) -> list[dict]:
    urls = [u for u in urls if isinstance(u, str) and u.startswith(("https://", "http://"))][:12]
    if not urls:
        return []
    with tempfile.TemporaryDirectory(prefix="pliko-scrapy-") as tmp:
        output = Path(tmp) / "scrapy-results.json"
        feed = Path(tmp) / "feed.json"
        command = [
            "scrapy", "runspider", str(ROOT / "spider.py"),
            "-a", "urls_json=" + json.dumps(urls),
            "-s", "PLIKO_OUTPUT_FILE=" + str(output),
            "-s", "LOG_LEVEL=WARNING",
            "-O", str(feed),
        ]
        completed = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=150)
        if completed.returncode:
            raise RuntimeError("Scrapy failed: " + (completed.stderr or completed.stdout)[-2500:])
        if not output.exists():
            return []
        data = json.loads(output.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []


async def main():
    urls = env_json("PLIKO_URLS_JSON", [])
    bounds = env_json("PLIKO_BOUNDS_JSON", [])
    niche = os.environ.get("PLIKO_NICHE", "").strip()[:120]
    location = os.environ.get("PLIKO_LOCATION", "").strip()[:180]
    usernames = [x.strip().lstrip("@") for x in os.environ.get("PLIKO_USERNAMES", "").split(",") if x.strip()][:3]

    result = {"ok": True, "provider": "github-actions-python-runner", "scrapy": [], "overture": [], "overture_diagnostics": {}, "social_profiles": [], "social_discovery": {"status": "skipped", "providers": {}, "results": [], "errors": []}, "errors": []}

    try:
        result["scrapy"] = run_scrapy(urls)
    except Exception as exc:
        result["errors"].append({"stage": "scrapy", "message": str(exc)[:1000]})

    if niche and location and isinstance(bounds, list) and len(bounds) == 4:
        try:
            result["overture"] = await search_overture_places(bounds, niche, location, 500)
            result["overture_diagnostics"] = get_last_scan_diagnostics()
        except Exception as exc:
            result["errors"].append({"stage": "overture", "message": str(exc)[:1000]})

    try:\n        result["social_discovery"] = search_social_posts(niche, location, 8)\n    except Exception as exc:\n        result["errors"].append({"stage": "social_discovery", "message": str(exc)[:1000]})\n\n    # Maigret is used only for explicit public usernames/handles, never guessed names.
    for username in usernames:
        try:
            with tempfile.TemporaryDirectory(prefix="pliko-maigret-") as tmp:
                proc = await asyncio.create_subprocess_exec(
                    "maigret", username, "--json", "ndjson", "-fo", tmp,
                    "--no-color", "--no-progressbar", "--no-recursion",
                    "--timeout", "8", "--top-sites", "50",
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                    start_new_session=True,
                )
                try:
                    stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=120)
                except TimeoutError:
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    raise
                report_path = Path(tmp) / f"report_{username}_ndjson.json"
                report_data = None
                if report_path.exists():
                    report_text = report_path.read_text(encoding="utf-8", errors="replace")
                    try:
                        report_data = json.loads(report_text)
                    except json.JSONDecodeError:
                        # Maigret NDJSON is one JSON object per line.
                        report_data = []
                        for line in report_text.splitlines():
                            try:
                                report_data.append(json.loads(line))
                            except json.JSONDecodeError:
                                continue
                records = report_data if isinstance(report_data, list) else []
                claimed = []
                social = []
                for record in records:
                    status = record.get("status") if isinstance(record, dict) else None
                    if not isinstance(status, dict) or status.get("status") != "Claimed":
                        continue
                    item = {
                        "site": status.get("site_name") or record.get("sitename"),
                        "url": status.get("url") or record.get("url_user"),
                        "tags": status.get("tags") or record.get("site", {}).get("tags", []),
                        "confidence": status.get("confidence"),
                    }
                    claimed.append(item)
                    tags = {str(tag).casefold() for tag in item["tags"]}
                    if tags.intersection({"social", "photo", "video", "professional", "sharing", "messaging"}):
                        social.append(item)
                profile_run = {
                    "username": username,
                    "exit_code": proc.returncode,
                    "checked_sites": len(records),
                    "claimed_profiles": claimed,
                    "social_profiles": social,
                    "report": report_data,
                    "output": stdout.decode("utf-8", "replace")[-12000:],
                    "diagnostics": stderr.decode("utf-8", "replace")[-3000:],
                }
                result["social_profiles"].append(profile_run)
                if proc.returncode != 0 or report_data is None:
                    result["errors"].append({"stage": "maigret", "username": username, "message": profile_run["diagnostics"][-1000:] or "Maigret failed or did not create its NDJSON report"})
        except Exception as exc:
            result["errors"].append({"stage": "maigret", "username": username, "message": str(exc)[:1000]})

    result["ok"] = not result["errors"]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "ok": not result["errors"],
        "scrapy_count": len(result["scrapy"]),
        "overture_count": len(result["overture"]),
        "overture_diagnostics": result["overture_diagnostics"],
        "social_discovery_status": result["social_discovery"].get("status"),\n        "social_discovery_count": len(result["social_discovery"].get("results", [])),\n        "social_provider_status": result["social_discovery"].get("providers", {}),\n        "maigret_runs": len(result["social_profiles"]),
        "maigret_exit_codes": [item.get("exit_code") for item in result["social_profiles"]],
        "errors": result["errors"],
    }, ensure_ascii=False))


if __name__ == "__main__":
    asyncio.run(main())
