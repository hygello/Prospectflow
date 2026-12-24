# Overture Maps in PlikoFlow

## Existing integration

The repository already contains:

- `scrapy-crawler/overture_adapter.py`
- `scrapy-crawler/test_overture_adapter.py`
- `overturemaps==2.1.1` in `scrapy-crawler/requirements.txt`
- An authenticated `POST /places/overture` route in the Python crawler service
- A Lead Finder adapter that consumes the returned business records

The adapter uses the official Overture Python CLI to download only a bounded place extract for a search bounding box, then filters the GeoJSON sequence by business category. It does not download the entire global dataset on every search.

## Why it is not running on Pages yet

The official CLI path uses a temporary filesystem, launches a subprocess, and processes the downloaded extract. Cloudflare Pages Functions run in the Workers runtime and cannot host that normal Linux process. Cloudflare Python Workers run on Pyodide; Scrapy itself depends on Twisted, lxml/parsel and other native/runtime-specific components, and the current adapter also explicitly launches a subprocess. The existing Python adapter must therefore run in a Linux runner/container, not inside the Pages Function.

Cloudflare Containers are a paid Workers feature. Do not enable them for this zero-budget deployment.

## Data download

For a local, bounded extract, the existing Python package can run:

```bash
cd scrapy-crawler
python -m pip install -r requirements.txt
overturemaps download --bbox=-7.2,4.6,-6.8,5.0 -f geojsonseq --type=place -o port-harcourt-places.geojsonseq
```

Replace the example bounding box with the intended area. Keep extracts bounded; Overture warns that downloading the full dataset can produce very large files. Official guide: https://docs.overturemaps.org/guides/places/

## Zero-budget app integration recommendation

Use a GitHub Actions Linux runner to execute the existing Overture CLI and Scrapy service code as an asynchronous worker. The repository is public, so standard GitHub-hosted runner usage is available for public repositories. A scheduled poller can run no more frequently than every five minutes, or a workflow can be dispatched on demand.

To connect this safely to Lead Finder, the app needs a small asynchronous job hand-off and a callback protected by a dedicated random token. Do not put the Supabase service-role key in the repository or browser. This requires a GitHub Actions write token stored only in Supabase Function Secrets, plus a callback token stored as GitHub Actions and Supabase secrets. The UI must show the queued state and refresh when the job callback completes.

The third-party Overture Maps API is not the default route: its published Free plan is restricted to non-commercial projects, so it is not appropriate for PlikoFlow's commercial SaaS use. Do not use its demo key for production.
