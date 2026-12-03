-- Kundendaten (Bauherren dieses Mandanten). Jede Zeile gehoert genau einem Kundenkonto (users.id, Rolle client).
alter table users add column phone text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$');

create table client_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'on_hold', 'done')),
  progress_percent integer check (progress_percent between 0 and 100),
  note text,
  contact_name text,
  contact_phone text,
  updated_at timestamptz not null default now()
);
create index client_projects_user_idx on client_projects(user_id);

create table client_milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references client_projects(id) on delete cascade,
  title text not null,
  due_date date,
  done_at date
);

-- Angebote und Rechnungen. Zahlungsstatus wird vom Mandanten gepflegt, nicht automatisch aus Mobile Money.
create table client_billing (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('quote', 'invoice')),
  number text not null,
  amount_xaf bigint not null check (amount_xaf >= 0),
  status text not null check (status in ('open', 'accepted', 'declined', 'paid', 'partial', 'overdue')),
  due_date date,
  paid_xaf bigint not null default 0 check (paid_xaf >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, number)
);

create table client_appointments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  place text
);
create index client_appointments_idx on client_appointments(user_id, starts_at);

create table client_docs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('contract', 'plan', 'photo', 'other')),
  title text not null,
  url text not null check (url ~ '^https://'),
  created_at timestamptz not null default now()
);
create index client_docs_idx on client_docs(user_id, created_at desc);
