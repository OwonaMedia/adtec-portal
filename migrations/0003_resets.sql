-- Passwort-Zurücksetzen: einmaliger Link je Konto, nur der Hash wird gespeichert.
create table password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index password_resets_user_idx on password_resets(user_id);
