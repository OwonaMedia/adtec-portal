-- Reels liegen in der Mandantendatenbank. Rendern und Veröffentlichen macht der Worker, nicht diese Datenbank.
-- voice_mode clone_salomon nur für Salomon Owona auf Englisch. Jeder andere Fall ist generic_tts.

create table reels (
  id uuid primary key default gen_random_uuid(),
  blog_post_id uuid references blog_posts(id) on delete set null,
  lang text not null check (lang in ('en', 'fr')),
  author_name text not null check (length(trim(author_name)) > 0),
  author_url text,
  author_role text,
  voice_mode text not null check (
    voice_mode = 'generic_tts'
    or (voice_mode = 'clone_salomon' and lang = 'en' and author_name = 'Salomon Owona')
  ),
  script text not null check (char_length(script) between 1 and 160),
  scene_plan jsonb not null,
  captions jsonb not null,
  gate_result jsonb,
  status text not null default 'planned' check (status in (
    'planned', 'claimed', 'rendered', 'gated', 'published', 'failed', 'rejected', 'blocked'
  )),
  video_url text,
  cover_url text,
  duration_s integer,
  external_ids jsonb not null default '{}'::jsonb,
  error text,
  scheduled_at timestamptz,
  claimed_at timestamptz,
  lease_until timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (video_url is null or video_url like 'https://%'),
  check (cover_url is null or cover_url like 'https://%'),
  check (duration_s is null or duration_s between 1 and 180)
);

create unique index reels_blog_post_idx on reels (blog_post_id) where blog_post_id is not null;
create index reels_claim_idx on reels (status, scheduled_at);
