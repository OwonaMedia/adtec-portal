-- Hashtag-Herkunft je Social-Post: der Live-Lookup (lib/hashtag-lookup.ts)
-- schreibt beim Blog-Lauf {tags, source, reason} hierher, damit je Post
-- belegt ist, ob seine Hashtags live (youtube), aus dem Cache oder aus
-- der statischen Liste kamen - und warum. Expand-only: neue, nullable
-- Spalte, keine bestehende Spalte/Zeile wird geaendert. Ohne Lookup
-- (Altbestand, andere Pfade) bleibt die Spalte NULL = "nicht erhoben".
alter table social_posts add column hashtag_meta jsonb;
