-- Getrennte Einwilligung fuer Werbung (Zweck B) und Nachweis fuer Foto-/Namens-Einwilligungen (Zweck C/D). Uebermittlung (E) wartet auf geprueften Text.
alter table consent_events drop constraint consent_events_kind_check;
alter table consent_events add constraint consent_events_kind_check check (kind in ('opt_in', 'opt_in_promo', 'opt_out_promo', 'opt_out_all'));
alter table messaging_starts add column consent_promo boolean not null default false;

-- Anhaengend: Erteilung und Widerruf sind eigene Zeilen. Aktueller Stand = neueste Zeile je Kunde, Zweck und Umfang.
create table media_consents (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  purpose text not null check (purpose in ('photo', 'name')),
  action text not null check (action in ('given', 'withdrawn')),
  scope text not null check (length(scope) between 1 and 300),       -- betroffene Fotos/Projekt
  channels text check (channels is null or length(channels) <= 200),
  valid_until date,
  text_version text not null,
  evidence_ref text not null check (length(evidence_ref) between 1 and 200),  -- Verweis auf Nachweis im geschuetzten System
  recorded_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create index media_consents_user_idx on media_consents(user_id, id);
create trigger media_consents_append_only before update or delete on media_consents
  for each row execute function forbid_change();
