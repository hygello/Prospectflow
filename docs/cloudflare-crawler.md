# PlikoFlow Cloudflare crawler

PlikoFlow's public frontend remains on Cloudflare Pages at https://plikoflow.pages.dev. Supabase remains the only application backend and system of record.

## Website enrichment route

The Pages Function at `functions/api/crawl.js` provides an authenticated, lightweight public-website crawler at:

`POST https://plikoflow.pages.dev/api/crawl`

The Supabase `lead-finder` Edge Function sends the signed-in user's bearer token and up to eight candidate website URLs. The Pages Function validates the session against the existing Supabase Auth project, respects each site's robots.txt rules, and extracts only publicly displayed business names, page descriptions, emails, phone numbers and social profile links from the home page and one same-site contact/about page.

It does not bypass login walls, CAPTCHAs, robots.txt restrictions, or access controls. It rejects private/local URL hosts and does not treat a social profile as a verified company website.

## Cloudflare Pages build settings

For this repository, use:

- Production branch: `main`
- Root directory: repository root (leave blank)
- Build command: blank (or `exit 0` if the dashboard requires a command)
- Build output directory: `public`

The `functions/` directory must stay at the repository project root, not inside `public/`. Cloudflare Pages discovers Functions from that project-root directory. A Git-connected deployment is required; dashboard Direct Upload does not deploy Pages Functions.

If the project is currently configured with `public` as its root directory, change the root directory to blank and keep `public` as the build output directory before deploying this branch.

## Important distinction: Scrapy

The original Python Scrapy service remains in `scrapy-crawler/` with its spiders and Overture/KeeLead adapters. It is preserved, not deleted. The suspended Render process cannot run while that service remains billing-suspended. Cloudflare Pages Functions cannot run a normal Scrapy/Twisted process or launch subprocesses, so this route restores the crawler's useful public-contact enrichment behavior on Cloudflare without pretending the Scrapy engine itself is running.

Running the original Scrapy engine on Cloudflare requires Cloudflare Containers (Workers Paid) or another Linux container runner. This implementation avoids introducing that paid dependency.

## Smoke test

After the Pages deployment is live, an unauthenticated request to `/api/crawl` should return HTTP 401 with `Sign in required`, not a Pages 404. The authenticated Lead Finder search then exercises the full route. Check Supabase `lead_searches.diagnostics` for `scrapy_status` and `scrapy_pages_read` to verify the crawler actually ran.
