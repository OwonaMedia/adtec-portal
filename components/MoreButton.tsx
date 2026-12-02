"use client";

export default function MoreButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      className="tab"
      onClick={() => {
        const d = document.querySelector<HTMLDetailsElement>("details.menu");
        if (d) d.open = !d.open;
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
    >
      <span aria-hidden="true">&#9776;</span>
      <small>{label}</small>
    </button>
  );
}
