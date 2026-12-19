import test from "node:test";
import assert from "node:assert/strict";
import { generateCoverWithRepair } from "../lib/content-gen.ts";

// Cover-Reparatur (Repair Stufe 1, Mandanten): genau EIN Zweitdurchlauf
// nach einem fehlgeschlagenen Erst-Durchlauf, Erfolg als repaired sichtbar.

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(40).fill(1)]);

function imageResponse() {
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => (name === "content-type" ? "image/png" : null) },
    arrayBuffer: async () => PNG_BYTES.buffer,
    text: async () => "",
  };
}

function errorResponse(status) {
  return {
    ok: false,
    status,
    headers: { get: () => "application/json" },
    arrayBuffer: async () => new ArrayBuffer(0),
    text: async () => "{}",
  };
}

const ENV_TWO_PAIRS = {
  CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  CLOUDFLARE_API_TOKEN: ["token", "one", "123456"].join("-"),
  CLOUDFLARE_ACCOUNT_ID_2: "b".repeat(32),
  CLOUDFLARE_API_TOKEN_2: "token-two-123456",
};

test("Erfolg im Erst-Durchlauf bleibt ohne Reparatur", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return imageResponse(); };
  const result = await generateCoverWithRepair("a house", ENV_TWO_PAIRS, fetchImpl);
  assert.equal(result.image?.contentType, "image/png");
  assert.equal(result.repaired, false);
  assert.equal(result.passes, 1);
  assert.equal(calls, 1);
});

test("Erst-Fehler auf allen Konten, Zweitdurchlauf repariert das Cover", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    // Erster Durchlauf: beide Paare 429. Zweiter Durchlauf: erstes Paar ok.
    return calls <= 2 ? errorResponse(429) : imageResponse();
  };
  const result = await generateCoverWithRepair("a house", ENV_TWO_PAIRS, fetchImpl);
  assert.equal(result.image?.contentType, "image/png");
  assert.equal(result.repaired, true);
  assert.equal(result.passes, 2);
  assert.equal(calls, 3);
});

test("Dauer-Fehler bleibt ehrlich fehlgeschlagen, kein dritter Durchlauf", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return errorResponse(429); };
  const result = await generateCoverWithRepair("a house", ENV_TWO_PAIRS, fetchImpl);
  assert.equal(result.image, null);
  assert.equal(result.repaired, false);
  assert.equal(result.passes, 2);
  assert.equal(calls, 4); // 2 Paare x 2 Durchlaeufe, nicht mehr
});

test("Ohne Zugangspaare kein Aufruf und kein Reparatur-Versuch", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return imageResponse(); };
  const result = await generateCoverWithRepair("a house", {}, fetchImpl);
  assert.equal(result.image, null);
  assert.equal(result.repaired, false);
  assert.equal(result.passes, 0);
  assert.equal(calls, 0);
});
