#!/usr/bin/env python3
"""Write one new bilingual blog post (EN + FR) with GitHub Models and save it to content/posts/.

Environment:
  LLM_API_KEY           required; DeepSeek API key (any OpenAI-compatible provider works)
  LLM_API_URL           optional, default https://api.deepseek.com/chat/completions
  UNSPLASH_ACCESS_KEY   optional; when set, photos are searched via the Unsplash API,
                        otherwise they are picked from scripts/image_pool.json
  BLOG_MODEL            optional, default deepseek-chat
"""
import json
import os
import random
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
POSTS_DIR = ROOT / "content" / "posts"
MODEL = os.environ.get("BLOG_MODEL") or "deepseek-chat"
API_URL = os.environ.get("LLM_API_URL") or "https://api.deepseek.com/chat/completions"

TOPICS = [
    "How to plan a house build in Buea from land purchase to move-in day",
    "Choosing and checking land before you build: titles, surveys and boundaries in Cameroon",
    "Building a realistic house budget in Cameroon and avoiding cost overruns",
    "Foundations for homes on the slopes and volcanic soil around Mount Cameroon",
    "Cement blocks, compressed earth blocks and bricks: choosing walling materials",
    "Roofing for heavy rainfall: sheets, tiles, pitch and gutters",
    "Damp-proofing and waterproofing a house in a humid, rainy climate",
    "Ventilation and natural cooling for comfortable homes in the tropics",
    "Rainwater harvesting and reliable water supply for the home",
    "Solar power and backup energy for Cameroonian homes",
    "Building permits and approvals: what homeowners should prepare",
    "How to choose a trustworthy building contractor and what a good contract contains",
    "Reading architectural plans and bills of quantities as a first-time builder",
    "Managing a construction site: schedules, payments and quality checks",
    "Reinforced concrete basics: rebar, mix ratios, curing and common mistakes",
    "Termites and pests: protecting timber and structure in tropical homes",
    "Renovating an old house: what to inspect before you start",
    "Kitchen renovation ideas that work for everyday Cameroonian cooking",
    "Bathroom renovation: plumbing, tiling and waterproofing done right",
    "Choosing floor tiles that last: durability, slip resistance and maintenance",
    "Painting and finishing: preparing walls and picking paints for humid weather",
    "Doors, windows and security: balancing light, ventilation and safety",
    "Drainage and landscaping around the house to prevent erosion and flooding",
    "Building in phases: how to finish a house step by step as your budget allows",
    "Interior design on a budget: layouts and furniture for modern family homes",
    "Septic tanks and sanitation: planning wastewater properly",
    "Electrical installation safety: wiring, earthing and protection",
    "Adding a floor or extension to an existing house safely",
    "Choosing timber and local building materials sustainably",
    "Quality control on site: how to check workmanship before you pay",
    "Home maintenance calendar: protecting your investment through the seasons",
    "Building for a family abroad: managing a construction project from a distance",
    "Energy-efficient design: orientation, shading and insulation",
    "Understanding construction costs per square metre and what drives them",
    "Common construction mistakes homeowners make and how to avoid them",
    "Fences, gates and compound walls: design and cost considerations",
    "Rental property construction: designing homes that earn steady income",
    "Staircases, balconies and terraces: safe and attractive design",
    "Ceilings and roof insulation: keeping the heat out",
    "Site safety basics every homeowner should expect from a contractor",
]

ANGLES = [
    "a practical step-by-step guide",
    "common mistakes and how to avoid them",
    "a checklist-driven article with clear priorities",
    "questions homeowners ask, answered one by one",
    "a comparison of options with pros and cons",
    "lessons for first-time builders",
]


def slugify(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:70].rstrip("-")


def http_json(url, payload=None, headers=None, timeout=180):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode()
            status = resp.status
            if resp.geturl() != url:
                print(f"Redirected to {resp.geturl()}", file=sys.stderr)
    except urllib.error.HTTPError as err:
        print(f"HTTP {err.code}: {err.read().decode()[:500]}", file=sys.stderr)
        raise
    if not raw.strip():
        raise json.JSONDecodeError(f"Empty response body (HTTP {status})", raw, 0)
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        print(f"Non-JSON response (HTTP {status}): {raw[:500]!r}", file=sys.stderr)
        raise


