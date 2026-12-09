-- Vom Owner geänderte Texte und Bilder der öffentlichen Seiten.
-- Die Originale bleiben in tenants/<id>/public/. Eine Zeile hier überschreibt nur einen Platz
-- (Text oder Bild) beim Ausliefern. Löschen der Zeile stellt das Original wieder her.
create table site_content (
  page text not null check (page ~ '^[a-z][a-z0-9-]{0,40}$'),
  slot text not null check (slot ~ '^[a-z]_[0-9a-z]{3,16}$'),
  -- Text: 'en' oder 'fr'. Bild: 'all' (Bild und optional Alternativtext).
  lang text not null check (lang in ('en', 'fr', 'all')),
  value text check (value is null or char_length(value) <= 2000),
  media_id uuid references media_assets(id) on delete set null,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (page, slot, lang)
);
