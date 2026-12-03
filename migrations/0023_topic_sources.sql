-- Themen kommen aus den eigenen Seiten. source manual bleibt Vorrang. Ein geänderter Fingerabdruck macht offene site-Themen stale.

alter table content_topics drop constraint content_topics_status_check;
alter table content_topics add constraint content_topics_status_check
  check (status in ('open', 'generated', 'error', 'stale'));

alter table content_topics add column source text not null default 'manual'
  check (source in ('manual', 'site'));
alter table content_topics add column source_key text;

create index content_topics_open_idx on content_topics (status, source, created_at);

create table topic_sources (
  source_key text primary key,
  content_hash text not null,
  extracted_at timestamptz not null default now()
);
