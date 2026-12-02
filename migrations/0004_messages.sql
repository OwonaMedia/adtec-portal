-- Interne Nachrichten: Kanäle (alle / je Rolle), Direktnachrichten und Kommentare an Aufgaben und Genehmigungen.
create table messages (
  id uuid primary key default gen_random_uuid(),
  channel text not null,                       -- 'all', 'role:<rolle>' oder 'dm'
  to_user uuid references users(id) on delete cascade,  -- nur bei 'dm'
  author_id uuid references users(id) on delete set null,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index messages_channel_idx on messages(channel, created_at desc);
create index messages_dm_idx on messages(to_user, created_at desc);

create table comments (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('task','permit')),
  ref_id uuid not null,
  author_id uuid references users(id) on delete set null,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index comments_ref_idx on comments(kind, ref_id, created_at);
