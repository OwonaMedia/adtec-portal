#!/usr/bin/env python3
"""Render the static blog (blog.html, blog-N.html, blog/<slug>.html) from content/posts/*.json."""
import html
import json
import math
import re
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
POSTS_DIR = ROOT / "content" / "posts"
SITE = ROOT.parent / "public"  # Ausgabe liegt im Portal unter public/
SITE_URL = "https://adtec.ndasi.com"
PER_PAGE = 12
AUTHORS = {
    "salomon-owona": {
        "name": "Salomon Owona", "url": "https://www.ndasi.com", "site": "ndasi.com",
        "bio_en": "Salomon Owona writes about construction, renovation and housing in Cameroon. Learn more at ndasi.com.",
        "bio_fr": "Salomon Owona écrit sur la construction, la rénovation et l’habitat au Cameroun. En savoir plus sur ndasi.com.",
    },
    "junior-lovert": {
        "name": "Junior Lovert", "url": "", "site": "",
        "bio_en": "Junior Lovert is the founder of ADTEC Construction in Buea, building homes for families across Cameroon.",
        "bio_fr": "Junior Lovert est le fondateur de ADTEC Construction à Buea, qui construit des maisons pour des familles à travers le Cameroun.",
    },
}
DEFAULT_AUTHOR = "salomon-owona"

MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet",
             "août", "septembre", "octobre", "novembre", "décembre"]
MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July",
             "August", "September", "October", "November", "December"]
ALLOWED = {"h2", "h3", "p", "ul", "ol", "li", "strong", "em", "blockquote", "br"}


class Sanitizer(HTMLParser):
    """Keeps a small allowlist of tags, drops all attributes and any other markup."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
        elif tag in ALLOWED:
            self.out.append(f"<{tag}>")

    def handle_startendtag(self, tag, attrs):
        if tag == "br":
            self.out.append("<br>")

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = max(0, self.skip - 1)
        elif tag in ALLOWED and tag != "br":
            self.out.append(f"</{tag}>")

    def handle_data(self, data):
        if not self.skip:
            self.out.append(html.escape(data, quote=False))


def sanitize(markup):
    parser = Sanitizer()
    parser.feed(markup)
    parser.close()
    return "".join(parser.out)


def esc(text):
    return html.escape(text, quote=True)


def parse_date(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def date_en(d):
    return f"{d.day} {MONTHS_EN[d.month - 1]} {d.year}"


def date_fr(d):
    return f"{d.day}{'er' if d.day == 1 else ''} {MONTHS_FR[d.month - 1]} {d.year}"


def word_count(markup):
    return len(re.findall(r"\w+", re.sub(r"<[^>]+>", " ", markup)))


def unsplash(photo_id, width):
    if photo_id.startswith("http"):
        sep = "&" if "?" in photo_id else "?"
        return f"{photo_id}{sep}w={width}&q=80&auto=format&fit=crop"
    return f"https://images.unsplash.com/{photo_id}?auto=format&fit=crop&w={width}&q=80"


def load_posts():
    posts = []
    for path in POSTS_DIR.glob("*.json"):
        post = json.loads(path.read_text(encoding="utf-8"))
        post["date_obj"] = parse_date(post["date"])
        posts.append(post)
    now = datetime.now(timezone.utc)
    posts = [p for p in posts if p["date_obj"] <= now]
    posts.sort(key=lambda p: p["date_obj"], reverse=True)
    return posts


def site_chrome():
    """Reuse the header and footer of index.html so the blog always matches the site."""
    source = (SITE / "index.html").read_text(encoding="utf-8")
    header = source[source.index("<header"):source.index("</header>") + len("</header>")]
    footer = source[source.index("<footer"):source.index("</footer>") + len("</footer>")]
    header = header.replace(' aria-current="page"', "")
    header = header.replace('<a href="blog.html" data-fr="Blog">Blog</a>',
                            '<a href="blog.html" aria-current="page" data-fr="Blog">Blog</a>')
    return header, footer


def relativize(markup, prefix):
    if not prefix:
        return markup
    return re.sub(r'(href|src)="(?!https?:|mailto:|#|/|data:)', rf'\1="{prefix}', markup)


def page(title, description, body, header, footer, prefix="", canonical="", extra_head="", og_image=""):
    og = f'<meta property="og:image" content="{esc(og_image)}">' if og_image else ""
    canon = f'<link rel="canonical" href="{esc(canonical)}">' if canonical else ""
    return relativize(f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{esc(description)}">
  <meta name="theme-color" content="#1d3930"><title>{esc(title)}</title>
  {canon}<meta property="og:title" content="{esc(title)}"><meta property="og:description" content="{esc(description)}">{og}
  <link rel="icon" href="assets/images/mark.svg" type="image/svg+xml"><link rel="stylesheet" href="assets/css/style.css"><script defer src="assets/js/script.js"></script>
  {extra_head}
</head>
<body>
  {header}
  <main>
{body}
  </main>
  {footer}
</body>
</html>
""", prefix)


