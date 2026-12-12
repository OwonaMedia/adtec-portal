import test from "node:test";
import assert from "node:assert/strict";
import { parseStop, normalizePhone, commissionXaf, redemptionCommission, discountAmountXaf, discountLabel, csvCell, toCsv, generateTrackingCode, maskPhone, isMonth } from "../lib/codes-core.ts";
import { MATRIX } from "../lib/roles.ts";

test("STOP-Befehle in allen Sprachen, Gross-/Kleinschreibung und Leerzeichen toleriert", () => {
  assert.equal(parseStop("STOP"), "promo");
  assert.equal(parseStop("  stop  "), "promo");
  for (const s of ["STOP ALLE", "stop all", "Stop   Tout", "\u00a0STOP\u00a0ALL"]) assert.equal(parseStop(s), "all", s);
  for (const s of ["stopp", "please stop", "STOP ALLES", "", null]) assert.equal(parseStop(s), null, String(s));
});

test("Telefonnummer nur im internationalen Format", () => {
  assert.equal(normalizePhone("+237 6 00 00 00 01"), "+237600000001");
  assert.equal(normalizePhone("00237600000001"), "+237600000001");
  assert.equal(normalizePhone("600000001"), null);
  assert.equal(normalizePhone("+0123"), null);
});

test("Provision: ohne Satz kein Betrag, sonst gerundet", () => {
  assert.equal(commissionXaf(10000, null), null);
  assert.equal(commissionXaf(10001, 10), 1000);
  assert.equal(commissionXaf(10000, 0), 0);
});

test("Provision der Einloesung: Basis ist der Gewinn (30 %), nicht der Auftragswert; Rundung; fehlender Gewinn = leer", () => {
  assert.equal(redemptionCommission(200000, 30), 60000);
  assert.equal(redemptionCommission(33333, 30), 10000); // 9 999,90 -> 10 000
  assert.equal(redemptionCommission(1, 30), 0); // 0,30 -> 0
  assert.equal(redemptionCommission(0, 30), 0);
  assert.equal(redemptionCommission(null, 30), null, "ohne Gewinn keine Provision, aber kein Fehler");
  assert.equal(redemptionCommission(200000, null), null, "ohne Satz kein Betrag");
});

test("Kundenrabatt: fester Betrag (5000 XAF) hat Vorrang vor dem Prozentsatz", () => {
  assert.equal(discountAmountXaf(200000, 5000, 10), 5000);
  assert.equal(discountAmountXaf(200000, null, 10), 20000);
  assert.equal(discountAmountXaf(200001, null, 10), 20000); // gerundet
  assert.equal(discountAmountXaf(200000, null, null), null);
  assert.equal(discountLabel(5000, 10), "5000 XAF");
  assert.equal(discountLabel(5000, null), "5000 XAF");
  assert.equal(discountLabel(null, 10), "10%");
  assert.equal(discountLabel(null, null), null);
});

test("CSV schuetzt vor Formel-Injektion und maskiert Trennzeichen", () => {
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(toCsv(["a"], [["x"]]), "a\r\nx\r\n");
});

test("Tracking-Code hat Praefix, ohne verwechselbare Zeichen", () => {
  for (let i = 0; i < 50; i++) assert.match(generateTrackingCode("ELC"), /^ELC-[A-HJ-NP-Z2-9]{8}$/);
});

test("Maskierung und Monatsformat", () => {
  assert.equal(maskPhone("+237600000001"), "*********0001");
  assert.ok(isMonth("2026-12") && !isMonth("2026-13"));
});

test("Marketer liest nur Codes, Mitarbeiter bearbeiten nur Codes, nichts vom Bauprojekt", () => {
  for (const r of ["marketer", "staff"]) for (const [m, v] of Object.entries(MATRIX[r])) {
    if (m === "codes") assert.equal(v, r === "staff" ? 2 : 1);
    else if (m === "my") assert.equal(v, r === "staff" ? 2 : 0);
    else if (m !== "overview") assert.equal(v, 0, `${r}/${m}`);
  }
});

test("Kunde sieht nur Übersicht und eigenen Bereich", () => {
  for (const [m, v] of Object.entries(MATRIX.client)) assert.equal(v, m === "overview" || m === "my" ? 1 : 0, `client/${m}`);
});

test("Genehmigungsfrist: 45 Tage ab Einreichung, Befehl PERMIT erkannt", async () => {
  const { permitReviewEnd, parseCmd } = await import("../lib/assistant-core.ts");
  assert.equal(permitReviewEnd("2026-01-10"), "2026-02-24");
  assert.equal(permitReviewEnd("2026-12-20"), "2027-02-03");
  for (const w of ["permit", "PERMIS", "/permit"]) assert.equal(parseCmd(w).t, "permit");
});
