-- Provision auf Gewinn-Basis + fester Kundenrabatt (Soll-Konditionen Firmin, 11.12.2026).
-- campaigns.discount_xaf: fester Rabattbetrag in XAF je Code (Soll: 5000), null = kein Festbetrag.
--   Der Festbetrag hat im Ausweis Vorrang vor discount_percent; der Prozentsatz bleibt als Alternative bestehen.
-- redemptions.profit_xaf: Gewinn der Bestellung in XAF, bei der Einloesung erfasst. Die Provision betraegt
--   commission_percent % dieses Gewinns, NICHT des Auftragswerts. Satz, Gewinn-Basis und Betrag stehen als
--   Snapshot in der Einloesung; ohne erfassten Gewinn bleibt commission_xaf leer (nicht berechenbar, kein Fehler).
-- Expand-only: keine bestehende Spalte wird geaendert oder entfernt; Altzeilen behalten profit_xaf = null.
alter table campaigns add column discount_xaf bigint check (discount_xaf > 0);
alter table redemptions add column profit_xaf bigint check (profit_xaf >= 0);