def chat(system, user, retries=4):
    headers = {
        "Authorization": f"Bearer {os.environ['LLM_API_KEY']}",
        "Content-Type": "application/json",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    payload = {
        "model": MODEL,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "response_format": {"type": "json_object"},
        "temperature": 0.7,
        "max_tokens": 6000,
    }
    for attempt in range(1, retries + 1):
        try:
            result = http_json(API_URL, payload, headers)
            choice = result["choices"][0]
            content = (choice.get("message") or {}).get("content") or ""
            if not content.strip():
                print(f"Empty content, finish_reason={choice.get('finish_reason')}, "
                      f"response={json.dumps(result)[:600]}", file=sys.stderr)
            content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content.strip())
            return json.loads(content)
        except (urllib.error.URLError, json.JSONDecodeError, KeyError, TimeoutError) as err:
            print(f"Model call failed (attempt {attempt}): {err}", file=sys.stderr)
            if attempt == retries:
                raise
            time.sleep(20 * attempt)


def load_existing():
    posts = []
    for path in POSTS_DIR.glob("*.json"):
        posts.append(json.loads(path.read_text(encoding="utf-8")))
    return posts


def pick_topic(existing):
    last_used = {}
    for p in existing:
        last_used[p.get("topic")] = max(last_used.get(p.get("topic"), ""), p["date"])
    ordered = sorted(TOPICS, key=lambda t: (last_used.get(t, ""), random.random()))
    return ordered[0]


def image_ok(photo_id):
    if os.environ.get("BLOG_SKIP_IMAGE_CHECK"):
        return True
    req = urllib.request.Request(f"https://images.unsplash.com/{photo_id}?w=100", method="HEAD")
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status == 200
    except (urllib.error.URLError, TimeoutError):
        return False


def pick_images_from_pool(existing, count):
    pool = json.loads((ROOT / "scripts" / "image_pool.json").read_text(encoding="utf-8"))
    used = [p["image"] for p in existing[-12:]]
    candidates = [img for img in pool if img["id"] not in used] or pool
    random.shuffle(candidates)
    chosen = []
    for img in candidates:
        if image_ok(img["id"]):
            chosen.append(img)
        else:
            print(f"Skipping unavailable image {img['id']}", file=sys.stderr)
        if len(chosen) == count:
            break
    if len(chosen) < count:
        raise RuntimeError("Not enough reachable Unsplash images in scripts/image_pool.json")
    return chosen, None


def pick_images_from_api(query, count):
    key = os.environ["UNSPLASH_ACCESS_KEY"]
    url = "https://api.unsplash.com/search/photos?" + urllib.parse.urlencode(
        {"query": query, "per_page": 20, "orientation": "landscape", "content_filter": "high"})
    results = http_json(url, headers={"Authorization": f"Client-ID {key}"})["results"]
    random.shuffle(results)
    if len(results) < count:
        raise RuntimeError("Unsplash search returned too few photos")
    chosen = []
    for r in results[:count]:
        alt = (r.get("alt_description") or r.get("description") or "Construction and home building").strip()
        alt = alt[:1].upper() + alt[1:]
        chosen.append({
            "id": r["urls"]["raw"], "alt_en": alt, "alt_fr": alt,
            "credit": f"{r['user']['name']} / Unsplash",
        })
        try:  # Unsplash guidelines ask for a download ping when a photo is used.
            http_json(r["links"]["download_location"], headers={"Authorization": f"Client-ID {key}"})
        except (urllib.error.URLError, TimeoutError):
            pass
    return chosen, chosen[0]["credit"]


def legal_name():
    tid = (os.environ.get("TENANT_ID") or "").strip()
    path = ROOT.parent / "tenants" / tid / "config.json"
    if not tid or not path.is_file():
        raise SystemExit("TENANT_ID fehlt oder tenants/<id>/config.json ist nicht da")
    return json.loads(path.read_text(encoding="utf-8"))["legalName"]


def personas(legal):
    return {
        "salomon-owona": f"You are writing for the blog of {legal}, a house-building contractor in Buea. ",
        "junior-lovert": f"You are writing in the practical voice of a builder at {legal} in Buea, Cameroon. "
                         "Speak to clients, and avoid made-up anecdotes, named clients or specific past projects. ",
    }


