-- Blog und Social pro Mandantendatenbank. Zugangsdaten bleiben Umgebungsvariablen, nicht Spalten.
-- social_queue ist die Sicht auf Beiträge, die noch auf das Tor oder den Versand warten.

create table blog_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_en text not null,
  name_fr text not null,
  created_at timestamptz not null default now()
);

create table content_topics (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  brief text,
  category_slug text,
  status text not null default 'open' check (status in ('open', 'generated', 'error')),
  note text,
  created_at timestamptz not null default now()
);

create table media_assets (
  id uuid primary key default gen_random_uuid(),
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  bytes bytea not null,
  created_at timestamptz not null default now(),
  check (octet_length(bytes) between 32 and 4000000)
);

create table blog_posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  lang text not null check (lang in ('en', 'fr')),
  title text not null,
  excerpt text,
  body_md text not null default '',
  body_html text not null default '',
  cover_image_url text,
  category_id uuid references blog_categories(id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  seo_title text,
  seo_description text,
  ai_generated boolean not null default false,
  gate_result jsonb,
  author_name text not null check (length(trim(author_name)) > 0),
  author_url text,
  author_role text,
  topic_id uuid references content_topics(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (slug, lang)
);

create index blog_posts_published_idx on blog_posts (status, published_at desc);

create table social_accounts (
  id uuid primary key default gen_random_uuid(),
  platform text not null unique check (platform in ('facebook', 'instagram', 'youtube', 'linkedin', 'tiktok', 'pinterest')),
  handle text,
  external_id text,
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table social_posts (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('facebook', 'instagram', 'youtube', 'linkedin', 'tiktok', 'pinterest')),
  lang text not null check (lang in ('en', 'fr')),
  caption text not null,
  media_url text,
  status text not null default 'queued' check (status in ('queued', 'gated', 'published', 'failed', 'rejected', 'blocked')),
  gate_result jsonb,
  external_id text,
  scheduled_at timestamptz,
  published_at timestamptz,
  error text,
  author_name text not null check (length(trim(author_name)) > 0),
  author_url text,
  author_role text,
  blog_post_id uuid references blog_posts(id) on delete set null,
  topic_id uuid references content_topics(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index social_posts_queue_idx on social_posts (status, scheduled_at);

create view social_queue as
  select id, platform, lang, status, scheduled_at, created_at, author_name
  from social_posts
  where status in ('queued', 'gated');
