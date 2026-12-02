-- Codesystem: Kampagnen, Leads mit Einwilligung, Nummernbestaetigung, Tracking-Codes, Einloesungen.
-- Nachweis-Tabellen (consent_events, redemptions, redemption_reversals, code_audit) sind nur anhaengend:
-- UPDATE und DELETE werden per Trigger abgelehnt. Stornos sind eigene Eintraege.

create table campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  prefix text not null unique check (prefix ~ '^[A-Z0-9]{2,8}$'),
  discount_percent numeric(5,2) check (discount_percent between 0 and 100),   -- null = noch nicht festgelegt
  commission_percent numeric(5,2) check (commission_percent between 0 and 100), -- null = noch nicht festgelegt
  valid_days integer not null default 30 check (valid_days between 1 and 365),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table leads (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (campaign_id, phone)
);

create table phone_verifications (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id),
  session_hash text not null unique,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index phone_verifications_lead_idx on phone_verifications(lead_id, created_at);

create table codes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id),
  lead_id uuid not null references leads(id),
  code text not null unique,
  status text not null default 'active' check (status in ('active', 'revoked')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (campaign_id, lead_id)
);

-- Einwilligungen und Widerrufe je Telefonnummer, nur anhaengend.
create table consent_events (
  id bigserial primary key,
  phone text not null,
  kind text not null check (kind in ('opt_in', 'opt_out_promo', 'opt_out_all')),
  channel text not null,                 -- web, whatsapp, email, manual
  text_version text,
  campaign_id uuid references campaigns(id),
  message_id text,                       -- Ereignis- bzw. Nachrichten-ID
  created_at timestamptz not null default now()
);
create index consent_events_phone_idx on consent_events(phone, id);

create table processed_messages (
  message_id text primary key,
  created_at timestamptz not null default now()
);

create table redemptions (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references codes(id),
  channel text not null check (channel in ('online', 'local')),
  order_ref text not null,
  order_value_xaf bigint not null check (order_value_xaf > 0),
  commission_percent numeric(5,2),       -- Stand zum Zeitpunkt der Einloesung
  commission_xaf bigint,                 -- null = Satz nicht festgelegt
  recorded_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (channel, order_ref)
);

create table redemption_reversals (
  id uuid primary key default gen_random_uuid(),
  redemption_id uuid not null unique references redemptions(id),
  reason text not null check (length(reason) >= 3),
  reversed_by uuid references users(id),
  created_at timestamptz not null default now()
);

-- Nachrichten-Warteschlange. Im Testmodus wird nichts gesendet; STOP storniert wartende Nachrichten.
create table outbox (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  kind text not null check (kind in ('verification', 'tracking_code', 'redemption_notice', 'promo')),
  body text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'cancelled')),
  created_at timestamptz not null default now()
);
create index outbox_phone_idx on outbox(phone, status);

create table code_audit (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  subject text,
  detail jsonb
);

create function forbid_change() returns trigger language plpgsql as $$
begin
  raise exception '% ist nur anhaengend (% nicht erlaubt)', tg_table_name, tg_op;
end $$;

create trigger consent_events_append_only before update or delete on consent_events
  for each row execute function forbid_change();
create trigger redemptions_append_only before update or delete on redemptions
  for each row execute function forbid_change();
create trigger redemption_reversals_append_only before update or delete on redemption_reversals
  for each row execute function forbid_change();
create trigger code_audit_append_only before update or delete on code_audit
  for each row execute function forbid_change();
