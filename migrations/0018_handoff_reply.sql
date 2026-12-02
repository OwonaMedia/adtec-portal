-- Antwort des Personals auf eine Chat-Weiterleitung; Zustellung durch den Versand-Job.
alter table handoffs add column answer text check (answer is null or length(answer) between 1 and 1000),
  add column answered_by uuid references users(id), add column answered_at timestamptz,
  add column delivery text check (delivery in ('sent', 'blocked'));
