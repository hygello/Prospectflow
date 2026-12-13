import json
import re
from urllib.parse import urlparse, urljoin

import scrapy

EMAIL_RE = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.I)
PHONE_RE = re.compile(r"(?:\+?\d[\d\s().-]{7,}\d)")
SOCIAL_HOSTS = ("instagram.com", "facebook.com", "linkedin.com", "tiktok.com", "youtube.com", "x.com", "twitter.com")

class BusinessSiteSpider(scrapy.Spider):
    name = "business_site"
    custom_settings = {
        "ROBOTSTXT_OBEY": True,
        "DOWNLOAD_DELAY": 1.0,
        "CONCURRENT_REQUESTS": 8,
        "CONCURRENT_REQUESTS_PER_DOMAIN": 2,
        "AUTOTHROTTLE_ENABLED": True,
        "AUTOTHROTTLE_START_DELAY": 1.0,
        "AUTOTHROTTLE_MAX_DELAY": 8.0,
        "DOWNLOAD_TIMEOUT": 12,
        "RETRY_TIMES": 1,
        "REDIRECT_MAX_TIMES": 3,
        "DEPTH_LIMIT": 1,
        "CLOSESPIDER_PAGECOUNT": 36,
        "LOG_LEVEL": "WARNING",
        "TELNETCONSOLE_ENABLED": False,
        "USER_AGENT": "PlikoFlowResearchBot/1.0 (+https://prospectflow-solutions.onrender.com; public business contact discovery)",
        "FEEDS": {},
    }

    def __init__(self, urls_json="[]", *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.start_urls = json.loads(urls_json)
        self.allowed_domains = sorted({urlparse(u).hostname for u in self.start_urls if urlparse(u).hostname})
        self.visited = set()
        self.items = []

    def start_requests(self):
        for url in self.start_urls:
            yield scrapy.Request(url, callback=self.parse, errback=self.failed, meta={"seed_url": url})

    def failed(self, failure):
        self.logger.warning("Crawl request failed: %s", failure.request.url)

    def parse(self, response):
        canonical = response.url
        if canonical in self.visited:
            return
        self.visited.add(canonical)
        host = (urlparse(canonical).hostname or "").lower()
        title = response.css("title::text").get()
        h1 = response.css("h1::text").get()
        description = response.css('meta[name="description"]::attr(content)').get()
        emails = set(EMAIL_RE.findall(response.text))
        phones = set(PHONE_RE.findall(" ".join(response.css("body ::text").getall())))
        social = set()
        for href in response.css("a::attr(href)").getall():
            if href.lower().startswith("mailto:"):
                address = href[7:].split("?", 1)[0].strip()
                if EMAIL_RE.fullmatch(address):
                    emails.add(address.lower())
                continue
            if href.lower().startswith("tel:"):
                number = href[4:].split("?", 1)[0].strip()
                if number:
                    phones.add(number)
                continue
            absolute = urljoin(canonical, href)
            parsed = urlparse(absolute)
            domain = (parsed.hostname or "").lower()
            if any(domain == d or domain.endswith("." + d) for d in SOCIAL_HOSTS):
                social.add(absolute.split("?")[0].split("#")[0])

        structured = []
        for raw in response.css('script[type="application/ld+json"]::text').getall():
            try:
                data = json.loads(raw)
                structured.extend(data if isinstance(data, list) else [data])
            except Exception:
                continue

        def jsonld_nodes(value):
            if isinstance(value, dict):
                yield value
                for child in value.values():
                    if isinstance(child, (dict, list)):
                        yield from jsonld_nodes(child)
            elif isinstance(value, list):
                for child in value:
                    yield from jsonld_nodes(child)

        business_name = h1 or title
        for root in structured:
            for node in jsonld_nodes(root):
                kind = node.get("@type", [])
                kinds = kind if isinstance(kind, list) else [kind]
                if any(str(k).lower() in ("organization", "localbusiness", "corporation", "professionalservice", "store", "medicalbusiness") for k in kinds):
                    business_name = node.get("name") or business_name
                    if node.get("email"):
                        emails.add(str(node["email"]).replace("mailto:", "").strip())
                    if node.get("telephone"):
                        phones.add(str(node["telephone"]))
                    contact = node.get("contactPoint")
                    for point in contact if isinstance(contact, list) else [contact]:
                        if isinstance(point, dict):
                            if point.get("email"):
                                emails.add(str(point["email"]).replace("mailto:", "").strip())
                            if point.get("telephone"):
                                phones.add(str(point["telephone"]))
        self.items.append({
            "page_url": canonical,
            "seed_url": response.meta.get("seed_url"),
            "domain": host,
            "business_name": (business_name or "").strip()[:180] or None,
            "title": (title or "").strip()[:240],
            "description": (description or "").strip()[:700],
            "emails": sorted(e.lower() for e in emails if len(e) <= 254)[:20],
            "phones": sorted(phones)[:12],
            "social_profiles": sorted(social)[:20],
        })

        if response.meta.get("depth", 0) < 1:
            for href in response.css("a::attr(href)").getall():
                target = urljoin(canonical, href)
                parsed = urlparse(target)
                path = parsed.path.lower()
                if parsed.scheme not in ("http", "https") or parsed.hostname != host:
                    continue
                if any(word in path for word in ("contact", "contact-us", "get-in-touch", "reach-us", "support", "customer-service", "about", "team", "location", "imprint")):
                    clean = target.split("#")[0]
                    if clean not in self.visited:
                        yield scrapy.Request(clean, callback=self.parse, errback=self.failed, meta={"seed_url": response.meta.get("seed_url"), "depth": 1})

    def closed(self, reason):
        self.crawler.stats.set_value("pliko/items", len(self.items))
        with open(self.settings.get("PLIKO_OUTPUT_FILE"), "w", encoding="utf-8") as output:
            json.dump(self.items, output, ensure_ascii=False)
