# PlikoFlow global Overture Places discovery

## Architecture

PlikoFlow does **not** import the worldwide Overture dataset into Supabase. The current Places release contains roughly 99 million records and is published as cloud-hosted GeoParquet. The official Overture Python client reads the cloud data and downloads only bounded extracts for the requested geographic area.

- Source: Overture Maps Foundation, Places theme.
- Release selection: the Overture CLI discovers the current release through the official catalog/STAC instead of pinning a release date.
- Processing: geographic bounds are split into tiles no larger than 0.75 degrees per side.
- Parallelism: at most four tile downloads at a time.
- Job ceiling: 256 tiles per job. A whole-planet scan must be broken into country/region jobs; it is not a single interactive request.
- Output ceiling: 500 matching records per job. Supabase stores search results and compact diagnostics, not the raw global dataset.
- Deduplication: Overture GERS/place ID, with name fallback.
- Data fields: only public attributes present in Overture are returned; email/phone/website are never invented.

## Why not download all 99 million places into Supabase?

The dataset is already compressed and columnar in GeoParquet on AWS S3 and Azure Blob Storage. Cloud-native queries and geographic extracts avoid duplicating the global dataset in the application's transactional database. Supabase remains responsible for users, subscriptions, searches, saved prospects, inbox, and compact result metadata.

## Running a global-coverage search

The authenticated Lead Finder geocodes the selected location and passes its bounding box to the GitHub Actions Linux runner. The runner uses the official `overturemaps` CLI to read each geographic tile, filters by business taxonomy, deduplicates matches, and sends a bounded result payload to the authenticated Supabase callback.

A location can cover a city, state, province, or country, subject to the 256-tile ceiling. For larger areas, run multiple regional searches. Do not use an entire-world bounding box in one job.

## Local smoke test

```bash
cd scrapy-crawler
python -m pip install -r requirements.txt
python -m unittest test_overture_adapter.py
python - <<'PY'
from overture_adapter import _tile_bounds
print(len(_tile_bounds([-8.0, 4.0, 12.0, 14.0])))
PY
```

## Sources

- Overture cloud catalog: https://docs.overturemaps.org/getting-data/cloud-sources/
- Places guide: https://docs.overturemaps.org/guides/places/
- Latest release and coverage: https://docs.overturemaps.org/blog/tags/releases/

## Storage and licensing

Overture's published data is under CDLA-Permissive-2.0, with some upstream-derived data subject to upstream license terms. Preserve Overture attribution and follow the applicable source license. No global Overture rows are copied into Supabase by this integration.
