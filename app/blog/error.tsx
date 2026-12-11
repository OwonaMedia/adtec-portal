"use client";

import { useEffect } from "react";

// Error-Boundary für den Blog-Bereich: fängt Fehler im Blog-Segment ab,
// die das try/catch in page.tsx nicht erreichen (z. B. Fehler beim Rendern
// oder ein abgebrochener RSC-Stream). Rendert eine sichtbare Fehlerseite
// im Portal-Design (globals.css: .card/.error/.btn, Light + Dark lesbar),
// statt der schwarzen Next-Standardseite.
//
// Bewusst ohne BlogChrome: Eine Client-Component darf keine Server-Component
// importieren. Root-Layout (<main>, Impressum-Footer) und globals.css
// greifen weiterhin. Kein Fehlertext, kein Stacktrace an Besucher –
// DB-Fehler können Zugangsdaten enthalten.
export default function BlogError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("blog segment error");
  }, []);

  return (
    <div className="card">
      <h1>Blog</h1>
      <p className="error">The blog is temporarily unavailable.</p>
      <p>The articles could not be loaded. Please try again in a moment.</p>
      <p className="error">Le blog est temporairement indisponible.</p>
      <p>Les articles n&apos;ont pas pu être chargés. Veuillez réessayer dans un moment.</p>
      <p>
        <button type="button" onClick={() => reset()}>Try again / Réessayer</button>{" "}
        <a href="/blog">Blog</a> · <a href="/">Home / Accueil</a>
      </p>
    </div>
  );
}
