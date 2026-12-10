-- Firmin 10.12.2026: Sprache ca. 50 % des Videos. Der gesprochene Text darf laenger sein (bis 600 Zeichen).
-- Der Worker kuerzt ihn vor der Sprachsynthese auf die Ziel-Sprechdauer. Bestehende Zeilen bleiben unveraendert.
alter table reels drop constraint if exists reels_script_check;
alter table reels add constraint reels_script_check check (char_length(script) between 1 and 600);
