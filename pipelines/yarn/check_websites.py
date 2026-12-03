"""The website check of the Yarn Shop Atlas: does a shop's own homepage talk about yarn?

Called by pipelines/build_yarn_shops.py. Standard library only.

What it sends, and to whom: one GET of the homepage of each shop's own site. Thousands of small shops
are on the list, so it is deliberately gentle.
  - One request per site, no retries. A redirect is followed (at most 4 hops), each hop one request.
  - A timeout of 10 seconds per connection, 20 seconds for the whole answer, and at most 300 kB read.
  - Never two requests to one registrable domain at the same time, and a second's pause before the
    next request to the same domain (sub-sites of one host such as *.wixsite.com).
  - 12 worker threads; they wait on the network, not on the processor.
  - User-Agent `map-pipeline/1.0 (one-time check that a listed shop sells yarn)`: truthful, and with
    no name, address or project link in it.
  - Social profiles, market places and directories (words.NOT_OWN_SITE) are not a shop's own site
    and are never fetched.
Every answer is cached in pipelines/raw/yarn-shops/web/ (index.jsonl and one gzip page per site), the
failures too, so a second run fetches nothing twice. Delete that folder to check again.

Two readings of a cached page, neither of which sends anything: score_text counts yarn words (the
check every site gets), and shop_signs looks for yarn and tools offered as goods (the stricter test for
names that say only crochet or tricot).
"""

from __future__ import annotations

import gzip
import hashlib
import html
import http.client
import json
import queue
import re
import socket
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from datetime import date
from pathlib import Path
from typing import Any

import words

ROOT = Path(__file__).resolve().parent.parent.parent
CACHE = ROOT / "pipelines" / "raw" / "yarn-shops" / "web"
INDEX = CACHE / "index.jsonl"
PAGES = CACHE / "pages"
SCORES = CACHE / "scores.json"

WEB_UA = "map-pipeline/1.0 (one-time check that a listed shop sells yarn)"
TIMEOUT = 10  # seconds per connection and per read
DEADLINE = 20  # seconds for one site, redirects included
MAX_BYTES = 300_000
MAX_HOPS = 4
WORKERS = 12
SAME_DOMAIN_PAUSE = 1.0
MAX_TEXT = 400_000  # characters of a page that are scored
THIN_PAGE = 250  # characters of text below which a loaded page counts as empty (a shell for scripts)

# Second-level labels under which a country sells names (shop.co.uk), so the domain is three labels long.
SECOND_LEVEL = {"co", "com", "org", "net", "ac", "gov", "edu", "ne", "or", "gob", "nom"}

SSL_CONTEXT = ssl.create_default_context()


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:  # each hop is made by hand, under a lock
        return None


OPENER = urllib.request.build_opener(_NoRedirect, urllib.request.HTTPSHandler(context=SSL_CONTEXT))


def site_of(url: str) -> tuple[str, str] | None:
    """(host without "www.", URL with a scheme) for a shop's own site; None for anything else."""
    url = (url or "").strip().split()[0] if (url or "").strip() else ""
    if not url:
        return None
    if not re.match(r"^https?://", url, re.I):
        if "://" in url or "@" in url.split("/")[0]:
            return None
        url = "http://" + url
    try:
        parts = urllib.parse.urlsplit(url)
        host = (parts.hostname or "").lower().rstrip(".")
        host.encode("idna")
    except (ValueError, UnicodeError):
        return None
    if host.startswith("www."):
        host = host[4:]
    if "." not in host or not re.fullmatch(r"[^\s/]+", host) or words.NOT_OWN_SITE.search(host):
        return None
    return host, url


def domain_of(host: str) -> str:
    labels = host.split(".")
    if len(labels) >= 3 and len(labels[-1]) == 2 and labels[-2] in SECOND_LEVEL:
        return ".".join(labels[-3:])
    return ".".join(labels[-2:])


# Last path segments that name a page beside the homepage (imprint, contact, a language root).
SIDE_PAGE = re.compile(
    r"^(?:impressum|kontakt|contact|contacto|contatti|about|about-us|ueber-uns|om-oss|om-os|info|home|start|"
    r"startseite|index|default|welcome|shop|store|butikk|butik|tienda|winkel|[a-z]{2}|[a-z]{2}[-_][a-z]{2})"
    r"(?:\.\w{2,5})?$",
    re.I,
)


