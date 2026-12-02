export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <style>{`
        .sk { background: linear-gradient(90deg, var(--line) 25%, transparent 50%, var(--line) 75%); background-size: 200% 100%;
          border-radius: 8px; animation: lwsk 1.2s linear infinite; }
        @keyframes lwsk { to { background-position: -200% 0; } }
        @media (prefers-reduced-motion: reduce) { .sk { animation: none; } }
      `}</style>
      <div className="sk" style={{ height: 28, width: "45%", margin: "22px 0 12px" }} />
      <div className="sk" style={{ height: 76, margin: "10px 0" }} />
      <div className="sk" style={{ height: 76, margin: "10px 0" }} />
      <div className="sk" style={{ height: 76, margin: "10px 0" }} />
    </div>
  );
}
