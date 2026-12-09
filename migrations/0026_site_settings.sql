-- Mandantenweite Einstellungen, z.B. der gewählte Website-Stil (key = 'theme').
-- Jeder Mandant hat seine eigene Datenbank, deshalb braucht es keine Mandanten-Spalte.
-- Kein Seed: Fehlt die Zeile, gilt der Standard aus dem Code (classic).
create table site_settings (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{0,40}$'),
  value text not null,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);
