-- Gelesen-Markierung: bis wann hat jemand einen Kanal oder eine Direktunterhaltung gesehen?
create table message_reads (
  user_id uuid not null references users(id) on delete cascade,
  scope text not null,            -- 'all', 'role:<rolle>' oder 'dm:<anderer Nutzer>'
  seen_at timestamptz not null default now(),
  primary key (user_id, scope)
);
