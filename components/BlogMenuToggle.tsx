"use client";

import { useEffect } from "react";

// Menü-Schalter der Website – nur die Menü-Zeilen aus dem statischen
// script.js (tenants/*/public/assets/js/script.js). Das ganze script.js
// läuft auf /blog bewusst nicht: Es würde die Sprache per localStorage
// umschalten und dabei gegen die serverseitige ?lang=-Umschaltung
// (applyLanguage, extractSiteChrome) arbeiten – auf /blog steht der
// Sprachumschalter als Anker, nicht als Button, und data-fr-Texte würden
// beim Zurückschalten verfälscht. Ausserdem braucht script.js kein
// Inline-Skript.
// Diese Komponente ist ein Next.js-Chunk: Die Nonce aus x-nonce
// (Middleware, PR #22) gilt dafür automatisch, die CSP bleibt unverändert.
// Ohne JavaScript bleibt die Nav wie bisher als offene Liste stehen
// (kein Schaden, nur kein Hamburger); mit JavaScript klappt sie wie auf
// der statischen Site ein und aus.
export default function BlogMenuToggle() {
  useEffect(() => {
    const toggle = document.querySelector(".menu-toggle");
    const nav = document.querySelector(".nav");
    if (!toggle || !nav) return;
    document.documentElement.classList.add("has-menu");
    const onClick = () => {
      const open = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(open));
      nav.classList.toggle("is-open", open);
    };
    toggle.addEventListener("click", onClick);
    return () => {
      toggle.removeEventListener("click", onClick);
      document.documentElement.classList.remove("has-menu");
    };
  }, []);
  return null;
}
