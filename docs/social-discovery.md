# Social profile discovery for PlikoFlow

## Selected open-source project: Maigret

Repository: https://github.com/soxoj/maigret

- Licence: MIT
- Runtime: Python 3.10+
- Purpose: find public profiles from a known username across thousands of sites, and extract public profile metadata.
- API keys: not required for its basic username checks.

## How it fits Lead Finder

Maigret is a username-to-profile discovery tool, not a keyword-to-business search engine. The safe pipeline is:

1. Discover a business from PlikoFlow's existing public search sources.
2. Crawl its official website and collect social profile links and public brand handles.
3. Use Maigret to check likely handles on supported public sites.
4. Keep only high-confidence profile matches whose displayed name or linked website supports the business identity.
5. Save profile URLs as contact channels; never infer a person's identity from a weak username match.

Do not bypass login walls, private profiles, CAPTCHAs, or platform access controls. Respect each platform's terms and rate limits.

## Runtime constraint

Maigret is a Python application and cannot be launched as a normal subprocess from a Cloudflare Pages Function. The first Cloudflare crawler route therefore collects social links already published on business websites. Maigret should be added to the same isolated Linux background runner proposed for the existing Scrapy and Overture adapters, rather than forcing a large Python OSINT stack into the Pages runtime.
