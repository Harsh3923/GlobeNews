"""
News fan-out fetcher using ThreadPoolExecutor.
Queries NewsAPI, GDELT (always), GNews and Guardian (if keys set).
Returns a unified, deduplicated list of canonical article dicts sorted by recency.
"""

import os
import re
from datetime import datetime, timezone
from urllib.parse import urlencode, urlparse
from concurrent.futures import ThreadPoolExecutor, as_completed

import httpx


# ── Canonical article schema ──────────────────────────────────────────────────
# { title, description, url, imageUrl, publishedAt (ISO 8601), source, sourceName }

def _normalize_url(url: str) -> str:
    try:
        parsed = urlparse(url)
        host = parsed.netloc.lower().removeprefix("www.")
        path = parsed.path.rstrip("/")
        return f"{host}{path}"
    except Exception:
        return url


def _parse_dt(s: str | None) -> datetime:
    if not s:
        return datetime.fromtimestamp(0, tz=timezone.utc)
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except Exception:
        return datetime.fromtimestamp(0, tz=timezone.utc)


# ── Individual source fetchers (synchronous) ──────────────────────────────────

def fetch_newsapi(location: str, country_code: str) -> list[dict]:
    key = os.getenv("NEWS_API_KEY", "")
    if not key:
        return []

    params = {
        "q": location,
        "sortBy": "publishedAt",
        "pageSize": 20,
        "language": "en",
        "apiKey": key,
    }
    try:
        resp = httpx.get(
            f"https://newsapi.org/v2/everything?{urlencode(params)}", timeout=10
        )
        data = resp.json()
        if data.get("status") != "ok":
            print(f"[NewsAPI] error: {data.get('message', data.get('status'))}")
            return []
        articles = []
        for a in data.get("articles", []):
            url = a.get("url", "")
            if not url or url == "https://removed.com":
                continue
            articles.append({
                "title": a.get("title") or "",
                "description": a.get("description") or "",
                "url": url,
                "imageUrl": a.get("urlToImage"),
                "publishedAt": a.get("publishedAt") or "",
                "source": "NewsAPI",
                "sourceName": (a.get("source") or {}).get("name") or "NewsAPI",
            })
        print(f"[NewsAPI] returned {len(articles)} articles")
        return articles
    except Exception as e:
        print(f"[NewsAPI] exception: {e}")
        return []


def fetch_gnews(location: str, country_code: str) -> list[dict]:
    key = os.getenv("GNEWS_API_KEY", "")
    if not key:
        print("[GNews] no key set, skipping")
        return []

    params = {
        "q": location,
        "lang": "en",
        "max": 10,
        "apikey": key,
        "sortby": "publishedAt",
    }
    if country_code:
        params["country"] = country_code.lower()

    try:
        resp = httpx.get(
            f"https://gnews.io/api/v4/search?{urlencode(params)}", timeout=10
        )
        if resp.status_code != 200:
            print(f"[GNews] HTTP {resp.status_code}: {resp.text[:200]}")
            return []
        data = resp.json()
        articles = []
        for a in data.get("articles", []):
            articles.append({
                "title": a.get("title") or "",
                "description": a.get("description") or "",
                "url": a.get("url") or "",
                "imageUrl": a.get("image"),
                "publishedAt": a.get("publishedAt") or "",
                "source": "GNews",
                "sourceName": (a.get("source") or {}).get("name") or "GNews",
            })
        print(f"[GNews] returned {len(articles)} articles")
        return articles
    except Exception as e:
        print(f"[GNews] exception: {e}")
        return []


