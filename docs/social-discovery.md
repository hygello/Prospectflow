# PlikoFlow public social discovery

## Providers and why this is a stack

There is no single free, anonymous scraper that reliably searches every major social network. PlikoFlow uses multiple open-source/public-data adapters and reports provider failures instead of pretending every platform is searchable.

- **[EdgeAIG/socialfetch](https://github.com/EdgeAIG/socialfetch)** — MIT-licensed, pinned to upstream commit `e438a6856d60a5e8c8da3e33cccde2a256360d35`. Provides public keyword search on Reddit, Bluesky, Mastodon, Lemmy and Hacker News, plus URL/profile lookups on some other networks.
- **[Instaloader](https://github.com/instaloader/instaloader)** — MIT-licensed, pinned to `4.16.1`. Uses public Instagram hashtag posts and the public profile metadata of post owners; it does not download images/videos in this integration.
- **Maigret** — retained as a supporting username-to-profile checker. It is not the keyword search engine and does not replace social content discovery.

## What PlikoFlow collects

For each business search, the runner searches the niche + location phrase on Reddit, Bluesky, Mastodon, Lemmy and Hacker News. It also checks public Instagram hashtag posts for niche and location mentions.

Only social posts with a public external website are converted into candidate leads. The adapter records the source post/profile URL, platform, public snippet, website and any email explicitly visible in the public text or Instagram bio. It never invents email addresses.

## Platform limitations

- Reddit and Bluesky may block GitHub-hosted/datacenter IPs.
- Instagram can rate-limit anonymous requests; hashtag and profile endpoints can change without notice.
- TikTok supports public URL metadata through SocialFetch, not anonymous keyword search. The separate TikTokApi project needs browser automation and may require a session token/proxy; it is not enabled in this zero-cost runner.
- X supports individual public post/profile lookups, not general search.
- Facebook and LinkedIn are mostly limited to public URL metadata; feeds, search, groups and private data are not scraped.
- Threads, DMs, private accounts and login-walled content are not scraped.

## Lead quality and storage

- Social candidates are filtered for the requested niche and location and must contain an external website.
- Social candidates remain low-confidence and explicitly marked `unverified_social_mention`; they are not treated as verified companies or verified contact details.
- The callback uses its one-time token and saves only a small bounded set of late social candidates with `source = social_media`.
- Provider success/failure, counts and errors are recorded in search diagnostics.
- No database migration, paid API, new backend, or new billing path is required.
