"use client";

// Button mit Bestätigungsdialog für riskante Aktionen (Löschen, Widerruf).
export default function ConfirmButton({
  children, message, className,
}: { children: React.ReactNode; message: string; className?: string }) {
  return (
    <button
      className={className}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}