def fetch_guardian(location: str) -> list[dict]:
    key = os.getenv("THE_GUARDIAN_NEWS_API_KEY", "") or os.getenv("GUARDIAN_API_KEY", "")
    if not key:
        print("[Guardian] no key set, skipping")
        return []

    params = {
        "q": location,
        "show-fields": "trailText,thumbnail",
        "order-by": "newest",
        "page-size": 10,
        "api-key": key,
    }
    try:
        resp = httpx.get(
            f"https://content.guardianapis.com/search?{urlencode(params)}", timeout=10
        )
        if resp.status_code != 200:
            print(f"[Guardian] HTTP {resp.status_code}: {resp.text[:200]}")
            return []
        data = resp.json()
        articles = []
        for a in data.get("response", {}).get("results", []):
            fields = a.get("fields") or {}
            articles.append({
                "title": a.get("webTitle") or "",
                "description": fields.get("trailText") or "",
                "url": a.get("webUrl") or "",
                "imageUrl": fields.get("thumbnail"),
                "publishedAt": a.get("webPublicationDate") or "",
                "source": "Guardian",
                "sourceName": "The Guardian",
            })
        print(f"[Guardian] returned {len(articles)} articles")
        return articles
    except Exception as e:
        print(f"[Guardian] exception: {e}")
        return []


def fetch_gdelt(location: str) -> list[dict]:
    gdelt_url = os.getenv("GDELT_API_URL", "https://api.gdeltproject.org/api/v2/doc/doc")

    params = {
        "query": f'"{location}" sourcelang:english',
        "mode": "artlist",
        "format": "json",
        "maxrecords": 10,
        "sort": "DateDesc",
    }
    try:
        resp = httpx.get(f"{gdelt_url}?{urlencode(params)}", timeout=15)
        if resp.status_code != 200:
            print(f"[GDELT] HTTP {resp.status_code}: {resp.text[:200]}")
            return []
        data = resp.json()
        raw = data.get("articles") or []
        articles = []
        for a in raw:
            raw_dt = a.get("seendate") or a.get("pubdate") or ""
            # Normalize GDELT compact timestamp "20240315T120000Z" → ISO
            if raw_dt and re.match(r'^\d{8}T\d{6}Z$', raw_dt):
                raw_dt = (
                    raw_dt[:4] + "-" + raw_dt[4:6] + "-" + raw_dt[6:8]
                    + "T" + raw_dt[9:11] + ":" + raw_dt[11:13] + ":00Z"
                )
            url = a.get("url") or ""
            title = a.get("title") or ""
            if not url or not title:
                continue
            articles.append({
                "title": title,
                "description": "",
                "url": url,
                "imageUrl": a.get("socialimage") or None,
                "publishedAt": raw_dt,
                "source": "GDELT",
                "sourceName": a.get("domain") or "GDELT",
            })
        print(f"[GDELT] returned {len(articles)} articles")
        return articles
    except Exception as e:
        print(f"[GDELT] exception: {e}")
        return []


# ── Main fan-out entry point ──────────────────────────────────────────────────

def fan_out(location: str, country_code: str, zoom_level: str) -> list[dict]:
    """
    Query all available sources concurrently using threads.
    Returns merged, deduplicated articles sorted by publishedAt descending.
    """
    if not location:
        return []

    print(f"\n[fan_out] location='{location}' country='{country_code}' zoom='{zoom_level}'")

    tasks = [
        lambda: fetch_newsapi(location, country_code),
        lambda: fetch_gdelt(location),
        lambda: fetch_gnews(location, country_code),
        lambda: fetch_guardian(location),
    ]

    all_articles: list[dict] = []
    with ThreadPoolExecutor(max_workers=4) as executor:
        futures = [executor.submit(t) for t in tasks]
        for future in as_completed(futures):
            try:
                all_articles.extend(future.result())
            except Exception as e:
                print(f"[fan_out] future error: {e}")

    # Deduplicate by normalized URL
    seen: set[str] = set()
    unique: list[dict] = []
    for a in all_articles:
        if not a.get("url") or not a.get("title"):
            continue
        key = _normalize_url(a["url"])
        if key not in seen:
            seen.add(key)
            unique.append(a)

    # Sort by recency
    unique.sort(key=lambda a: _parse_dt(a.get("publishedAt")), reverse=True)

    print(f"[fan_out] total unique articles: {len(unique)}")
    return unique