def homepage(host: str, urls: set[str]) -> str:
    """The one URL to ask a site for.

    The listed URL when the sources agree on it, since a page deeper in a site (a shop's page on its
    shopping centre's site, a sub-site of a hosting service) is the page about the shop. The site's
    root when the sources disagree, or when the listed page is an imprint, contact or language page.
    """
    distinct = {u.rstrip("/").lower() for u in urls}
    scheme = "https" if any(u.lower().startswith("https://") for u in urls) else "http"
    if len(distinct) == 1:
        url = sorted(urls)[0]
        segments = [p for p in urllib.parse.urlsplit(url).path.split("/") if p]
        if not (len(segments) == 1 and SIDE_PAGE.match(segments[0])):
            return url
    return f"{scheme}://{host}/"


def _page_file(host: str) -> Path:
    safe = re.sub(r"[^a-z0-9.-]", "_", host.encode("idna").decode("ascii"))[:150]
    return PAGES / f"{safe}.{hashlib.sha1(host.encode()).hexdigest()[:8]}.html.gz"


def load_index() -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    if INDEX.exists():
        with INDEX.open(encoding="utf-8") as fh:
            for line in fh:
                if line.strip():
                    rec = json.loads(line)
                    out[rec["host"]] = rec
    return out


_domain_locks: dict[str, threading.Lock] = {}
_domain_last: dict[str, float] = {}
_registry_lock = threading.Lock()


def _one_request(url: str) -> tuple[int, Any, bytes]:
    """One GET, made while holding the lock of the URL's domain. Returns (status, headers, body)."""
    parts = urllib.parse.urlsplit(url)
    host = (parts.hostname or "").lower()
    domain = domain_of(host[4:] if host.startswith("www.") else host)
    with _registry_lock:
        lock = _domain_locks.setdefault(domain, threading.Lock())
    with lock:
        wait = _domain_last.get(domain, 0) + SAME_DOMAIN_PAUSE - time.time()
        if wait > 0:
            time.sleep(wait)
        try:
            netloc = parts.hostname.encode("idna").decode("ascii") + (f":{parts.port}" if parts.port else "")
            ascii_url = urllib.parse.urlunsplit(
                (parts.scheme, netloc, urllib.parse.quote(parts.path, safe="/%:@!$&'()*+,;=~-._"),
                 urllib.parse.quote(parts.query, safe="=&%:@!$'()*+,;/?~-._"), "")
            )
            req = urllib.request.Request(
                ascii_url,
                headers={"User-Agent": WEB_UA, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
                         "Accept-Language": "en,*;q=0.5", "Accept-Encoding": "gzip"},
            )
            started = time.time()
            try:
                resp = OPENER.open(req, timeout=TIMEOUT)
            except urllib.error.HTTPError as err:
                return err.code, err.headers, b""
            with resp:
                chunks: list[bytes] = []
                size = 0
                while size < MAX_BYTES and time.time() - started < DEADLINE:
                    chunk = resp.read(min(16384, MAX_BYTES - size))
                    if not chunk:
                        break
                    chunks.append(chunk)
                    size += len(chunk)
                body = b"".join(chunks)
                if (resp.headers.get("Content-Encoding") or "").lower() == "gzip":
                    try:
                        body = gzip.GzipFile(fileobj=__import__("io").BytesIO(body)).read(MAX_BYTES * 8)
                    except (OSError, EOFError):  # cut off at MAX_BYTES: keep what inflates
                        import zlib

                        body = zlib.decompressobj(31).decompress(body, MAX_BYTES * 8)
                return resp.status, resp.headers, body
        finally:
            _domain_last[domain] = time.time()


