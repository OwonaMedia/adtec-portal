import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cronAuth, cronGate } from "../lib/cron-auth.ts";

const secret = "nur-ein-testwert";

test("Job-Endpunkt: fehlendes Geheimnis 503, falscher Header 401, richtiger Header durch", async () => {
  assert.equal(cronAuth("Bearer " + secret, undefined), "missing");
  assert.equal(cronAuth("Bearer " + secret, ""), "missing");
  assert.equal((await cronGate(null, undefined).text()), "unavailable");
  assert.equal(cronGate("Bearer " + secret, "").status, 503);

  assert.equal(cronAuth(null, secret), "denied");
  assert.equal(cronAuth(secret, secret), "denied");
  assert.equal(cronAuth("Bearer falsch", secret), "denied");
  assert.equal(cronAuth("Bearer " + secret + "-anders", secret), "denied");
  assert.equal(cronGate("Bearer falsch", secret).status, 401);
  assert.equal((await cronGate("Bearer falsch", secret).text()), "unauthorized");

  assert.equal(cronAuth("Bearer " + secret, secret), "ok");
  assert.equal(cronAuth("bearer " + secret, secret), "ok");
  assert.equal(cronGate("Bearer " + secret, secret), null);
});

test("Contabo-Beispiel enthaelt kein Geheimnis und die Ruhezeit nur beim Versand", () => {
  const cron = readFileSync(new URL("../ops/contabo/crontab.example", import.meta.url), "utf8");
  const doc = readFileSync(new URL("../docs/CRON-CONTABO.md", import.meta.url), "utf8");
  const lines = cron.split("\n").filter((line) => line.trim() && !line.trim().startsWith("#"));
  const body = lines.join("\n");
  assert.match(body, /--fail/);
  assert.match(body, /--max-time 50/);
  assert.match(body, /--max-time 20/);
  assert.equal(body.includes("curl -v"), false);
  assert.equal(body.includes("set -x"), false);
  assert.equal(/Bearer \$\{CRON_SECRET\}/.test(body), true);
  assert.equal(/Bearer [A-Za-z0-9]/.test(body), false);
  assert.equal(/CRON_SECRET=[^<\s]/.test(body), false);
  const deliver = lines.filter((line) => line.includes("/api/jobs/deliver"));
  const health = lines.filter((line) => line.includes("/api/health"));
  assert.equal(deliver.length, 4);
  assert.equal(health.length, 2);
  assert.equal(deliver.some((line) => line.startsWith("* * * * *")), false);
  assert.equal(health.every((line) => line.startsWith("*/5 * * * *")), true);
  assert.match(doc, /00:30/);
  assert.match(doc, /chmod 600/);
  assert.match(doc, /Firmin/);
});
