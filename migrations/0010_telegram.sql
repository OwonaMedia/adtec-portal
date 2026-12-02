-- Telegram (Standard) und Facebook Messenger als Kanaele. WhatsApp bleibt als spaetere Option.
alter table leads add column telegram_chat_id bigint, add column messenger_psid text;
create index leads_tg_chat_idx on leads(telegram_chat_id);
create index leads_fb_psid_idx on leads(messenger_psid);

alter table outbox
  add column channel text not null default 'whatsapp' check (channel in ('whatsapp', 'telegram', 'messenger')),
  add column chat_id text,
  add column sent_at timestamptz;
create index outbox_queue_idx on outbox(channel, status);

-- Einwilligung auf der Webseite -> Start-Link in den Chat. Nur der Hash des Tokens wird gespeichert.
create table messaging_starts (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id),
  channel text not null check (channel in ('telegram', 'messenger')),
  token_hash text not null unique,
  text_version text not null,
  lang text not null default 'en' check (lang in ('en', 'fr')),
  consent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  chat_id text,
  used_at timestamptz
);