def _check_one(host: str, url: str) -> dict[str, Any]:
    rec: dict[str, Any] = {"host": host, "url": url, "date": date.today().isoformat()}
    started = time.time()
    current = url
    try:
        for _hop in range(MAX_HOPS + 1):
            status, headers, body = _one_request(current)
            if status in (301, 302, 303, 307, 308) and headers.get("Location"):
                nxt = urllib.parse.urljoin(current, headers["Location"].strip())
                target = site_of(nxt)
                if target is None:  # the site forwards to a social profile or a market place
                    rec.update(outcome="redirect_elsewhere", status=status, final=nxt[:300])
                    return rec
                if time.time() - started > DEADLINE:
                    rec.update(outcome="timeout")
                    return rec
                current = nxt
                continue
            rec.update(status=status, final=current[:300])
            if status != 200:
                rec["outcome"] = f"http_{status}"
                return rec
            ctype = (headers.get("Content-Type") or "").lower()
            if ctype and not re.search(r"html|text/plain|xml", ctype):
                rec["outcome"] = "not_html"
                return rec
            match = re.search(r"charset=([\w-]+)", ctype)
            rec.update(outcome="ok", bytes=len(body), charset=match.group(1) if match else "")
            PAGES.mkdir(parents=True, exist_ok=True)
            with gzip.open(_page_file(host), "wb") as fh:
                fh.write(body)
            return rec
        rec["outcome"] = "redirect_loop"
    except socket.gaierror:
        rec["outcome"] = "dns"
    except (socket.timeout, TimeoutError):
        rec["outcome"] = "timeout"
    except ssl.SSLError:
        rec["outcome"] = "tls"
    except urllib.error.URLError as err:
        reason = err.reason
        if isinstance(reason, socket.gaierror):
            rec["outcome"] = "dns"
        elif isinstance(reason, (socket.timeout, TimeoutError)):
            rec["outcome"] = "timeout"
        elif isinstance(reason, ssl.SSLError):
            rec["outcome"] = "tls"
        else:
            rec["outcome"] = "connection"
    except (ConnectionError, http.client.HTTPException, OSError, ValueError, UnicodeError) as err:
        rec["outcome"] = "connection" if isinstance(err, (ConnectionError, OSError)) else "bad_answer"
    return rec


