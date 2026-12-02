"use client";

import { useEffect, useId, useRef, useState } from "react";

const CSS = `
.info { position: relative; display: inline-block; vertical-align: middle; }
.info > button { width: 22px; height: 22px; min-height: 0; padding: 0; border-radius: 50%; border: 1.5px solid var(--accent);
  background: transparent; color: var(--accent); font: italic 700 13px/1 Georgia, serif; cursor: pointer; margin-left: 6px; }
.info > button:hover, .info > button[aria-expanded="true"] { background: var(--accent); color: var(--accent-ink); }
.info .pop { position: absolute; z-index: 80; top: 30px; left: -8px; width: min(340px, 86vw); padding: 12px 14px;
  background: var(--card); color: var(--fg, inherit); border: 1px solid var(--line); border-radius: 10px;
  box-shadow: 0 8px 28px rgba(0,0,0,.22); font-size: .9rem; font-style: normal; font-weight: 400; text-align: left; }
.info .pop strong { display: block; margin-bottom: 4px; }
.info .pop ul { margin: 6px 0 0; padding-left: 18px; }
.info .pop .x { position: absolute; top: 4px; right: 6px; width: 24px; height: 24px; border: 0; background: transparent; color: var(--muted); font-size: 18px; cursor: pointer; margin: 0; border-radius: 4px; }
@media (max-width: 560px) { .info { position: static; } .info .pop { position: fixed; left: 12px; right: 12px; top: 70px; width: auto; } }
`;

export default function Info({ title, body, tips, label, close }: { title: string; body: string; tips?: string[]; label: string; close: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down);
    document.addEventListener("touchstart", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("touchstart", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <span className="info" ref={ref}>
      <style>{CSS}</style>
      <button type="button" aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>i</button>
      {open && (
        <div className="pop" id={id} role="dialog" aria-label={title}>
          <button type="button" className="x" aria-label={close} onClick={() => setOpen(false)}>×</button>
          <strong>{title}</strong>
          <span>{body}</span>
          {tips && tips.length > 0 && <ul>{tips.map((t, i) => <li key={i}>{t}</li>)}</ul>}
        </div>
      )}
    </span>
  );
}
