-- Frei hinzugefügte Abschnitte (Module) der öffentlichen Seiten, vom Owner im
-- Website-Editor unter /site angelegt. Anders als site_content (Plätze im Original)
-- sind Module eigene Abschnitte: Sie werden beim Ausliefern in der gewählten
-- Reihenfolge ans Ende des Seiteninhalts gesetzt (vor die Fusszeile).
-- Expand-only: neue Tabelle, keine bestehende Tabelle wird geändert.
-- Ohne Zeilen in dieser Tabelle sehen die Seiten aus wie bisher.
create table site_blocks (
  id uuid primary key default gen_random_uuid(),
  page text not null check (page ~ '^[a-z][a-z0-9-]{0,40}$'),
  position int not null default 0,
  type text not null check (type in ('text', 'image_text', 'image')),
  visible boolean not null default true,
  title_en text check (title_en is null or char_length(title_en) <= 300),
  title_fr text check (title_fr is null or char_length(title_fr) <= 300),
  body_en text check (body_en is null or char_length(body_en) <= 4000),
  body_fr text check (body_fr is null or char_length(body_fr) <= 4000),
  media_id uuid references media_assets(id) on delete set null,
  alt text check (alt is null or char_length(alt) <= 300),
  updated_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index site_blocks_page_position on site_blocks (page, position);