def card(post):
    d = post["date_obj"]
    url = f"blog/{post['slug']}.html"
    return f"""<article class="post-card">
<a href="{url}" class="post-card-image"><img src="{unsplash(post['image'], 800)}" alt="{esc(post['image_alt_en'])}" loading="lazy"></a>
<div class="post-card-body">
<span class="post-meta"><span data-fr="{date_fr(d)}">{date_en(d)}</span></span>
<h3><a href="{url}" data-fr="{esc(post['fr']['title'])}">{esc(post['en']['title'])}</a></h3>
<p data-fr="{esc(post['fr']['excerpt'])}">{esc(post['en']['excerpt'])}</p>
<a class="text-link" href="{url}"><span data-fr="Lire l’article">Read article</span><span aria-hidden="true">→</span></a>
</div></article>"""


def render_listing(posts, header, footer):
    pages = max(1, math.ceil(len(posts) / PER_PAGE))
    for n in range(1, pages + 1):
        chunk = posts[(n - 1) * PER_PAGE:n * PER_PAGE]
        name = "blog.html" if n == 1 else f"blog-{n}.html"
        cards = "\n".join(card(p) for p in chunk) or (
            '<p data-fr="Les premiers articles arrivent bientôt.">The first articles are coming soon.</p>')
        nav = ""
        if pages > 1:
            prev = ("blog.html" if n == 2 else f"blog-{n - 1}.html") if n > 1 else None
            nxt = f"blog-{n + 1}.html" if n < pages else None
            nav = '<nav class="pagination" aria-label="Pagination">'
            nav += f'<a href="{prev}" data-fr="← Plus récents">← Newer</a>' if prev else "<span></span>"
            nav += f"<span>{n} / {pages}</span>"
            nav += f'<a href="{nxt}" data-fr="Plus anciens →">Older →</a>' if nxt else "<span></span>"
            nav += "</nav>"
        body = f"""    <section class="page-hero"><div class="container"><span class="eyebrow" data-fr="Le blog">The blog</span><h1 data-fr="Conseils de construction et de rénovation.">Building and renovation insights.</h1><p data-fr="Guides pratiques pour construire et rénover une maison au Cameroun, par Junior Lovert et Salomon Owona.">Practical guides for building and renovating a home in Cameroon, by Salomon Owona.</p></div></section>
    <section class="section"><div class="container"><div class="blog-grid">
{cards}
</div>{nav}</div></section>"""
        (SITE / name).write_text(page(
            "Blog | ADTEC Construction",
            "Practical articles on house construction and renovation in Buea and across Cameroon.",
            body, header, footer, canonical=f"{SITE_URL}/{name}"), encoding="utf-8")
    for stale in SITE.glob("blog-*.html"):
        num = re.fullmatch(r"blog-(\d+)\.html", stale.name)
        if num and int(num.group(1)) > pages:
            stale.unlink()


def with_inline_images(post, lang):
    """Insert the extra photos before the 3rd and 5th section heading."""
    body = sanitize(post[lang]["body_html"])
    parts = re.split(r"(?=<h2>)", body)
    extras = post.get("inline_images", [])
    spots = [3, 5]
    out = []
    for i, part in enumerate(parts):
        for img, spot in zip(extras, spots):
            if i == spot - 1 and part.startswith("<h2>"):
                alt = img["alt_fr"] if lang == "fr" else img["alt_en"]
                out.append(f'<figure><img src="{unsplash(img["id"], 1200)}" alt="{esc(alt)}" loading="lazy">'
                           f'<figcaption>{esc(alt)} · Unsplash</figcaption></figure>')
        out.append(part)
    return "".join(out)


