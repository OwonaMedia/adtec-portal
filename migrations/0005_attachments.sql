-- Dateianhänge (PDF, DOCX, JPG, PNG) liegen als bytea in der Datenbank.
alter table documents alter column url drop not null;

create table attachments (
  id uuid primary key default gen_random_uuid(),
  kind text not null,                 -- task, permit, risk, diary, document, comment, message
  owner_id uuid not null,
  name text not null,
  mime text not null,
  size int not null,
  data bytea not null,
  uploaded_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index attachments_owner_idx on attachments(kind, owner_id);

-- Wird ein Eintrag gelöscht, verschwinden auch seine Anhänge.
create function delete_attachments() returns trigger language plpgsql as $$
begin
  delete from attachments where owner_id = old.id;
  return old;
end $$;
create trigger tasks_att after delete on tasks for each row execute function delete_attachments();
create trigger permits_att after delete on permits for each row execute function delete_attachments();
create trigger risks_att after delete on risks for each row execute function delete_attachments();
create trigger diary_att after delete on diary for each row execute function delete_attachments();
create trigger documents_att after delete on documents for each row execute function delete_attachments();
create trigger comments_att after delete on comments for each row execute function delete_attachments();
create trigger messages_att after delete on messages for each row execute function delete_attachments();
