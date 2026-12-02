import test from "node:test";
import assert from "node:assert/strict";
import { MATRIX, ROLE_KEYS, MODULE_KEYS, INVITABLE, levelFor } from "../lib/roles.ts";
import { hashPassword, verifyPassword, sha256, newToken } from "../lib/crypto.ts";
import { translator } from "../lib/i18n.ts";

test("Jede Rolle hat für jedes Modul einen Wert 0, 1 oder 2", () => {
  for (const r of ROLE_KEYS) for (const m of MODULE_KEYS) assert.ok([0, 1, 2].includes(MATRIX[r][m]), `${r}/${m}`);
});

test("Nur der Besitzer verwaltet das Team, und Besitzer ist nicht einladbar", () => {
  for (const r of ROLE_KEYS) assert.equal(levelFor(r, "team") === 2, r === "owner");
  assert.ok(!INVITABLE.includes("owner"));
});

test("Unbekannte Rolle hat keinen Zugriff", () => {
  assert.equal(levelFor("hacker", "overview"), 0);
});

test("Gewerke sehen weder Budget noch Risiken noch Genehmigungen", () => {
  assert.equal(MATRIX.contractor.budget, 0);
  assert.equal(MATRIX.contractor.risks, 0);
  assert.equal(MATRIX.contractor.permits, 0);
});

test("Familie sieht kein Budget und bearbeitet nichts", () => {
  assert.equal(MATRIX.family.budget, 0);
  for (const m of MODULE_KEYS) assert.ok(MATRIX.family[m] <= 1);
});

test("Passwort-Hash: richtig und falsch, Salz unterscheidet", () => {
  const h = hashPassword("ein-langes-passwort-123");
  assert.ok(verifyPassword("ein-langes-passwort-123", h));
  assert.ok(!verifyPassword("falsch", h));
  assert.notEqual(h, hashPassword("ein-langes-passwort-123"));
  assert.ok(!verifyPassword("irgendwas", null));
});

test("Einladungs-Token: 256 Bit, einzigartig, Hash ist nicht der Klartext", () => {
  const a = newToken();
  const b = newToken();
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, b);
  assert.notEqual(sha256(a), a);
  assert.equal(sha256(a), sha256(a));
});

test("Übersetzungen: Französisch und Englisch haben denselben Schlüsselsatz", () => {
  const en = translator("en");
  const fr = translator("fr");
  assert.equal(en("signOut"), "Sign out");
  assert.equal(fr("signOut"), "Se déconnecter");
  for (const r of ROLE_KEYS) {
    assert.ok(en(`role_${r}`) && fr(`role_${r}`));
  }
  for (const m of MODULE_KEYS) assert.ok(en(`nav_${m}`) && fr(`nav_${m}`));
});

test("Geschaeftsfuehrung sieht alles und aendert nichts", () => {
  for (const m of MODULE_KEYS) assert.equal(levelFor("director", m), 1, m);
  assert.ok(INVITABLE.includes("director"));
});
