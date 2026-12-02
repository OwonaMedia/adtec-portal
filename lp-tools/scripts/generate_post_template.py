#!/usr/bin/env python3
"""Publish the next article from the hand-written library (no LLM, no API key needed)."""
import html
import json
import random
import re
import sys

import generate_post as gp
from template_articles import ARTICLES, ASK_BULLETS, CONCLUSIONS


def esc(text):
    return html.escape(text, quote=False)


def paragraphs(items):
    return "".join(f"<p>{esc(p)}</p>" for p in items)


def bullets(items):
    return "<ul>" + "".join(f"<li>{esc(i)}</li>" for i in items) + "</ul>"


def build_body(article, lang, ask_idx, conclusion):
    i = 0 if lang == "en" else 1
    parts = [paragraphs(article["intro"][i])]
    for sec in article["sections"]:
        head, paras, items = sec[i], sec[2 + i], sec[4 + i]
        parts.append(f"<h2>{esc(head)}</h2>{paragraphs(paras)}{bullets(items)}")
    heading = "Questions to ask before you start" if lang == "en" else "Questions à poser avant de commencer"
    intro = ("Whatever your project, bring these questions to every meeting with a builder or supplier."
             if lang == "en" else
             "Quel que soit votre projet, apportez ces questions à chaque rencontre avec un constructeur ou un fournisseur.")
    parts.append(f"<h2>{esc(heading)}</h2><p>{esc(intro)}</p>{bullets([ASK_BULLETS[i][n] for n in ask_idx])}")
    parts.append(f"<h2>{'Final thoughts' if lang == 'en' else 'En conclusion'}</h2>{paragraphs(conclusion[i])}")
    return "".join(parts)


def main():
    gp.POSTS_DIR.mkdir(parents=True, exist_ok=True)
    existing = sorted(gp.load_existing(), key=lambda p: p["date"])
    used = {p.get("topic") for p in existing}
    available = [k for k, a in ARTICLES.items() if a["topic"] not in used]
    if not available:
        print("The article library is used up; switch BLOG_MODE to 'llm' or add articles to "
              "scripts/template_articles.py.")
        return
    key = available[0]
    article = ARTICLES[key]
    ask_idx = sorted(random.sample(range(len(ASK_BULLETS[0])), 5))
    conclusion = random.choice(CONCLUSIONS)
    body_en = build_body(article, "en", ask_idx, conclusion)
    body_fr = build_body(article, "fr", ask_idx, conclusion)
    words = len(re.findall(r"\w+", re.sub(r"<[^>]+>", " ", body_en)))

    if gp.os.environ.get("UNSPLASH_ACCESS_KEY"):
        images, credit = gp.pick_images_from_api(f"construction house building {key.replace('-', ' ')}", 3)
    else:
        images, credit = gp.pick_images_from_pool(existing, 3)

    now = gp.publish_time(existing)
    slug = gp.slugify(article["title"][0])
    post = {
        "slug": slug,
        "date": now.isoformat().replace("+00:00", "Z"),
        "topic": article["topic"],
        "author": gp.next_author(existing),
        "image": images[0]["id"],
        "image_alt_en": images[0]["alt_en"],
        "image_alt_fr": images[0]["alt_fr"],
        "inline_images": [{"id": i["id"], "alt_en": i["alt_en"], "alt_fr": i["alt_fr"]} for i in images[1:]],
        "en": {"title": article["title"][0], "excerpt": article["excerpt"][0], "body_html": body_en},
        "fr": {"title": article["title"][1], "excerpt": article["excerpt"][1], "body_html": body_fr},
    }
    if credit:
        post["image_credit"] = credit
    (gp.POSTS_DIR / f"{slug}.json").write_text(json.dumps(post, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Created post: {slug} ({words} words EN, author {post['author']})")


if __name__ == "__main__":
    sys.exit(main())
