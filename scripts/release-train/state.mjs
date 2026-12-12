// Release-Train: Zustandsdatei + Lauf-Lock (docs/RELEASE-RUNNER.md).
//
// Der Runner ist zustandsbehaftet: Er schreibt nach JEDEM Schritt seinen Stand
// in eine JSON-Datei (atomar: tmp + rename) und setzt beim naechsten Aufruf
// genau dort fort (Backzeiten dauern Stunden – kein Lauf haelt so lange).
// Ein Lock (exklusives Anlegen) verhindert Doppellaeufe; ein Lock, das aelter
// als staleMs ist, gilt als Leiche eines abgestuerzten Laufs und wird ersetzt.
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

export function createFileStore(statePath) {
  return {
    path: statePath,
    load() {
      if (!existsSync(statePath)) return null;
      return JSON.parse(readFileSync(statePath, "utf8"));
    },
    save(state) {
      const tmp = `${statePath}.tmp-${process.pid}`;
      writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
      renameSync(tmp, statePath);
    },
  };
}

export function acquireLock(statePath, { staleMs = 30 * 60 * 1000, now = Date.now } = {}) {
  const lockPath = `${statePath}.lock`;
  const tryCreate = () => {
    writeFileSync(lockPath, JSON.stringify({ pid: process.pid, at: now() }) + "\n", { flag: "wx" });
  };
  try {
    tryCreate();
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    let at = 0;
    try {
      at = JSON.parse(readFileSync(lockPath, "utf8")).at || 0;
    } catch {
      at = 0;
    }
    if (now() - at < staleMs) {
      const err = new Error(`Release-Train laeuft bereits (Lock ${lockPath}, pid-Protokoll ${at}).`);
      err.code = "RT_LOCKED";
      throw err;
    }
    rmSync(lockPath, { force: true }); // abgestuerzter Lauf – Lock-Leiche ersetzen
    tryCreate();
  }
  return () => rmSync(lockPath, { force: true });
}
