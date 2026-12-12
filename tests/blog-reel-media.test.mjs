import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");

// Fehler 1 (12.12.): Reels spielten im Blog nicht ab. Die Blog-CSP aus der
// Middleware hatte kein media-src, also galt default-src 'self' – die
// Reel-MP4s liegen aber auf owonamedia.de (TR_PUBLIC_BASE_URL der
// tenant-reels) und wurden vom Browser blockiert.
test("Blog-CSP erlaubt Reel-Videos von owonamedia.de (media-src)", () => {
  const mw = read("middleware.ts");
  assert.match(mw, /"media-src 'self' https:\/\/owonamedia\.de"/, "media-src mit owonamedia.de fehlt");
});

test("Blog-CSP sonst unverändert streng (Nonce/strict-dynamic, img-src ohne owonamedia.de)", () => {
  const mw = read("middleware.ts");
  assert.match(mw, /script-src 'self' 'nonce-\$\{nonce\}' 'strict-dynamic'/, "script-src muss Nonce + strict-dynamic behalten");
  assert.equal(mw.includes("script-src 'self' 'unsafe-inline'"), false, "kein unsafe-inline in der Blog-script-src");
  // Cover/Poster kommen von 'self' (/media/…); die Reel-.cover.jpg auf
  // owonamedia.de wird nirgends als <img>/poster eingebunden – img-src
  // bleibt darum unverändert.
  assert.match(mw, /"img-src 'self' data: https:\/\/images\.unsplash\.com"/, "img-src unverändert");
});

// Fehler 2 (Vorgabe Firmin): Immer nur das Reel abbilden; das Bild nur,
// wenn kein Reel verfügbar ist. Die Artikelseite zeigte beides zugleich.
test("Artikelseite: Mit videoUrl nur das Video (Cover als poster), ohne nur das Bild", () => {
  const page = read("app/blog/[slug]/page.tsx");
  assert.match(page, /<video className="cover"[^>]*poster=\{post\.coverImageUrl \?\? undefined\}/, "Video mit Cover-poster fehlt");
  // Das <img> darf nur der Else-Zweig der videoUrl-Verzweigung sein …
  assert.match(page, /: post\.coverImageUrl \? <p><img className="cover"/, "Bild muss Else-Zweig des Videos sein");
  // … und nicht mehr als eigene, unabhängige Zeile daneben stehen.
  assert.equal(page.includes("{post.coverImageUrl ? <p><img"), false, "Bild wird zusätzlich zum Video gerendert");
  assert.equal((page.match(/<img className="cover"/g) ?? []).length, 1, "genau ein img.cover im Code");
  assert.equal((page.match(/<video className="cover"/g) ?? []).length, 1, "genau ein video.cover im Code");
});

test("Blog-Liste: Karte zeigt exklusiv Video oder Bild (Stand PR #36, Rückfallschutz)", () => {
  const page = read("app/blog/page.tsx");
  assert.match(page, /<video className="post-card-image"[^>]*poster=\{post\.coverImageUrl \?\? undefined\}/, "Listen-Video mit poster fehlt");
  assert.match(page, /: post\.coverImageUrl \? \(/, "Bild muss Else-Zweig des Videos sein");
  assert.equal((page.match(/<img /g) ?? []).length, 1, "genau ein img in der Karte");
});