def system_en(legal):
    return (
        "{persona}"
        "Write in clear, warm, professional English for homeowners and families, including the diaspora. "
        "Be practical and specific. Do not invent statistics, laws, prices, standards or past projects; "
        "when numbers or regulations matter, speak in general terms and advise checking with local authorities and professionals. "
        f"Do not claim {legal} did specific projects. Never use markdown. "
        "Return a JSON object with keys: title (max 70 characters), excerpt (1-2 sentences, max 200 characters), "
        "body_html (string)."
    )

SYSTEM_FR = (
    "You are a professional English-to-French translator for a construction company blog in Cameroon. "
    "Translate faithfully into natural, polished French (vouvoiement, Cameroonian-appropriate vocabulary). "
    "Keep the HTML structure and tags exactly. Return a JSON object with keys: title, excerpt, body_html."
)


def publish_time(existing):
    """Current time, nudged forward so posts created in one batch keep a strict order."""
    now = datetime.now(timezone.utc).replace(microsecond=0)
    if existing:
        last = datetime.fromisoformat(existing[-1]["date"].replace("Z", "+00:00"))
        if now <= last:
            now = last + timedelta(seconds=1)
    return now


def next_author(existing):
    if not existing:
        return "salomon-owona"
    last = existing[-1].get("author", "salomon-owona")
    return "junior-lovert" if last == "salomon-owona" else "salomon-owona"


def main():
    POSTS_DIR.mkdir(parents=True, exist_ok=True)
    existing = sorted(load_existing(), key=lambda p: p["date"])
    topic = pick_topic(existing)
    angle = random.choice(ANGLES)
    recent = ", ".join(f'"{p["en"]["title"]}"' for p in existing[-15:]) or "none yet"

    author = next_author(existing)
    legal = legal_name()
    en = chat(system_en(legal).replace("{persona}", personas(legal)[author]), (
        f"Topic: {topic}\nFormat: {angle}\n"
        "Length: 1,100 to 1,400 words. Structure of body_html: a short introduction in <p> tags, then 6 to 8 sections each "
        "starting with an <h2> heading, using <p>, <ul>/<ol> with <li>, <strong> and occasionally <blockquote> for tips. "
        "Do not include an <h1>. Finish with a short <h2> conclusion section. "
        f"Avoid repeating these recent titles: {recent}."
    ))
    for key in ("title", "excerpt", "body_html"):
        if not isinstance(en.get(key), str) or not en[key].strip():
            raise RuntimeError(f"English draft is missing '{key}'")
    if len(re.findall(r"\w+", re.sub(r"<[^>]+>", " ", en["body_html"]))) < 800 or en["body_html"].count("<h2") < 4:
        raise RuntimeError("English draft is too short or lacks sections")

    fr = chat(SYSTEM_FR, json.dumps(en, ensure_ascii=False))
    for key in ("title", "excerpt", "body_html"):
        if not isinstance(fr.get(key), str) or not fr[key].strip():
            raise RuntimeError(f"French translation is missing '{key}'")
    if fr["body_html"].count("<h2") != en["body_html"].count("<h2"):
        raise RuntimeError("French translation changed the section structure")

    query = f"construction house building {topic.split(':')[0]}"[:60]
    if os.environ.get("UNSPLASH_ACCESS_KEY"):
        images, credit = pick_images_from_api(query, 3)
    else:
        images, credit = pick_images_from_pool(existing, 3)

    now = publish_time(existing)
    slug = slugify(en["title"]) or "post"
    if (POSTS_DIR / f"{slug}.json").exists():
        slug = f"{slug}-{now:%Y%m%d%H%M}"
    post = {
        "slug": slug,
        "date": now.isoformat().replace("+00:00", "Z"),
        "topic": topic,
        "author": author,
        "image": images[0]["id"],
        "image_alt_en": images[0]["alt_en"],
        "image_alt_fr": images[0]["alt_fr"],
        "inline_images": [{"id": i["id"], "alt_en": i["alt_en"], "alt_fr": i["alt_fr"]} for i in images[1:]],
        "en": {k: en[k].strip() for k in ("title", "excerpt", "body_html")},
        "fr": {k: fr[k].strip() for k in ("title", "excerpt", "body_html")},
    }
    if credit:
        post["image_credit"] = credit
    (POSTS_DIR / f"{slug}.json").write_text(json.dumps(post, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Created post: {slug}")


if __name__ == "__main__":
    main()
