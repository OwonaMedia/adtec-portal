-- Chat-Assistent (Telegram/Messenger): Wissensbasis, Legitimation per Kundennummer + Einmalcode aus dem Dashboard, Uebergabe an Mitarbeiter.
create sequence customer_no_seq start 1000;
alter table users add column customer_no text unique default ('ELC-' || lpad(nextval('customer_no_seq')::text, 6, '0'));

create table knowledge (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('faq', 'product', 'service')),
  lang text not null check (lang in ('en', 'fr')),
  title text not null,
  keywords text not null default '',      -- Leerzeichen-getrennt
  body text not null check (length(body) between 1 and 1500),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Einmalcode, im eingeloggten Dashboard erzeugt; nur der Hash wird gespeichert.
create table link_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index link_codes_user_idx on link_codes(user_id, created_at);

create table chat_links (
  channel text not null check (channel in ('telegram', 'messenger')),
  chat_id text not null,
  user_id uuid not null references users(id) on delete cascade,
  linked_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (channel, chat_id)
);

create table chat_attempts (
  id bigserial primary key,
  channel text not null,
  chat_id text not null,
  customer_no text,
  created_at timestamptz not null default now()
);
create index chat_attempts_idx on chat_attempts(channel, chat_id, created_at);
create index chat_attempts_cust_idx on chat_attempts(customer_no, created_at);

-- Anliegen, die der Bot nicht beantwortet. Frage nur nach ausdruecklicher Weitergabe-Bestaetigung des Nutzers.
create table handoffs (
  id uuid primary key default gen_random_uuid(),
  channel text not null,
  chat_id text not null,
  user_id uuid references users(id) on delete set null,
  question text not null check (length(question) <= 1000),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index handoffs_open_idx on handoffs(status, created_at);

-- Wartende Rueckfrage "Soll ich weiterleiten?" (je Chat eine, 15 Minuten gueltig).
create table chat_pending (
  channel text not null,
  chat_id text not null,
  question text not null,
  created_at timestamptz not null default now(),
  primary key (channel, chat_id)
);
