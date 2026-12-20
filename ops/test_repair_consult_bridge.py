#!/usr/bin/env python3
"""End-to-End-Test der C3-Brücke (ops/repair_consult_bridge.py) gegen das
ECHTE geteilte Server-Modul repair_consult.py – keine Kopie, kein Mock.

Beweist:
- Gedächtnis-Trennung je Mandant: tenant-adtec und tenant-nhy schreiben in
  getrennte SQLite-Dateien; kein Fall des einen Mandanten taucht beim
  anderen auf (Kundendaten-Trennung).
- Fail-closed in enforce: Ohne DeepSeek-Schlüssel und ohne Registry-Quelle
  für diese Signatur ist die Konsultation ehrlich "failed", der Beleg wird
  trotzdem persistiert (memory_ref) und block_correction ist True.
- shadow blockiert nie: gleicher Fall, block_correction False.

Das Modul wird aus REPAIR_CONSULT_MODULE_DIR (Default /opt) geladen; fehlt
es, wird der Test übersprungen (auf dem Server ist es vorhanden). Alle
Läufe schreiben in ein temporäres REPAIR_MEMORY_DIR. Aufruf:
  python3 ops/test_repair_consult_bridge.py
"""

from __future__ import annotations

import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

BRIDGE = Path(__file__).resolve().parent / "repair_consult_bridge.py"
MODULE_DIR = os.environ.get("REPAIR_CONSULT_MODULE_DIR", "/opt")
MODULE_FILE = Path(MODULE_DIR) / "repair_consult.py"


def run_bridge(payload: dict, extra_env: dict) -> tuple[int, dict]:
    env = {
        k: v
        for k, v in os.environ.items()
        if k not in ("DEEPSEEK_API_KEY", "EPUB_REPAIR_CONSULT_DIRECT", "REPAIR_CONSULT_MODE")
    }
    env.update(extra_env)
    env["REPAIR_CONSULT_MODULE_DIR"] = MODULE_DIR
    proc = subprocess.run(
        [sys.executable, str(BRIDGE)],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        env=env,
        timeout=120,
    )
    return proc.returncode, json.loads(proc.stdout or "{}")


def case_job_ids(db_path: Path) -> list[str]:
    db = sqlite3.connect(str(db_path))
    try:
        return [row[0] for row in db.execute("SELECT job_id FROM cases ORDER BY id")]
    finally:
        db.close()


@unittest.skipUnless(MODULE_FILE.exists(), f"repair_consult.py nicht unter {MODULE_DIR} gefunden")
class BridgeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="c3-bridge-test-")
        self.env = {"REPAIR_MEMORY_DIR": self.tmp}

    def test_outcome_memory_separation_per_tenant(self) -> None:
        code_a, out_a = run_bridge(
            {"op": "outcome", "system": "tenant-adtec", "helped": True, "job_id": "topic-adtec-1",
             "signature": "cover_generation_failed", "action": "second_pass", "note": "repaired"},
            self.env,
        )
        code_n, out_n = run_bridge(
            {"op": "outcome", "system": "tenant-nhy", "helped": False, "job_id": "topic-nhy-9",
             "signature": "cover_generation_failed", "action": "second_pass", "note": "failed"},
            self.env,
        )
        self.assertEqual(code_a, 0, out_a)
        self.assertEqual(code_n, 0, out_n)
        self.assertTrue(out_a["memory_ref"].startswith("mem:tenant-adtec:case:"))
        self.assertTrue(out_n["memory_ref"].startswith("mem:tenant-nhy:case:"))
        db_a = Path(self.tmp) / "tenant-adtec" / "repair_memory.sqlite3"
        db_n = Path(self.tmp) / "tenant-nhy" / "repair_memory.sqlite3"
        self.assertTrue(db_a.exists())
        self.assertTrue(db_n.exists())
        self.assertEqual(case_job_ids(db_a), ["topic-adtec-1"])
        self.assertEqual(case_job_ids(db_n), ["topic-nhy-9"])

    def _consult(self, mode: str) -> dict:
        code, out = run_bridge(
            {"op": "consult", "system": "tenant-adtec", "signature": "cover_generation_failed",
             "symptom": "cover generation failed on all configured credential pairs in the first pass",
             "stage": "image", "action": "second_pass", "action_source": "repair",
             "job_id": "topic-adtec-2", "allowed_actions": ["second_pass"]},
            {**self.env, "REPAIR_CONSULT_MODE": mode},
        )
        self.assertEqual(code, 0, out)
        return out

    def test_consult_enforce_fail_closed_without_evidence(self) -> None:
        out = self._consult("enforce")
        self.assertEqual(out["mode"], "enforce")
        self.assertFalse(out["evidence_ok"])  # kein Schlüssel, keine Quelle -> ehrlich failed
        self.assertTrue(out["block_correction"])  # fail-closed: Eskalation statt Korrektur
        self.assertTrue(out["memory_ref"].startswith("mem:tenant-adtec:case:"))
        self.assertTrue(out["consultation_ref"].startswith("consult:"))

    def test_consult_shadow_never_blocks(self) -> None:
        out = self._consult("shadow")
        self.assertEqual(out["mode"], "shadow")
        self.assertFalse(out["evidence_ok"])
        self.assertFalse(out["block_correction"])
        self.assertTrue(out["memory_ref"].startswith("mem:tenant-adtec:case:"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
