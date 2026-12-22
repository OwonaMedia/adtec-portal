import test from "node:test";
import assert from "node:assert/strict";
import { generateCoverWithRepair } from "../lib/content-gen.ts";
import { consultBeforeCoverRepair, tenantRepairSystemId } from "../lib/repair-consult.ts";

// C3-Andockung der Cover-Reparatur (Mandanten): Konsultation vor der
// Korrektur, Refs im Ergebnis, enforce eskaliert ohne Beleg, shadow nie.
// Der Brücken-Runner ist hier gefälscht (kein Python, kein Netz); die
// echte Brücke + Gedächtnis-Trennung beweist ops/test_repair_consult_bridge.py.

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

// Erst-Durchlauf scheitert auf beiden Paaren (2 Aufrufe), Zweitdurchlauf ok.
function failFirstPassFetch(counter) {
  return async () => {
    counter.calls += 1;
    return counter.calls <= 2 ? errorResponse(429) : imageResponse();
  };
}

function fakeRunner(consultResponse, captured) {
  return async (request) => {
    captured.push(request);
    if (request.op === "consult") return consultResponse;
    return { memory_ref: consultResponse?.memory_ref ?? "" };
  };
}

test("off-Modus: kein Konsultations-Aufruf, Verhalten exakt wie Stufe 1", async () => {
  const counter = { calls: 0 };
  const captured = [];
  const runner = fakeRunner({ consultation_ref: "consult:x", memory_ref: "mem:tenant-adtec:case:1", evidence_ok: true, block_correction: false }, captured);
  const result = await generateCoverWithRepair("a house", ENV_TWO_PAIRS, failFirstPassFetch(counter), { tenantId: "adtec", jobId: "topic-1", runner });
  assert.equal(result.repaired, true);
  assert.equal(result.passes, 2);
  assert.equal(result.consultMode, undefined);
  assert.equal(captured.length, 0); // weder Consult noch Outcome
});

test("shadow: Refs landen im Ergebnis, Korrektur läuft trotz fehlendem Beleg", async () => {
  const counter = { calls: 0 };
  const captured = [];
  const runner = fakeRunner(
    { consultation_ref: "consult:abc123", memory_ref: "mem:tenant-adtec:case:7", evidence_ok: false, block_correction: false, reason: "consultation_failed:no_sources_selected" },
    captured,
  );
  const env = { ...ENV_TWO_PAIRS, REPAIR_CONSULT_MODE: "shadow" };
  const result = await generateCoverWithRepair("a house", env, failFirstPassFetch(counter), { tenantId: "adtec", jobId: "topic-1", runner });
  assert.equal(result.repaired, true);
  assert.equal(result.passes, 2);
  assert.equal(result.escalated, undefined);
  assert.equal(result.consultMode, "shadow");
  assert.equal(result.consultationRef, "consult:abc123");
  assert.equal(result.memoryRef, "mem:tenant-adtec:case:7");
  const consultReq = captured.find((r) => r.op === "consult");
  assert.equal(consultReq.system, "tenant-adtec");
  assert.equal(consultReq.signature, "cover_generation_failed");
  assert.equal(consultReq.action, "second_pass");
  const outcomeReq = captured.find((r) => r.op === "outcome");
  assert.equal(outcomeReq.system, "tenant-adtec");
  assert.equal(outcomeReq.helped, true);
});

test("shadow: nicht erreichbare Brücke blockiert nichts", async () => {
  const counter = { calls: 0 };
  const runner = async () => null;
  const env = { ...ENV_TWO_PAIRS, REPAIR_CONSULT_MODE: "shadow" };
  const result = await generateCoverWithRepair("a house", env, failFirstPassFetch(counter), { tenantId: "nhy", jobId: "topic-2", runner });
  assert.equal(result.repaired, true);
  assert.equal(result.passes, 2);
  assert.equal(result.escalated, undefined);
});

test("enforce ohne Beleg: Eskalation statt Zweitdurchlauf", async () => {
  const counter = { calls: 0 };
  const captured = [];
  const runner = fakeRunner(
    { consultation_ref: "consult:def456", memory_ref: "mem:tenant-nhy:case:3", evidence_ok: false, block_correction: true, reason: "consultation_failed:deepseek_failed" },
    captured,
  );
  const env = { ...ENV_TWO_PAIRS, REPAIR_CONSULT_MODE: "enforce" };
  const result = await generateCoverWithRepair("a house", env, failFirstPassFetch(counter), { tenantId: "nhy", jobId: "topic-2", runner });
  assert.equal(result.image, null);
  assert.equal(result.repaired, false);
  assert.equal(result.passes, 1); // kein zweiter Durchlauf
  assert.equal(counter.calls, 2); // nur der Erst-Durchlauf (2 Paare)
  assert.equal(result.escalated, true);
  assert.equal(result.memoryRef, "mem:tenant-nhy:case:3");
  const outcomeReq = captured.find((r) => r.op === "outcome");
  assert.equal(outcomeReq.helped, false);
});

test("enforce mit nicht erreichbarer Brücke: fail-closed Eskalation", async () => {
  const counter = { calls: 0 };
  const runner = async () => null;
  const env = { ...ENV_TWO_PAIRS, REPAIR_CONSULT_MODE: "enforce" };
  const result = await generateCoverWithRepair("a house", env, failFirstPassFetch(counter), { tenantId: "adtec", jobId: "topic-1", runner });
  assert.equal(result.image, null);
  assert.equal(result.passes, 1);
  assert.equal(result.escalated, true);
});

test("enforce mit Beleg: Zweitdurchlauf korrigiert wie gehabt", async () => {
  const counter = { calls: 0 };
  const captured = [];
  const runner = fakeRunner(
    { consultation_ref: "consult:ok789", memory_ref: "mem:tenant-adtec:case:9", evidence_ok: true, block_correction: false, reason: "" },
    captured,
  );
  const env = { ...ENV_TWO_PAIRS, REPAIR_CONSULT_MODE: "enforce" };
  const result = await generateCoverWithRepair("a house", env, failFirstPassFetch(counter), { tenantId: "adtec", jobId: "topic-1", runner });
  assert.equal(result.repaired, true);
  assert.equal(result.passes, 2);
  assert.equal(result.escalated, undefined);
});

test("System-IDs trennen die Mandanten-Gedächtnisse schon in der Verdrahtung", async () => {
  assert.equal(tenantRepairSystemId("adtec"), "tenant-adtec");
  assert.equal(tenantRepairSystemId("nhy"), "tenant-nhy");
  assert.notEqual(tenantRepairSystemId("adtec"), tenantRepairSystemId("nhy"));
  const systems = [];
  const runner = async (request) => {
    if (request.op === "consult") {
      systems.push(request.system);
      return { consultation_ref: "consult:x", memory_ref: `mem:${request.system}:case:1`, evidence_ok: true, block_correction: false };
    }
    return { memory_ref: "" };
  };
  const env = { REPAIR_CONSULT_MODE: "shadow" };
  await consultBeforeCoverRepair({ tenantId: "adtec", env, runner });
  await consultBeforeCoverRepair({ tenantId: "nhy", env, runner });
  assert.deepEqual(systems, ["tenant-adtec", "tenant-nhy"]);
});
