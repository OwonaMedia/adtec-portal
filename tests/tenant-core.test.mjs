import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { frenchElisionBugs } from "../lib/french.ts";
import { migrationDecision } from "../scripts/migrate-policy.mjs";
import { loadTenant } from "../lib/tenant.ts";

const root = new URL("..", import.meta.url).pathname;
const ids = readdirSync(join(root, "tenants")).filter((name) => statSync(join(root, "tenants", name)).isDirectory());

function cfg(id) {
  return JSON.parse(readFileSync(join(root, "tenants", id, "config.json"), "utf8"));
}

test("beide Mandanten laden, ohne die Texte des anderen", () => {
  assert.ok(ids.includes("adtec") && ids.includes("nhy"));
  const loaded = ids.map((id) => loadTenant(id));
  for (const a of loaded) {
    const blob = JSON.stringify(a.texts) + a.legalName;
    for (const b of loaded) {
      if (a.id === b.id) continue;
      assert.equal(blob.includes(b.name), false, `${a.id} enthaelt ${b.name}`);
      assert.equal(blob.includes(b.legalName), false, `${a.id} enthaelt ${b.legalName}`);
    }
    assert.equal(frenchElisionBugs(a.name, JSON.stringify(a.texts.fr)).length, 0, a.id);
  }
});

test("franzoesische Seeds haben keine falsche Elision", () => {
  for (const id of ids) {
    const name = cfg(id).name;
    const dir = join(root, "tenants", id, "seeds");
    for (const file of readdirSync(dir)) {
      const text = readFileSync(join(dir, file), "utf8").replace(/''/g, "'");
      assert.deepEqual(frenchElisionBugs(name, text), [], `${id}/${file}`);
    }
  }
});

test("Telegram-Nutzername steht in der Konfiguration, Tokens nicht", () => {
  for (const id of ids) {
    const bot = loadTenant(id).bot;
    // Erwartung aus der eigenen config.json des Mandanten statt aus einer
    // zentralen Tabelle: Der Loader muss genau den dort gesetzten Namen
    // liefern, und in der Bot-Konfiguration darf kein Geheimnis-Feld stehen.
    assert.equal(bot.telegramUsername, cfg(id).bot.telegramUsername, id);
    assert.match(bot.telegramUsername, /^[A-Za-z][A-Za-z0-9_]{4,31}$/);
    assert.equal(JSON.stringify(bot).includes("TOKEN"), false);
    for (const key of Object.keys(cfg(id).bot)) {
      assert.equal(/TOKEN|SECRET|PASSWORD/i.test(key), false, `${id}: bot.${key} ist ein Geheimnis-Feld`);
    }
  }
});

test("Konfiguration und Seeds enthalten keine Telefonnummern oder E-Mail-Adressen", () => {
  const phone = /\+\d{7,}/;
  const mail = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  for (const id of ids) {
    const files = [join(root, "tenants", id, "config.json")];
    for (const file of readdirSync(join(root, "tenants", id, "seeds"))) files.push(join(root, "tenants", id, "seeds", file));
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      assert.equal(phone.test(text), false, file);
      assert.equal(mail.test(text), false, file);
    }
  }
});

test("fehlende TENANT_ID bricht ab, Preview migriert nicht", () => {
  const preview = { ...process.env, TENANT_ID: ids[0], DATABASE_URL: "postgres://local/db", VERCEL_ENV: "preview" };
  delete preview.MIGRATE_ON_BUILD;
  const skipped = migrationDecision(preview);
  assert.equal(skipped.run, false);
  assert.equal(skipped.fail, false);
  const forced = migrationDecision({ ...preview, MIGRATE_ON_BUILD: "1" });
  assert.equal(forced.run, true);
  const prod = migrationDecision({ ...preview, VERCEL_ENV: "production" });
  assert.equal(prod.run, true);
  const missing = migrationDecision({ ...process.env, TENANT_ID: "", DATABASE_URL: "postgres://local/db" });
  assert.equal(missing.fail, true);
  const child = spawnSync(process.execPath, ["scripts/prepare-tenant.mjs"], {
    cwd: root, env: { ...process.env, TENANT_ID: "" }, encoding: "utf8",
  });
  assert.notEqual(child.status, 0);
});

test("Kerncode ausserhalb von tenants enthaelt keine Mandantennamen", () => {
  const names = ids.map((id) => cfg(id).name);
  const skip = new Set(["tenants", "public", "generated", "node_modules", ".next", ".git", "docs", "tests"]);
  const exts = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".sql", ".css", ".py", ".html", ".json", ".md"]);
  const hits = [];
  function walk(dir) {
    for (const name of readdirSync(dir)) {
      if (skip.has(name) && dir === root) continue;
      const path = join(dir, name);
      const st = statSync(path);
      if (st.isDirectory()) walk(path);
      else if (exts.has(path.slice(path.lastIndexOf(".")))) {
        const text = readFileSync(path, "utf8");
        for (const n of names) if (text.includes(n)) hits.push(`${relative(root, path)}:${n}`);
      }
    }
  }
  walk(root);
  assert.deepEqual(hits, []);
});
