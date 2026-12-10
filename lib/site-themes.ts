// Wählbare Website-Stile für die öffentlichen Seiten (adtec und nhy).
// Reine Daten, keine Datenbank. Ein Stil ist ein Override-Block, der nach dem
// Mandanten-CSS (assets/css/style.css) geladen wird und deshalb gewinnt –
// dasselbe Muster wie der angehängte Override-Block am Ende des zweiten Mandanten-CSS.
// Schriften: bewusst weiterhin DM Sans/Manrope. Die CSP der öffentlichen Seiten
// (next.config.mjs) erlaubt nur style-src 'self' und font-src 'self' data:,
// externe Google Fonts (z.B. Playfair Display, Cormorant Garamond, Archivo)
// würden vom Browser blockiert. Der Stil kommt aus Farben, Abständen und
// Gewichten, nicht aus neuen Schriften.
// Kontrast: Sekundärtext auf dunklem Grund ist #A1A1AA bzw. #D9DAE2 und
// nicht kleiner als 14px (Basis-CSS: .service-card p, .project-card p: 14px).
// Blog: Die :root-Zeile am Ende jedes Stils (--bg/--card/--accent) färbt den
// Blog (globals.css); das Layout unter app/blog lädt dasselbe Theme-CSS.

export const THEME_IDS = ["classic", "nordic", "midnight", "terracotta", "bold", "mono"] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME: ThemeId = "classic";
export const isTheme = (v: string): v is ThemeId => (THEME_IDS as readonly string[]).includes(v);

export type SiteTheme = {
  id: ThemeId;
  labelEn: string;
  labelFr: string;
  descriptionEn: string;
  descriptionFr: string;
  themeColor: string;
  swatches: [string, string, string];
  css: string;
};

