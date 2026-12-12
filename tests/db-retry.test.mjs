import test from "node:test";
import assert from "node:assert/strict";
import { isConnectionError, withDbRetry } from "../lib/db.ts";

test("withDbRetry wiederholt einen Verbindungsfehler genau einmal", async () => {
  let calls = 0;
  const err = Object.assign(new Error("Connection timeout"), { code: "ETIMEDOUT" });
  const result = await withDbRetry(() => {
    calls += 1;
    if (calls === 1) throw err;
    return Promise.resolve("ok");
  });
  assert.equal(result, "ok");
  assert.equal(calls, 2);
});

test("withDbRetry wiederholt keinen Abfragefehler", async () => {
  let calls = 0;
  await assert.rejects(
    withDbRetry(() => {
      calls += 1;
      throw new Error('syntax error at or near "SELCT"');
    }),
    /syntax error/,
  );
  assert.equal(calls, 1);
});

test("withDbRetry wirft nach dem zweiten Fehlschlag denselben Fehler", async () => {
  let calls = 0;
  await assert.rejects(
    withDbRetry(() => {
      calls += 1;
      throw Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED" });
    }),
    /ECONNREFUSED/,
  );
  assert.equal(calls, 2);
});

test("isConnectionError erkennt Timeout-Text ohne Code", () => {
  assert.equal(isConnectionError(new Error("Connection terminated unexpectedly")), true);
  assert.equal(isConnectionError(new Error("duplicate key value violates unique constraint")), false);
  assert.equal(isConnectionError(null), false);
});
