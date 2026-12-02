create extension if not exists pgcrypto;

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  password_hash text not null,
  role text not null,
  lang text not null default 'fr' check (lang in ('fr','en')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index sessions_user_idx on sessions(user_id);

-- Einladungen: Klartext-Token wird nie gespeichert, nur der SHA-256-Hash.
create table invitations (
  id uuid primary key default gen_random_uuid(),
  role text not null,
  label text,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references users(id) on delete set null,
  revoked_at timestamptz,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  count integer not null default 0
);

create table audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid references users(id) on delete set null,
  action text not null,
  detail text
);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  area text not null default 'site',
  title text not null,
  description text,
  status text not null default 'open' check (status in ('open','doing','done','blocked')),
  assignee_role text,
  due_date date,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table permits (
  id uuid primary key default gen_random_uuid(),
  pos serial,
  name text not null,
  authority text,
  status text not null default 'todo' check (status in ('todo','submitted','approved','rejected')),
  note text,
  due_date date,
  updated_at timestamptz not null default now()
);

create table budget_items (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  description text not null,
  amount_xaf numeric(18,0) not null default 0 check (amount_xaf >= 0),
  kind text not null default 'estimate' check (kind in ('estimate','quote','actual')),
  note text,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table risks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  severity text not null default 'medium' check (severity in ('low','medium','high')),
  status text not null default 'open' check (status in ('open','mitigated','closed')),
  owner_role text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table diary (
  id uuid primary key default gen_random_uuid(),
  entry_date date not null default current_date,
  weather text,
  body text not null,
  author_id uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  kind text not null default 'other',
  url text not null,
  version text,
  note text,
  uploaded_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