export const THEMES: SiteTheme[] = [
  {
    id: "classic",
    labelEn: "Classic",
    labelFr: "Classique",
    descriptionEn: "Today's look: deep green, cream and gold.",
    descriptionFr: "L'apparence actuelle : vert foncé, crème et doré.",
    themeColor: "#1d3930",
    swatches: ["#1d3930", "#f6f5f0", "#e4b760"],
    css: "",
  },
  {
    id: "nordic",
    labelEn: "Nordic Clear",
    labelFr: "Nordique Clair",
    descriptionEn: "Bright and minimal: lots of white space, one blue accent.",
    descriptionFr: "Clair et minimaliste : beaucoup d'espace blanc, un seul accent bleu.",
    themeColor: "#ffffff",
    swatches: ["#ffffff", "#111827", "#2563EB"],
    css: `:root{--ink:#111827;--green:#111827;--cream:#F7F7F5;--white:#fff;--gold:#2563EB;--muted:#6B7280;--line:#E5E7EB}
body{background:var(--cream)}
.site-header{background:#fff}
.brand small{color:#9CA3AF}
.nav a{color:#4B5563}
.nav a:hover,.nav a[aria-current=page]{color:var(--ink)}
.nav a[aria-current=page]{box-shadow:0 2px var(--gold)}
.language{color:#9CA3AF}
.language button{color:#9CA3AF}
.language button[aria-pressed=true]{color:var(--ink)}
.button{background:var(--gold);border-color:var(--gold);color:#fff}
.button:hover{background:#1D4ED8}
.button-dark{background:var(--green);border-color:var(--green);color:#fff}
.button-dark:hover{background:#1F2937}
.button-outline{border-color:rgba(255,255,255,.55);color:#fff}
.button-outline:hover{background:#fff;color:var(--ink)}
.menu-toggle{color:var(--ink)}
.hero{background:linear-gradient(90deg,rgba(17,24,39,.92) 0%,rgba(17,24,39,.72) 48%,rgba(17,24,39,.15) 100%),url('https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=2000&q=80') center/cover}
.hero p{color:#E5E7EB}
.eyebrow{color:var(--gold)}
.hero .eyebrow,.cta .eyebrow{color:#fff}
.hero-bottom{background:var(--green)}
.section-dark,.cta,.page-hero{background:var(--green)}
.cta p{color:#D1D5DB}
.page-hero p{color:#D1D5DB}
.site-footer{background:#111827;color:#9CA3AF}
.footer-bottom{border-top-color:#374151}
.footer-grid h3{color:#fff}
.service-card{background:#fff;border:1px solid var(--line)}
.service-card .number{color:var(--gold)}
.project-card .category{color:var(--gold)}
.feature-list li:before{color:var(--gold)}
.lead{color:#4B5563}
.contact-form{background:#fff;border:1px solid var(--line)}
input,textarea{border:1px solid #D1D5DB;background:#fff}
.image-label{background:var(--gold);color:#fff}
.text-link{border-bottom-color:var(--gold)}
.post-card{background:#fff;border:1px solid var(--line)}
.post-card-body h3 a:hover{color:var(--gold)}
.post-meta{color:var(--gold)}
.post-body blockquote{background:#fff;border-left-color:var(--gold);color:#374151}
.author-box{background:#fff;border-color:var(--line)}
.post-nav a{background:#fff;border-color:var(--line)}
.post-nav a:hover{border-color:var(--gold)}
.post-nav small{color:var(--gold)}
.faq-item{background:#fff;border-color:var(--line)}
@media(max-width:700px){.has-menu .nav{background:#fff}.nav a[aria-current=page]{color:var(--gold)}}
:root{--bg:#F7F7F5;--card:#fff;--accent:#2563EB;--accent-ink:#fff}`,
  },
  {
    id: "midnight",
    labelEn: "Midnight Elegant",
    labelFr: "Minuit Élégant",
    descriptionEn: "Dark and premium: near-black background, brass gold accents.",
    descriptionFr: "Sombre et raffiné : fond presque noir, accents dorés.",
    themeColor: "#0E0E10",
    swatches: ["#0E0E10", "#1A1A1C", "#C9A96A"],
    css: `:root{--ink:#F5F5F4;--green:#1A1A1C;--cream:#0E0E10;--white:#1A1A1C;--gold:#C9A96A;--muted:#A1A1AA;--line:#26262A}
body{background:var(--cream)}
.site-header{background:#0E0E10;box-shadow:0 1px 0 var(--line)}
.brand{color:var(--ink)}
.brand small{color:var(--muted)}
.nav a{color:#A1A1AA}
.nav a:hover,.nav a[aria-current=page]{color:var(--ink)}
.nav a[aria-current=page]{box-shadow:0 2px var(--gold)}
.language{color:var(--muted)}
.language button{color:var(--muted)}
.language button[aria-pressed=true]{color:var(--ink)}
.button{background:var(--gold);border-color:var(--gold);color:#0E0E10}
.button:hover{background:#B8985A}
.button-dark{background:#F5F5F4;border-color:#F5F5F4;color:#0E0E10}
.button-dark:hover{background:#fff}
.button-outline{border-color:rgba(245,245,244,.55);color:#F5F5F4}
.button-outline:hover{background:#F5F5F4;color:#0E0E10}
.menu-toggle{color:var(--ink)}
.hero{background:linear-gradient(90deg,rgba(14,14,16,.92) 0%,rgba(14,14,16,.72) 48%,rgba(14,14,16,.15) 100%),url('https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=2000&q=80') center/cover}
.hero p{color:#D4D4D8}
.eyebrow{color:var(--gold)}
.hero-bottom{background:#1A1A1C}
.section-white{background:#0E0E10}
.section-dark,.cta,.page-hero{background:#1A1A1C}
.cta p{color:#A1A1AA}
.page-hero p{color:#A1A1AA}
.site-footer{background:#0E0E10;color:#A1A1AA}
.footer-bottom{border-top-color:#26262A}
.footer-grid h3{color:#F5F5F4}
.footer-grid .brand{color:#F5F5F4}
.service-card{background:#1A1A1C;border:1px solid var(--line)}
.service-card .number{color:var(--gold)}
.project-card .category{color:var(--gold)}
.project-card h3{color:#F5F5F4}
.feature-list li:before{color:var(--gold)}
.lead{color:#A1A1AA}
.section-head p{color:#A1A1AA}
.contact-form{background:#1A1A1C;border:1px solid var(--line)}
input,textarea{border:1px solid #3F3F46;background:#0E0E10;color:#F5F5F4}
.image-label{background:var(--gold);color:#0E0E10}
.text-link{border-bottom-color:var(--gold)}
.post-card{background:#1A1A1C;border:1px solid var(--line)}
.post-card-body h3{color:#F5F5F4}
.post-card-body h3 a:hover{color:var(--gold)}
.post-meta{color:var(--gold)}
.post-body blockquote{background:#1A1A1C;border-left-color:var(--gold);color:#D4D4D8}
.post-body figcaption{color:#A1A1AA}
.author-box{background:#1A1A1C;border-color:var(--line)}
.post-nav a{background:#1A1A1C;border-color:var(--line);color:#F5F5F4}
.post-nav a:hover{border-color:var(--gold)}
.post-nav small{color:var(--gold)}
.faq-item{background:#1A1A1C;border-color:var(--line)}
.faq-item summary{color:#F5F5F4}
.disclaimer{color:#A1A1AA}
.form-note{color:#A1A1AA}
@media(max-width:700px){.has-menu .nav{background:#1A1A1C;box-shadow:0 10px 20px rgba(0,0,0,.5)}.nav a[aria-current=page]{color:var(--gold)}}
:root{--bg:#0E0E10;--card:#1A1A1C;--accent:#C9A96A;--accent-ink:#0E0E10}`,
  },
  {
    id: "terracotta",
    labelEn: "Terracotta Editorial",
    labelFr: "Terracotta Éditorial",
    descriptionEn: "Warm and editorial: warm paper white, terracotta accent, square cards.",
    descriptionFr: "Chaud et éditorial : blanc papier, accent terracotta, cartes carrées.",
    themeColor: "#F9F8F6",
    swatches: ["#F9F8F6", "#1C2227", "#B05D51"],
    css: `:root{--ink:#1C2227;--green:#1C2227;--cream:#F9F8F6;--white:#fff;--gold:#B05D51;--muted:#6B7075;--line:#E5E2DC}
body{background:var(--cream)}
.site-header{background:#fff}
.brand small{color:#8A8F93}
.nav a{color:#4A5055}
.nav a:hover,.nav a[aria-current=page]{color:var(--ink)}
.nav a[aria-current=page]{box-shadow:0 2px var(--gold)}
.language{color:#8A8F93}
.language button{color:#8A8F93}
.language button[aria-pressed=true]{color:var(--ink)}
.button{background:var(--gold);border-color:var(--gold);color:#fff}
.button:hover{background:#9A4F44}
.button-dark{background:var(--green);border-color:var(--green);color:#fff}
.button-dark:hover{background:#2E363D}
.button-outline{border-color:rgba(255,255,255,.55);color:#fff}
.button-outline:hover{background:#fff;color:var(--ink)}
.menu-toggle{color:var(--ink)}
.hero{background:linear-gradient(90deg,rgba(28,34,39,.92) 0%,rgba(28,34,39,.72) 48%,rgba(28,34,39,.15) 100%),url('https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=2000&q=80') center/cover}
.hero p{color:#E8E4DE}
.eyebrow{color:var(--gold)}
.hero .eyebrow,.cta .eyebrow{color:#E8B4AC}
.hero-bottom{background:var(--green)}
.section-dark,.cta,.page-hero{background:var(--green)}
.cta p{color:#C9C4BC}
.page-hero p{color:#C9C4BC}
.site-footer{background:#1C2227;color:#B9B4AC}
.footer-bottom{border-top-color:#3A4045}
.footer-grid h3{color:#fff}
.service-card{background:#fff;border:1px solid var(--line)}
.service-card .number{color:var(--gold)}
.project-card .category{color:var(--gold)}
.feature-list li:before{color:var(--gold)}
.lead{color:#4A5055}
.contact-form{background:#fff;border:1px solid var(--line)}
input,textarea{border:1px solid #D8D2C8;background:#fff}
.image-label{background:var(--gold);color:#fff}
.text-link{border-bottom-color:var(--gold)}
.post-card{background:#fff;border:1px solid var(--line)}
.post-card-body h3 a:hover{color:var(--gold)}
.post-meta{color:var(--gold)}
.post-body blockquote{background:#fff;border-left-color:var(--gold);color:#37414A}
.author-box{background:#fff;border-color:var(--line)}
.post-nav a{background:#fff;border-color:var(--line)}
.post-nav a:hover{border-color:var(--gold)}
.post-nav small{color:var(--gold)}
.faq-item{background:#fff;border-color:var(--line);border-radius:0}
.nav a.nav-login{border-radius:0}
h1,h2,h3{letter-spacing:-.02em}
@media(max-width:700px){.has-menu .nav{background:#fff}.nav a[aria-current=page]{color:var(--gold)}}
:root{--bg:#F9F8F6;--card:#fff;--accent:#B05D51;--accent-ink:#fff}`,
  },
  {
    id: "bold",
    labelEn: "Bold Construction",
    labelFr: "Chantier Audacieux",
    descriptionEn: "Bold and industrial: black background, signal orange, uppercase headlines.",
    descriptionFr: "Franc et industriel : fond noir, orange vif, titres en majuscules.",
    themeColor: "#000000",
    swatches: ["#000000", "#161616", "#FF4F00"],
    css: `:root{--ink:#FFFFFF;--green:#161616;--cream:#000000;--white:#161616;--gold:#FF4F00;--muted:#D9DAE2;--line:#262626}
body{background:var(--cream)}
.site-header{background:#000;box-shadow:0 1px 0 var(--line)}
.brand{color:#fff}
.brand small{color:#D9DAE2}
.nav a{color:#D9DAE2}
.nav a:hover,.nav a[aria-current=page]{color:#fff}
.nav a[aria-current=page]{box-shadow:0 2px var(--gold)}
.language{color:#A1A1AA}
.language button{color:#A1A1AA}
.language button[aria-pressed=true]{color:#fff}
.button{background:var(--gold);border-color:var(--gold);color:#000}
.button:hover{background:#E64700}
.button-dark{background:#fff;border-color:#fff;color:#000}
.button-dark:hover{background:#E5E5E5}
.button-outline{border-color:rgba(255,255,255,.55);color:#fff}
.button-outline:hover{background:#fff;color:#000}
.menu-toggle{color:#fff}
h1,h2,h3{text-transform:uppercase;font-weight:800;letter-spacing:-.01em}
.hero{background:linear-gradient(90deg,rgba(0,0,0,.92) 0%,rgba(0,0,0,.72) 48%,rgba(0,0,0,.15) 100%),url('https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=2000&q=80') center/cover}
.hero p{color:#E5E5E5}
.eyebrow{color:var(--gold)}
.hero-bottom{background:#161616}
.section-white{background:#000}
.section-dark,.cta,.page-hero{background:#161616}
.cta{border-top:4px solid var(--gold)}
.cta p{color:#D9DAE2}
.page-hero p{color:#D9DAE2}
.site-footer{background:#000;color:#A1A1AA}
.footer-bottom{border-top-color:#262626}
.footer-grid h3{color:#fff}
.footer-grid .brand{color:#fff}
.service-card{background:#161616;border:1px solid var(--line);border-top:3px solid var(--gold)}
.service-card .number{color:var(--gold)}
.project-card .category{color:var(--gold)}
.feature-list li:before{color:var(--gold)}
.lead{color:#D9DAE2}
.section-head p{color:#D9DAE2}
.contact-form{background:#161616;border:1px solid var(--line)}
input,textarea{border:1px solid #3A3A3A;background:#000;color:#fff}
.image-label{background:var(--gold);color:#000}
.text-link{border-bottom-color:var(--gold)}
.post-card{background:#161616;border:1px solid var(--line)}
.post-card-body h3{color:#fff}
.post-card-body h3 a:hover{color:var(--gold)}
.post-meta{color:var(--gold)}
.post-body blockquote{background:#161616;border-left-color:var(--gold);color:#E5E5E5}
.post-body figcaption{color:#A1A1AA}
.author-box{background:#161616;border-color:var(--line)}
.post-nav a{background:#161616;border-color:var(--line);color:#fff}
.post-nav a:hover{border-color:var(--gold)}
.post-nav small{color:var(--gold)}
.faq-item{background:#161616;border-color:var(--line);border-radius:0}
.faq-item summary{color:#fff}
.nav a.nav-login{border-radius:0}
.disclaimer{color:#A1A1AA}
.form-note{color:#A1A1AA}
@media(max-width:700px){.has-menu .nav{background:#161616;box-shadow:0 10px 20px rgba(0,0,0,.5)}.nav a[aria-current=page]{color:var(--gold)}}
:root{--bg:#000;--card:#161616;--accent:#FF4F00;--accent-ink:#fff}`,
  },
  {
    id: "mono",
    labelEn: "Mono Plain",
    labelFr: "Mono Sobre",
    descriptionEn: "Plain and calm: black, white and grey only, no colour accent.",
    descriptionFr: "Sobre et calme : noir, blanc et gris uniquement, aucun accent coloré.",
    themeColor: "#ffffff",
    swatches: ["#ffffff", "#F6F6F5", "#111111"],
    css: `:root{--ink:#111111;--green:#111111;--cream:#F6F6F5;--white:#fff;--gold:#111111;--muted:#6B6B6B;--line:#E5E5E5}
body{background:var(--cream)}
.site-header{background:#fff}
.brand small{color:#8A8A8A}
.nav a{color:#555555}
.nav a:hover,.nav a[aria-current=page]{color:var(--ink)}
.nav a[aria-current=page]{box-shadow:0 2px var(--gold)}
.language{color:#8A8A8A}
.language button{color:#8A8A8A}
.language button[aria-pressed=true]{color:var(--ink)}
.button{background:#111;border-color:#111;color:#fff}
.button:hover{background:#333}
.button-dark{background:#111;border-color:#111;color:#fff}
.button-dark:hover{background:#333}
.button-outline{border-color:rgba(255,255,255,.55);color:#fff}
.button-outline:hover{background:#fff;color:#111}
.menu-toggle{color:var(--ink)}
.hero{background:linear-gradient(90deg,rgba(17,17,17,.92) 0%,rgba(17,17,17,.72) 48%,rgba(17,17,17,.15) 100%),url('https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=2000&q=80') center/cover}
.hero p{color:#E5E5E5}
.eyebrow{color:#111}
.hero .eyebrow,.cta .eyebrow{color:#fff}
.hero-bottom{background:#111}
.section-dark,.cta,.page-hero{background:#111}
.cta p{color:#A3A3A3}
.page-hero p{color:#D4D4D4}
.site-footer{background:#111;color:#A3A3A3}
.footer-bottom{border-top-color:#262626}
.footer-grid h3{color:#fff}
.service-card{background:#fff;border:1px solid var(--line)}
.service-card .number{color:#111}
.project-card .category{color:#555}
.feature-list li:before{color:#111}
.lead{color:#555}
.contact-form{background:#fff;border:1px solid var(--line)}
input,textarea{border:1px solid #D4D4D4;background:#fff}
.image-label{background:#111;color:#fff}
.text-link{border-bottom-color:#111}
.post-card{background:#fff;border:1px solid var(--line)}
.post-card-body h3 a:hover{color:#111}
.post-meta{color:#555}
.post-body blockquote{background:#fff;border-left-color:#111;color:#333}
.author-box{background:#fff;border-color:var(--line)}
.post-nav a{background:#fff;border-color:var(--line)}
.post-nav a:hover{border-color:#111}
.post-nav small{color:#555}
.faq-item{background:#fff;border-color:var(--line)}
@media(max-width:700px){.has-menu .nav{background:#fff}.nav a[aria-current=page]{color:#111}}
:root{--bg:#fff;--card:#fff;--accent:#111;--accent-ink:#fff}`,
  },
];

export function themeById(id: string): SiteTheme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
