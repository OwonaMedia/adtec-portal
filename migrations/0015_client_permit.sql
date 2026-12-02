-- Baugenehmigung je Kunde, vom Personal gepflegt. Fristen und Unterlagenliste stammen aus einem ungeprueften Text und sind nur Orientierung.
create table client_permits (
  user_id uuid primary key references users(id) on delete cascade,
  responsible text not null default 'open' check (responsible in ('open', 'el', 'client')),
  status text not null default 'not_started' check (status in ('not_started', 'preparing', 'submitted', 'notice_posted', 'in_review', 'approved', 'refused')),
  submitted_on date,
  receipt_ref text,
  approved_on date,
  note text check (note is null or length(note) <= 1000),
  updated_at timestamptz not null default now()
);

create table client_permit_items (
  user_id uuid not null references users(id) on delete cascade,
  item text not null check (item in ('application', 'urban_cert', 'ownership', 'bill_of_works', 'site_plan', 'execution_plans', 'drainage_plan', 'structural_calc', 'eia')),
  state text not null default 'missing' check (state in ('missing', 'ready', 'submitted', 'not_needed')),
  primary key (user_id, item)
);
