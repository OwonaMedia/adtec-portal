-- Blog-CMS (Owner unter /site/blog): Beiträge archivieren und ein passendes
-- Angebot (Leistung von der Services-Seite) zwischen den Absätzen einbetten.
-- Archivieren ist ein Status, kein Löschen: 'archived' zeigt den Beitrag
-- weder in der Liste noch im Artikel, lässt sich aber wiederherstellen.
alter table blog_posts drop constraint if exists blog_posts_status_check;
alter table blog_posts add constraint blog_posts_status_check
  check (status in ('draft', 'published', 'archived'));

-- Slug der gewählten Leistung aus services.html (z.B. 'house-construction'),
-- leer wenn kein Angebot eingebettet ist. Die Namen je Sprache kommen beim
-- Ausliefern aus der Services-Seite des Mandanten, nicht aus der Datenbank.
alter table blog_posts add column if not exists service_slug text;
