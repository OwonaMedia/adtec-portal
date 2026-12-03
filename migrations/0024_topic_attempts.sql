-- Fehlgeschlagene Längen- und Formatprüfungen dürfen erneut laufen, höchstens dreimal.
-- Bestehende Zeilen starten bei 0, damit ein schon auf error gesetztes Thema wieder drankommt.

alter table content_topics add column attempts integer not null default 0 check (attempts >= 0);