def render_post(post, header, footer, newer, older):
    d = post["date_obj"]
    author = AUTHORS.get(post.get("author"), AUTHORS[DEFAULT_AUTHOR])
    if author["url"]:
        byline_name = f'<a href="{author["url"]}" target="_blank" rel="noopener">{author["name"]}</a>'
        author_link = (f'<a class="text-link" href="{author["url"]}" target="_blank" rel="noopener">'
                       f'<span>{author["site"]}</span><span aria-hidden="true">↗</span></a>')
    else:
        byline_name, author_link = author["name"], ""
    minutes = max(1, round(word_count(post["en"]["body_html"]) / 200))
    credit = f' · Photo: {esc(post["image_credit"])}' if post.get("image_credit") else " · Unsplash"
    links = []
    if newer:
        links.append(f'<a href="{newer["slug"]}.html"><small data-fr="Article plus récent">Newer article</small>'
                     f'<span data-fr="{esc(newer["fr"]["title"])}">{esc(newer["en"]["title"])}</span></a>')
    if older:
        links.append(f'<a href="{older["slug"]}.html"><small data-fr="Article précédent">Older article</small>'
                     f'<span data-fr="{esc(older["fr"]["title"])}">{esc(older["en"]["title"])}</span></a>')
    related = f'<nav class="post-nav" aria-label="More articles">{"".join(links)}</nav>' if links else ""

    jsonld = json.dumps({
        "@context": "https://schema.org", "@type": "BlogPosting",
        "headline": post["en"]["title"], "description": post["en"]["excerpt"],
        "image": unsplash(post["image"], 1200), "datePublished": post["date"],
        "author": {"@type": "Person", "name": author["name"], **({"url": author["url"]} if author["url"] else {})},
        "publisher": {"@type": "Organization", "name": "ADTEC Construction"},
        "mainEntityOfPage": f"{SITE_URL}/blog/{post['slug']}.html",
    }, ensure_ascii=False).replace("</", "<\\/")

    body = f"""    <section class="page-hero post-hero"><div class="container"><span class="eyebrow"><a href="blog.html" data-fr="Le blog">The blog</a></span><h1 data-fr="{esc(post['fr']['title'])}">{esc(post['en']['title'])}</h1><p class="post-byline"><span><span data-fr="Par">By</span> {byline_name}</span><span data-fr="{date_fr(d)}">{date_en(d)}</span><span>{minutes} <span data-fr="min de lecture">min read</span></span></p></div></section>
    <article class="section post"><div class="container">
      <figure class="post-hero-image"><img src="{unsplash(post['image'], 1600)}" alt="{esc(post['image_alt_en'])}"><figcaption>{esc(post['image_alt_en'])}{credit}</figcaption></figure>
      <div class="post-body">
        <div class="lang-en">{with_inline_images(post, 'en')}</div>
        <div class="lang-fr">{with_inline_images(post, 'fr')}</div>
        <aside class="author-box"><strong>{author['name']}</strong><p data-fr="{esc(author['bio_fr'])}">{esc(author['bio_en'])}</p>{author_link}</aside>
      </div>
      {related}
    </div></article>
    <section class="cta"><div class="container cta-inner"><div><span class="eyebrow" data-fr="Un projet en tête ?">Planning a project?</span><h2 data-fr="Parlons de votre maison.">Let’s talk about your home.</h2><p data-fr="ADTEC Construction vous accompagne à Buea, de la première idée aux finitions.">ADTEC Construction supports you in Buea, from the first idea to the finishing touches.</p></div><a class="button" href="contact.html"><span data-fr="Contactez-nous">Get in touch</span><span aria-hidden="true">↗</span></a></div></section>"""
    out = SITE / "blog" / f"{post['slug']}.html"
    out.write_text(page(
        f"{post['en']['title']} | ADTEC Construction", post["en"]["excerpt"], body, header, footer,
        prefix="../", canonical=f"{SITE_URL}/blog/{post['slug']}.html",
        extra_head=f'<script type="application/ld+json">{jsonld}</script>',
        og_image=unsplash(post["image"], 1200)), encoding="utf-8")


def render_sitemap(posts):
    urls = [f"{SITE_URL}/{p}" for p in ("", "services.html", "portfolio.html", "about.html", "contact.html", "blog.html", "faq.html")]
    entries = [f"<url><loc>{u}</loc></url>" for u in urls]
    entries += [f"<url><loc>{SITE_URL}/blog/{p['slug']}.html</loc><lastmod>{p['date'][:10]}</lastmod></url>" for p in posts]
    (SITE / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(entries) + "\n</urlset>\n", encoding="utf-8")


def main():
    header, footer = site_chrome()
    posts = load_posts()
    blog_dir = SITE / "blog"
    blog_dir.mkdir(exist_ok=True)
    keep = {f"{p['slug']}.html" for p in posts}
    for old in blog_dir.glob("*.html"):
        if old.name not in keep:
            old.unlink()
    render_listing(posts, header, footer)
    for i, post in enumerate(posts):
        render_post(post, header, footer, posts[i - 1] if i > 0 else None,
                    posts[i + 1] if i + 1 < len(posts) else None)
    render_sitemap(posts)
    print(f"Built {len(posts)} post(s).")


if __name__ == "__main__":
    main()