def check_sites(sites: dict[str, str], fetch_missing: bool = True) -> dict[str, dict[str, Any]]:
    """{host: index record} for every site asked about. Sites not in the cache are fetched once."""
    index = load_index()
    todo = {h: u for h, u in sites.items() if h not in index}
    if todo and fetch_missing:
        CACHE.mkdir(parents=True, exist_ok=True)
        by_domain: dict[str, list[str]] = {}
        for host in todo:
            by_domain.setdefault(domain_of(host), []).append(host)
        work: queue.Queue[list[str]] = queue.Queue()
        for hosts in sorted(by_domain.values(), key=lambda hs: hashlib.sha1(hs[0].encode()).hexdigest()):
            work.put(hosts)  # hash order: neighbours in the list are not neighbours on the net
        write_lock = threading.Lock()
        done = [0]
        print(f"  website check: {len(todo):,} sites to ask, {len(sites) - len(todo):,} already cached", flush=True)

        def worker() -> None:
            with INDEX.open("a", encoding="utf-8") as out:
                while True:
                    try:
                        hosts = work.get_nowait()
                    except queue.Empty:
                        return
                    for host in hosts:
                        rec = _check_one(host, todo[host])
                        with write_lock:
                            out.write(json.dumps(rec, ensure_ascii=False) + "\n")
                            out.flush()
                            index[host] = rec
                            done[0] += 1
                            if done[0] % 250 == 0:
                                print(f"    {done[0]:,} / {len(todo):,}", flush=True)

        threads = [threading.Thread(target=worker, daemon=True) for _ in range(WORKERS)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    return {h: index[h] for h in sites if h in index}


# --- reading a cached page ---------------------------------------------------------------------------


def page_text(host: str, charset: str = "") -> str:
    """The cached homepage as lower-case text: markup kept, scripts, styles and comments removed."""
    path = _page_file(host)
    if not path.exists():
        return ""
    with gzip.open(path, "rb") as fh:
        raw = fh.read()
    if not charset:
        match = re.search(rb"charset=[\"']?([\w-]+)", raw[:4096], re.I)
        charset = match.group(1).decode("ascii", "replace") if match else "utf-8"
    try:
        text = raw.decode(charset, "replace")
    except LookupError:
        text = raw.decode("utf-8", "replace")
    text = re.sub(r"(?is)<script\b.*?</script>|<style\b.*?</style>|<!--.*?-->", " ", text)
    text = re.sub(r"[\w+/=%-]{200,}", " ", text)  # inline images and tokens: long runs with no words in them
    return html.unescape(text[:MAX_TEXT]).lower().replace("\u0307", "")  # Turkish İ lower-cases to i + a combining dot


def _patterns_version() -> str:
    parts = (
        words.PAGE_SUPPLY_WORD.pattern,
        *words.PAGE_SUPPLY_PHRASES,
        *words.PAGE_NOT_SUPPLY_PHRASES,
        words.PAGE_CRAFT_WORD.pattern,
        *words.PAGE_CRAFT_PHRASES,
    )
    return hashlib.sha1("\n".join(parts).encode()).hexdigest()[:12] + f"-{MAX_TEXT}"


def score_text(text: str) -> dict[str, int]:
    """How often a page (as page_text returns it) uses supply words and craft words, and how much text it has."""
    counts = Counter(re.findall(r"\w+", text))
    supply = sum(n for word, n in counts.items() if words.PAGE_SUPPLY_WORD.fullmatch(word))
    craft = sum(n for word, n in counts.items() if words.PAGE_CRAFT_WORD.fullmatch(word))
    supply += sum(text.count(phrase) for phrase in words.PAGE_SUPPLY_PHRASES)
    supply = max(0, supply - sum(text.count(phrase) for phrase in words.PAGE_NOT_SUPPLY_PHRASES))
    craft += sum(text.count(phrase) for phrase in words.PAGE_CRAFT_PHRASES)
    visible = len(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", text)).strip())
    return {"supply": supply, "craft": craft, "text": visible}


def _plain(markup: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", markup)).strip()


def goods_words(text: str) -> int:
    """How often a text names yarn or tools as goods: the supply words, without patterns (words.NOT_GOODS)."""
    for phrase in words.PAGE_NOT_SUPPLY_PHRASES:
        text = text.replace(phrase, " ")
    count = sum(
        1
        for word in re.findall(r"\w+", text)
        if word not in words.NOT_GOODS and (words.PAGE_SUPPLY_WORD.fullmatch(word) or words.GOODS_WORD_EXTRA.fullmatch(word))
    )
    return count + sum(text.count(phrase) for phrase in words.PAGE_SUPPLY_PHRASES if phrase not in words.NOT_GOODS)


def shop_signs(host: str, charset: str = "") -> dict[str, Any]:
    """What the cached homepage shows of a shop: goods in its title and description, goods in its links,
    a basket, opening hours. `shop` is the verdict of the stricter test for names that say only crochet
    or tricot (see words.py): goods in the title or description, or in words.GOODS_LINKS links or more
    beside a basket or opening hours."""
    text = page_text(host, charset)
    title = re.search(r"(?s)<title[^>]*>(.*?)</title>", text)
    description = re.findall(
        r"<meta\b[^>]*\b(?:name|property)=[\"'](?:og:)?description[\"'][^>]*>|"
        r"<meta\b[^>]*\bcontent=[\"'][^\"']*[\"'][^>]*\b(?:name|property)=[\"'](?:og:)?description[\"'][^>]*>",
        text,
    )
    said = " ".join(re.findall(r"\bcontent=[\"']([^\"']*)", " ".join(description)))
    head = goods_words((_plain(title.group(1)) if title else "") + " . " + said)
    links = {_plain(inner) for inner in re.findall(r"(?s)<a\b[^>]*>(.*?)</a>", text)}
    shelves = sum(1 for link in links if link and len(link) <= words.LONG_LINK_TEXT and goods_words(link))
    visible = _plain(text)
    basket = bool(words.BASKET.search(visible))
    hours = bool(words.OPENING_HOURS.search(visible))
    return {
        "head": head,
        "links": shelves,
        "basket": basket,
        "hours": hours,
        "shop": head >= 1 or (shelves >= words.GOODS_LINKS and (basket or hours)),
    }


def score_sites(results: dict[str, dict[str, Any]]) -> dict[str, dict[str, int]]:
    """{host: {supply, craft, text}} for every site whose homepage loaded. Scores are memoised."""
    version = _patterns_version()
    memo: dict[str, Any] = {}
    if SCORES.exists():
        memo = json.loads(SCORES.read_text(encoding="utf-8"))
        if memo.get("version") != version:
            memo = {}
    scores: dict[str, dict[str, int]] = memo.get("scores", {})
    changed = False
    for host, rec in results.items():
        if rec.get("outcome") != "ok" or host in scores:
            continue
        scores[host] = score_text(page_text(host, rec.get("charset", "")))
        changed = True
    if changed:
        SCORES.write_text(json.dumps({"version": version, "scores": scores}), encoding="utf-8")
    return {h: scores[h] for h in results if h in scores}
