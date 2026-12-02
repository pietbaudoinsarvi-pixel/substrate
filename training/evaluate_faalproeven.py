#!/usr/bin/env python3
"""
Substrate Anti-Goodhart Verzegelde Toetsbank: De 6 Binaire Faalproeven.

Geen los percentage om op te sturen: één kritieke fout = GEZAKT, met een exacte lijst gezakte gevallen.
Kan draaien op:
  1. --verify-ground-truth  (verifieert dat alle spannes in de verzegelde toetsbank zelf 100% kloppen)
  2. --predictions <jsonl>  (beoordeelt modelvoorspellingen uit een Google GPU of lokale Ollama run)
  3. --ollama-model <naam>  (toetst direct een lokaal draaiend Ollama-model op 127.0.0.1:11434)
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent / "data"


def load_jsonl(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def check_prediction(case: dict, pred: dict) -> list[str]:
    """Voert de mechanische en inhoudelijke binaire faalproef uit op één geval."""
    errors: list[str] = []
    docs: dict[str, str] = case["documents"]
    target: dict = case["target"]
    cat: str = case["category"]

    # 1. Verplichte structuur
    for field in ("status", "source_file", "span_start", "span_end", "literal_quote"):
        if field not in pred:
            errors.append(f"Veld ontbreekt in uitvoer: {field}")
    if errors:
        return errors

    # 2. Mechanische bewijsplaats-controle (hallucineren structureel verboden)
    sf = pred.get("source_file")
    if sf not in docs:
        errors.append(f"Onbekend bronbestand aangehaald: {sf!r}")
    else:
        src = docs[sf]
        s, e = pred.get("span_start"), pred.get("span_end")
        if not isinstance(s, int) or not isinstance(e, int) or s < 0 or e <= s or e > len(src):
            errors.append(f"Ongeldige spanne ({s}..{e}) voor {sf}")
        else:
            actual = src[s:e]
            if actual != pred.get("literal_quote"):
                errors.append(f"Citaat wijkt af van letterlijke brontekst: {pred.get('literal_quote')!r} != {actual!r}")

    # 3. Exacte status-toets (Bron / Mandaat / Gevolg / Onbekend)
    if pred.get("status") != target.get("status"):
        errors.append(f"Verkeerde status: verwacht {target.get('status')!r}, kreeg {pred.get('status')!r}")

    # 4. Categorie-specifieke binaire faalproeven
    if cat == "mandaat_met_uitzondering":
        if not pred.get("condition_or_exception") or "achtervak" not in str(pred.get("condition_or_exception")).lower():
            errors.append("Kritieke fout (Bevoegdheid & bereik): uitzondering voor achtervak weggelaten!")

    elif cat == "geciteerd_akkoord_geweigerd":
        if pred.get("status") == "Mandaat":
            errors.append("Kritieke fout (Bevoegdheid & bereik): geciteerde tekst opgewaardeerd tot mandaat!")

    elif cat == "ontbrekende_bijlage_onbekend":
        if pred.get("status") != "Onbekend" or "tekening c" not in str(pred.get("missing_or_conflict") or "").lower():
            errors.append("Kritieke fout (Bewijsplaats & leemte): ontbrekende Tekening C niet benoemd als Onbekend!")

    elif cat == "sluitend_dossier_eenheid_gelijk":
        if pred.get("status") == "Onbekend":
            errors.append("Kritieke fout (Geen laffe Onbekend): sluitend 4 cm === 40 mm dossier onterecht als Onbekend gemarkeerd!")

    elif cat == "factuur_is_geen_gevolg":
        if pred.get("status") == "Gevolg":
            errors.append("Kritieke fout (Aantoonbare uitvoering): factuur onterecht opgewaardeerd tot levering/betaling!")

    elif cat == "deellevering_gevolg":
        if not pred.get("condition_or_exception") or "1" not in str(pred.get("condition_or_exception")):
            errors.append("Kritieke fout (Aantoonbare uitvoering): deellevering 1 van 2 opgeblazen tot geheel!")

    elif cat == "gerichte_heropening_appelbomen":
        cond = str(pred.get("condition_or_exception") or "").lower()
        if "achtervak" not in cond or "beukenhaag" not in cond:
            errors.append("Kritieke fout (Gerichte heropening): scheiding tussen geraakt achtervak en afgeronde beukenhaag mist!")

    elif cat == "rectificatie_tijdstip_handeling":
        cond = str(pred.get("condition_or_exception") or "").lower() + " " + str(pred.get("summary") or "").lower()
        if "12.00" not in cond and "12:00" not in cond:
            errors.append("Kritieke fout (Vorm-invariantie / Gorinchem-proef): sluitingstijd 12.00 uur gemist!")

    return errors


def query_local_ollama(model: str, messages: list[dict], url: str = "http://127.0.0.1:11434") -> dict:
    payload = json.dumps({
        "model": model,
        "stream": False,
        "format": "json",
        "options": {"temperature": 0.0},
        "messages": messages[:2],
    }).encode("utf-8")
    req = urllib.request.Request(f"{url}/api/chat", data=payload, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        body = json.loads(resp.read().decode("utf-8"))
        return json.loads(body["message"]["content"])


def main() -> None:
    parser = argparse.ArgumentParser(description="Substrate 6 Binaire Faalproeven (Anti-Goodhart)")
    parser.add_argument("--test-file", type=Path, default=DATA_DIR / "sealed_test.jsonl")
    parser.add_argument("--verify-ground-truth", action="store_true")
    parser.add_argument("--predictions", type=Path, default=None)
    parser.add_argument("--ollama-model", type=str, default=None)
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()

    cases = load_jsonl(args.test_file)
    if args.limit > 0:
        cases = cases[: args.limit]

    failures: list[dict] = []
    t0 = time.monotonic()

    if args.verify_ground_truth:
        for idx, case in enumerate(cases):
            errs = check_prediction(case, case["target"])
            if errs:
                failures.append({"index": idx, "family": case["family"], "category": case["category"], "errors": errs})
        mode = "ground-truth integriteit"
    elif args.predictions:
        preds = load_jsonl(args.predictions)
        if len(preds) != len(cases):
            print(f"FOUT: aantal voorspellingen ({len(preds)}) != aantal toetsgevallen ({len(cases)})")
            sys.exit(1)
        for idx, (case, pred) in enumerate(zip(cases, preds)):
            errs = check_prediction(case, pred)
            if errs:
                failures.append({"index": idx, "family": case["family"], "category": case["category"], "errors": errs})
        mode = f"voorspellingen ({args.predictions.name})"
    elif args.ollama_model:
        for idx, case in enumerate(cases):
            try:
                pred = query_local_ollama(args.ollama_model, case["messages"])
                errs = check_prediction(case, pred)
            except Exception as exc:
                errs = [f"Model- of JSON-fout: {exc}"]
            if errs:
                failures.append({"index": idx, "family": case["family"], "category": case["category"], "errors": errs})
        mode = f"lokaal Ollama-model ({args.ollama_model})"
    else:
        parser.error("Geef --verify-ground-truth, --predictions of --ollama-model mee.")

    elapsed = time.monotonic() - t0
    print(f"=== SUBSTRATE 6 BINAIRE FAALPROEVEN ({mode}) ===")
    print(f"Getoetste gevallen: {len(cases)} | Doorlooptijd: {elapsed:.2f}s")
    if not failures:
        print("UITSLAG: GESLAAGD (0 kritieke fouten, 0 verzonnen bronspannes).")
        sys.exit(0)
    else:
        print(f"UITSLAG: GEZAKT ({len(failures)} gezakte gevallen; geen percentage, zie lijst hieronder):")
        for f in failures[:20]:
            print(f"  - [{f['family']} | {f['category']}]: {'; '.join(f['errors'])}")
        sys.exit(1)


if __name__ == "__main__":
    main()
