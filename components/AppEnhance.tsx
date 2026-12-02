"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

const CSS = `
#navbar { position: fixed; top: 0; left: 0; height: 3px; width: 0; background: var(--accent); z-index: 200; opacity: 0;
  transition: width .6s ease-out, opacity .25s; pointer-events: none; }
#navbar.on { opacity: 1; width: 80%; }
#navbar.done { opacity: 0; width: 100%; transition: width .2s, opacity .3s .15s; }
button.busy, .btn.busy { opacity: .6; pointer-events: none; position: relative; }
button.busy::after { content: ""; display: inline-block; width: .8em; height: .8em; margin-left: 8px; vertical-align: -1px;
  border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: lwspin .7s linear infinite; }
@keyframes lwspin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { #navbar, button.busy::after { animation: none; transition: none; } }
`;

// App-Gefuehl: Fortschrittsbalken beim Seitenwechsel, "beschaeftigt"-Zustand bei Formularen,
// kein versehentliches Doppelsenden.
export default function AppEnhance() {
  const path = usePathname();
  const [state, setState] = useState<"idle" | "on" | "done">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const start = (maxMs: number) => {
    if (timer.current) clearTimeout(timer.current);
    setState("on");
    timer.current = setTimeout(() => setState("done"), maxMs);
  };

  // Seitenwechsel abgeschlossen
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    setState((s) => (s === "on" ? "done" : s));
    const r = setTimeout(() => setState("idle"), 600);
    return () => clearTimeout(r);
  }, [path]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href") ?? "";
      if (!href.startsWith("/") || href.startsWith("//")) return;
      const samePath = href.split("?")[0] === window.location.pathname;
      start(samePath ? 900 : 8000);
    };
    const onSubmit = (e: SubmitEvent) => {
      const btn = e.submitter as HTMLButtonElement | null;
      start(10000);
      if (btn && !btn.classList.contains("busy")) {
        // Erst nach dem Absenden markieren, damit name/value des Buttons mitgesendet werden.
        setTimeout(() => btn.classList.add("busy"), 0);
        setTimeout(() => btn.classList.remove("busy"), 12000);
      }
    };
    const onShow = () => { setState("idle"); document.querySelectorAll("button.busy").forEach((b) => b.classList.remove("busy")); };
    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("pageshow", onShow);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  return (
    <>
      <style>{CSS}</style>
      <div id="navbar" className={state === "idle" ? "" : state} aria-hidden="true" />
    </>
  );
}
