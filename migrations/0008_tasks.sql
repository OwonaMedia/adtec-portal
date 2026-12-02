-- Aufgabenverwaltung: Zuweisung an Personen, Prioritaet, Erledigt-Vermerk, Checkliste, Verlauf.
alter table tasks add column assignee_user uuid references users(id) on delete set null;
alter table tasks add column priority text not null default 'normal' check (priority in ('low','normal','high'));
alter table tasks add column completed_at timestamptz;
alter table tasks add column completed_by uuid references users(id) on delete set null;
update tasks set completed_at = updated_at where status = 'done';

create table task_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  pos serial,
  text text not null check (length(text) between 1 and 200),
  done boolean not null default false,
  done_by uuid references users(id) on delete set null,
  done_at timestamptz
);
create index task_items_task_idx on task_items(task_id, pos);

create table task_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  kind text not null,
  arg text,
  created_at timestamptz not null default now()
);
create index task_events_task_idx on task_events(task_id, created_at);
