#!/usr/bin/env python3
"""Dünne Brücke zum geteilten Repair-Modul (C3) für die Mandanten-Cover-Reparatur.

Das eigentliche Modul `repair_consult.py` ist ein Server-Modul (Ablage /opt,
Muster source_web_search / source_research) und wird hier nur importiert –
es liegt bewusst KEINE Kopie in diesem Repo. Diese Brücke übersetzt einen
JSON-Auftrag von stdin in einen Modul-Aufruf und gibt das Ergebnis als JSON
auf stdout zurück:

  {"op": "consult", "system": "tenant-<id>", "signature": "...", ...}
      -> repair_consult.consult_before_correction(...)
  {"op": "outcome", "system": "tenant-<id>", "helped": true, ...}
      -> repair_consult.get_memory(system).record_outcome(...)

Der Modus (off/shadow/enforce) wird vom Modul selbst aus der Umgebung
gelesen (REPAIR_CONSULT_MODE); die Brücke reicht die Umgebung unverändert
durch. Modul-Ablage per REPAIR_CONSULT_MODULE_DIR überschreibbar
(Default /opt). Fehler enden als {"error": ...} mit Exit-Code 1 – der
TS-Aufrufer wertet das als "kein Beleg" (fail-closed). Es werden keine
Zugangsdaten gelesen oder ausgegeben; der DeepSeek-Schlüssel kommt aus der
Umgebung des aufrufenden Prozesses, wie im Modul vorgesehen.
"""

from __future__ import annotations

import json
import os
import sys


def _load_module():
    module_dir = str(os.getenv("REPAIR_CONSULT_MODULE_DIR", "") or "").strip() or "/opt"
    if module_dir not in sys.path:
        sys.path.insert(0, module_dir)
    import repair_consult  # noqa: PLC0415 – Import erst nach sys.path-Setup

    return repair_consult


def main() -> int:
    try:
        request = json.load(sys.stdin)
    except Exception as e:  # noqa: BLE001 – jede Störung ehrlich als Fehler melden
        print(json.dumps({"error": f"invalid_request:{str(e)[:120]}"}))
        return 1
    if not isinstance(request, dict):
        print(json.dumps({"error": "invalid_request:not_an_object"}))
        return 1
    op = str(request.get("op") or "")
    system = str(request.get("system") or "")
    try:
        rc = _load_module()
        if op == "consult":
            out = rc.consult_before_correction(
                system=system,
                signature=str(request.get("signature") or ""),
                symptom=str(request.get("symptom") or ""),
                context=str(request.get("context") or ""),
                action=str(request.get("action") or ""),
                action_source=str(request.get("action_source") or ""),
                job_id=str(request.get("job_id") or ""),
                stage=str(request.get("stage") or ""),
                allowed_actions=tuple(request.get("allowed_actions") or ()),
            )
            consultation = out.get("consultation") or {}
            verdict = consultation.get("verdict") or {}
            print(
                json.dumps(
                    {
                        "mode": out.get("mode", ""),
                        "consultation_ref": out.get("consultation_ref", ""),
                        "memory_ref": out.get("memory_ref", ""),
                        "evidence_ok": bool(out.get("evidence_ok")),
                        "block_correction": bool(out.get("block_correction")),
                        "reason": out.get("reason", ""),
                        "consultation_status": consultation.get("status", ""),
                        "recommended_action": verdict.get("recommended_action", ""),
                    }
                )
            )
            return 0
        if op == "outcome":
            mem = rc.get_memory(system)
            ref = mem.record_outcome(
                helped=bool(request.get("helped")),
                job_id=str(request.get("job_id") or ""),
                signature=str(request.get("signature") or ""),
                action=str(request.get("action") or ""),
                note=str(request.get("note") or ""),
            )
            print(json.dumps({"memory_ref": ref or ""}))
            return 0
        print(json.dumps({"error": f"unknown_op:{op[:40]}"}))
        return 1
    except Exception as e:  # noqa: BLE001 – fail-closed: Fehler nie als Erfolg tarnen
        print(json.dumps({"error": f"bridge_failed:{str(e)[:160]}"}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
