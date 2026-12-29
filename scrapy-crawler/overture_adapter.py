"""Small, bounded adapter for Overture Maps' public Places GeoParquet dataset.

Uses the official Overture CLI to fetch only a small city bounding box. No API
key is required; returned contacts are only values published in the dataset.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import signal
import tempfile
from pathlib import Path
from typing import Any
from urllib.parse import quote_plus

CATEGORY_HINTS = {
    "school": ("school", "college", "university", "kindergarten", "education", "training"),
    "dent": ("dentist", "dental", "orthodont", "oral_health"),
    "clinic": ("clinic", "hospital", "medical", "doctor", "healthcare", "health_care"),
    "pharmac": ("pharmacy", "chemist", "drugstore"),
    "restaurant": ("restaurant", "eatery", "cafe", "fast_food", "food_court", "food_service"),
    "hotel": ("hotel", "lodging", "hostel", "motel", "resort", "guest_house"),
    "gym": ("gym", "fitness", "sports_centre", "sports_center", "fitness_centre"),
    "law": ("lawyer", "law_firm", "legal_service", "attorney", "solicitor"),
    "web developer": ("software", "web_development", "web_design", "computer_service", "it_service", "technology_company"),
    "software": ("software", "web_development", "web_design", "computer_service", "it_service", "technology_company"),
    "computer hardware": ("computer_hardware", "computer_manufacturer", "electronics_manufacturer", "electronics", "computer_service", "technology_company", "industrial_manufacturer"),
    "laptop": ("computer_hardware", "computer_manufacturer", "electronics_manufacturer", "electronics", "computer_service"),
    "semiconductor": ("semiconductor", "electronics_manufacturer", "electronics", "computer_hardware", "technology_company"),
    "electronics manufacturing": ("electronics_manufacturer", "electronics", "industrial_manufacturer", "computer_hardware"),
    "motherboard": ("computer_hardware", "electronics_manufacturer", "electronics", "industrial_manufacturer"),
    "technology": ("software", "web_development", "web_design", "computer_service", "it_service", "technology_company"),
    "salon": ("salon", "hairdresser", "hair_salon", "beauty", "barber", "nail_salon"),
    "barber": ("barber", "hairdresser", "hair_salon", "salon"),
    "account": ("accountant", "accounting", "tax_advisor", "bookkeeping"),
    "real estate": ("real_estate", "estate_agent", "property_management"),
    "property": ("real_estate", "estate_agent", "property_management"),
    "auto repair": ("car_repair", "auto_repair", "mechanic", "automotive_repair"),
    "mechanic": ("car_repair", "auto_repair", "mechanic", "automotive_repair"),
    "veterinar": ("veterinary", "veterinarian", "animal_hospital"),
    "optician": ("optician", "optometrist", "optical", "eye_care"),
    "optomet": ("optician", "optometrist", "optical", "eye_care"),
    "pharmacy": ("pharmacy", "chemist", "drugstore"),
    "spa": ("spa", "massage", "wellness"),
    "yoga": ("yoga", "fitness", "sports_centre"),
}


def _category_terms(niche: str) -> tuple[str, ...]:
    value = str(niche or "").casefold()
    if re.search(r"\bai\b", value) or "artificial intelligence" in value:
        return ("artificial_intelligence", "software", "technology_company", "computer_service", "it_service")
    for key, terms in CATEGORY_HINTS.items():
        if key in value:
            return terms
    tokens = [re.sub(r"[^a-z0-9_]", "", token) for token in value.replace("-", " ").split()]
    return tuple(token for token in tokens if len(token) >= 4)


def _first(values: Any) -> str | None:
    if isinstance(values, str):
        return values.strip() or None
    if isinstance(values, list):
        for value in values:
            if isinstance(value, str) and value.strip():
                return value.strip()
    return None


def _feature_to_result(feature: dict[str, Any], niche: str, location: str) -> dict[str, Any] | None:
    properties = feature.get("properties") or {}
    if not isinstance(properties, dict):
        return None
    if str(properties.get("operating_status") or "").casefold() == "permanently_closed":
        return None
    confidence = properties.get("confidence")
    try:
        confidence_value = float(confidence) if confidence is not None else None
    except (TypeError, ValueError):
        confidence_value = None
    if confidence_value is not None and confidence_value < 0.35:
        return None
    names = properties.get("names") or {}
    name = names.get("primary") if isinstance(names, dict) else None
    name = str(name or properties.get("name") or "").strip()
    if not name:
        return None
    taxonomy = properties.get("taxonomy") or {}
    if not isinstance(taxonomy, dict):
        taxonomy = {}
    legacy = properties.get("categories") or {}
    if not isinstance(legacy, dict):
        legacy = {}
    category_parts = [taxonomy.get("primary"), properties.get("basic_category"), legacy.get("primary")]
    category_parts.extend(taxonomy.get("hierarchy") or [])
    category_parts.extend(taxonomy.get("alternates") or [])
    category_parts.extend(taxonomy.get("alternate") or [])
    category_parts.extend(legacy.get("alternate") or [])
    category_text = " ".join(str(part) for part in category_parts if part).casefold()
    terms = _category_terms(niche)
    if not terms or not any(term.casefold() in category_text for term in terms):
        return None
    address_list = properties.get("addresses") or []
    address = address_list[0] if isinstance(address_list, list) and address_list and isinstance(address_list[0], dict) else {}
    address_text = ", ".join(str(address.get(key)).strip() for key in ("freeform", "locality", "region", "country") if address.get(key))
    website = _first(properties.get("websites"))
    email = _first(properties.get("emails"))
    phone = _first(properties.get("phones"))
    coords = (feature.get("geometry") or {}).get("coordinates") or []
    query = quote_plus(f"{name} {address_text or location}")
    map_link = f"https://www.google.com/maps/search/?api=1&query={query}"
    snippet = " · ".join(part for part in (" / ".join(str(p) for p in category_parts if p), address_text, f"confidence {confidence_value:.2f}" if confidence_value is not None else "") if part)
    return {
        "title": name[:180],
        "link": website or map_link,
        "source_url": "https://explore.overturemaps.org/",
        "website": website,
        "email": email.lower() if email and re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) else None,
        "phone": phone,
        "location": address_text or location,
        "snippet": snippet[:900],
        "source": "overture_maps",
        "search_source": "overture_places",
        "search_provider": "Overture Maps",
        "overture_id": properties.get("id") or feature.get("id"),
        "confidence": confidence_value,
        "coordinates": coords[:2] if isinstance(coords, list) else [],
    }


def _tile_bounds(bounds: list[float], max_span: float = 0.75) -> list[list[float]]:
    west, south, east, north = [float(value) for value in bounds]
    if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
        raise ValueError("Invalid geographic bounds")
    columns = max(1, int((east - west + max_span - 1e-9) // max_span) + 1)
    rows = max(1, int((north - south + max_span - 1e-9) // max_span) + 1)
    # Correct exact multiples without producing a zero-width final tile.
    columns = max(1, int(__import__("math").ceil((east - west) / max_span)))
    rows = max(1, int(__import__("math").ceil((north - south) / max_span)))
    if columns * rows > 256:
        raise ValueError(
            f"Search covers {columns * rows} geographic tiles; maximum is 256 per job. "
            "Search a country, state, or smaller region instead of the entire planet."
        )
    tiles: list[list[float]] = []
    for row in range(rows):
        tile_south = south + row * max_span
        tile_north = min(north, tile_south + max_span)
        for column in range(columns):
            tile_west = west + column * max_span
            tile_east = min(east, tile_west + max_span)
            if tile_west < tile_east and tile_south < tile_north:
                tiles.append([tile_west, tile_south, tile_east, tile_north])
    return tiles


LAST_SCAN_DIAGNOSTICS: dict[str, Any] = {}


async def _download_overture_tile(
    tile: list[float], niche: str, location: str, count: int, semaphore: asyncio.Semaphore
) -> list[dict[str, Any]]:
    west, south, east, north = tile
    async with semaphore:
        with tempfile.TemporaryDirectory(prefix="pliko-overture-") as directory:
            output = Path(directory) / "places.geojsonseq"
            command = [
                "overturemaps", "download",
                f"--bbox={west},{south},{east},{north}",
                "-f", "geojsonseq", "--type=place", "-o", str(output),
            ]
            last_error = None
            for attempt in range(3):
                if output.exists():
                    output.unlink()
                try:
                    process = await asyncio.create_subprocess_exec(
                        *command, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                        start_new_session=True,
                    )
                except FileNotFoundError as exc:
                    raise RuntimeError("Overture Maps client is not installed") from exc
                try:
                    async with asyncio.timeout(90):
                        stdout, stderr = await process.communicate()
                except TimeoutError:
                    try:
                        os.killpg(process.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    try:
                        await asyncio.wait_for(process.communicate(), timeout=5)
                    except TimeoutError:
                        pass
                    last_error = RuntimeError("Overture tile download timed out")
                else:
                    if process.returncode == 0:
                        last_error = None
                        break
                    details = (stderr or stdout or b"").decode("utf-8", "replace")[-1200:]
                    last_error = RuntimeError("Overture tile download failed: " + details)
                if attempt < 2:
                    await asyncio.sleep(2 ** (attempt + 1))
            if last_error is not None:
                raise last_error
            if not output.exists():
                return []
            results: list[dict[str, Any]] = []
            seen: set[str] = set()
            with output.open("r", encoding="utf-8") as stream:
                for index, line in enumerate(stream):
                    if index >= 50000:
                        break
                    line = line.lstrip("\x1e").strip()
                    if not line:
                        continue
                    try:
                        feature = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if not isinstance(feature, dict):
                        continue
                    result = _feature_to_result(feature, niche, location)
                    if not result:
                        continue
                    key = str(result.get("overture_id") or result["title"]).casefold()
                    if key in seen:
                        continue
                    seen.add(key)
                    results.append(result)
                    if len(results) >= count:
                        break
            return results


async def search_overture_places(bounds: list[float], niche: str, location: str, count: int = 40) -> list[dict[str, Any]]:
    global LAST_SCAN_DIAGNOSTICS
    if len(bounds) != 4:
        raise ValueError("Expected west, south, east, north bounds")
    count = max(1, min(int(count), 500))
    tiles = _tile_bounds(bounds)
    per_tile_limit = max(3, min(500, int(__import__("math").ceil((count * 2) / len(tiles)))))
    semaphore = asyncio.Semaphore(4)
    tasks = [_download_overture_tile(tile, niche, location, per_tile_limit, semaphore) for tile in tiles]
    tile_results = await asyncio.gather(*tasks, return_exceptions=True)
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    failed_tiles = 0
    for tile_result in tile_results:
        if isinstance(tile_result, BaseException):
            failed_tiles += 1
            continue
        for result in tile_result:
            key = str(result.get("overture_id") or result["title"]).casefold()
            if key in seen:
                continue
            seen.add(key)
            results.append(result)
    results.sort(
        key=lambda item: item.get("confidence") if item.get("confidence") is not None else 0.35,
        reverse=True,
    )
    LAST_SCAN_DIAGNOSTICS = {
        "coverage": "tiled_global_overture_places",
        "tiles_total": len(tiles),
        "tiles_succeeded": len(tiles) - failed_tiles,
        "tiles_failed": failed_tiles,
        "tile_span_degrees": 0.75,
        "per_tile_candidate_cap": per_tile_limit,
        "unique_matches_before_final_cap": len(results),
        "returned_matches": min(len(results), count),
        "max_tiles_per_job": 256,
        "max_results_per_job": count,
    }
    if failed_tiles == len(tiles):
        raise RuntimeError("All Overture geographic tiles failed")
    return results[:count]


def get_last_scan_diagnostics() -> dict[str, Any]:
    return dict(LAST_SCAN_DIAGNOSTICS)
