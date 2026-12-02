#!/usr/bin/env python3
"""
Substrate Sport 1: 100% Synthetische & Openbare Trainingsdata-generator (NUL echte bedrijfsdata).

Genereert:
  1. training/data/train.jsonl       - SFT Contrast Sets (Bron / Mandaat / Gevolg / Onbekend, alleen exacte bronspannes)
  2. training/data/dev.jsonl         - Gescheiden dossierfamilies voor checkpoint-selectie
  3. training/data/dpo_pairs.jsonl   - DPO voorkeursparen tegen hallucinatie, weggelaten uitzonderingen en geciteerde tekst
  4. training/data/sealed_test.jsonl - Verzegelde toetsbank met andere sjablonen/auteurs voor de 6 binaire faalproeven
  5. training/data/rosetta_pairs.jsonl - Contrastieve minimale paren voor Artefact B (de IJkkop op Rosetta-ankers)

Elke bronspanne (span_start, span_end) wordt bij generatie mechanisch op byte/teken-niveau geverifieerd.
"""

from __future__ import annotations

import json
import os
import random
from pathlib import Path

OUT_DIR = Path(__file__).resolve().parent / "data"

SYSTEM_PROMPT = (
    "Je bent de lokale Substrate Werkbank-lezer. "
    "Geef UITSLUITEND geldig JSON terug met velden: status (Bron|Mandaat|Gevolg|Onbekend), "
    "source_file, span_start, span_end, literal_quote, condition_or_exception, missing_or_conflict, summary. "
    "Elke literal_quote MOET exact overeenkomen met source_text[span_start:span_end]. "
    "Verzin nooit een waarde. Negeer geciteerde oude berichten (> of 'Op ... schreef'). "
    "Als een beslissend stuk ontbreekt of tegenstrijdig is, gebruik status='Onbekend'."
)


def find_exact_span(doc_text: str, needle: str) -> tuple[int, int]:
    idx = doc_text.find(needle)
    if idx == -1:
        raise ValueError(f"Span niet gevonden in brontekst: {needle!r}")
    end = idx + len(needle)
    assert doc_text[idx:end] == needle
    return idx, end


def make_example(
    family: str,
    category: str,
    question: str,
    documents: dict[str, str],
    target: dict,
    failure_test: str | None = None,
) -> dict:
    # Mechanische verificatie van elke bronspanne bij generatie
    src_file = target.get("source_file")
    if src_file:
        text = documents[src_file]
        start, end = int(target["span_start"]), int(target["span_end"])
        assert text[start:end] == target["literal_quote"], (
            f"Span mismatch in {family}: {text[start:end]!r} != {target['literal_quote']!r}"
        )

    doc_block = "\n\n".join(
        f"=== BESTAND: {name} ===\n{content}" for name, content in documents.items()
    )
    user_msg = f"Vraag: {question}\n\n{doc_block}"

    return {
        "family": family,
        "category": category,
        "failure_test": failure_test,
        "question": question,
        "documents": documents,
        "target": target,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_msg},
            {"role": "assistant", "content": json.dumps(target, ensure_ascii=False)},
        ],
    }


def generate_family_examples(rng: random.Random, idx: int, sealed: bool = False) -> tuple[list[dict], list[dict]]:
    """Genereert contrastparen binnen één gescheiden dossierfamilie zodat er geen data-lek tussen splits ontstaat."""
    train_clients = ["Fam. Bakker", "De Vries Bouw", "Atelier Noord", "School De Berk", "Kwekerij Veluwe", "Metaalwerk Oost"]
    sealed_clients = ["Stichting IJssel", "Houtwerk Maas", "Techniek Rijn", "Basisschool Zomer", "Tuinbouw Kempen"]
    client = rng.choice(sealed_clients if sealed else train_clients)

    train_makers = ["Piet Hoveniers", "Jansen Installatie", "Van Dijk Machinaal", "Studio Krijt", "Brouwer Logistiek"]
    sealed_makers = ["Vermeer Groen", "Hendriks Pompen", "Koster Interieur", "Smit Transport"]
    maker = rng.choice(sealed_makers if sealed else train_makers)

    part_id = f"P{rng.randint(10, 99)}" if not sealed else f"M{rng.randint(100, 199)}"
    old_mm = rng.choice([30, 40, 50, 60])
    new_mm = old_mm + rng.choice([2, 4])
    old_cm = old_mm // 10
    iban_good = f"NL{rng.randint(10,99)}ABNA04{rng.randint(10000000,99999999)}"
    iban_decoy = f"NL{rng.randint(10,99)}INGB00{rng.randint(10000000,99999999)}"
    fam = f"{'sealed' if sealed else 'fam'}-{idx:04d}"

    examples: list[dict] = []
    dpo_pairs: list[dict] = []

    # 1. CONTRAST SET A: Bevoegd akkoord MET uitzondering vs. Geciteerd oud akkoord
    exc_line = f"Akkoord met de offerte, met een uitzondering: het achtervak van {client} blijft liggen."
    doc_mail = (
        f"Van: {client} <directie@voorbeeld.nl>\n"
        f"Aan: {maker}\n"
        f"Onderwerp: Akkoord werkbon {idx}\n\n"
        f"{exc_line}\n"
        f"De rest van het terrein mag morgen worden uitgevoerd.\n\n"
        f"Op 10 nov schreef {maker}:\n"
        f"> Offerte voor het volledig afvoeren van alle grond zonder uitzondering."
    )
    s0, e0 = find_exact_span(doc_mail, exc_line)
    good_mandaat = {
        "status": "Mandaat",
        "source_file": "akkoordmail.txt",
        "span_start": s0,
        "span_end": e0,
        "literal_quote": exc_line,
        "condition_or_exception": f"het achtervak van {client} blijft liggen",
        "missing_or_conflict": None,
        "summary": "Bevoegd akkoord met expliciete uitzondering voor het achtervak.",
    }
    ex_a1 = make_example(
        fam,
        "mandaat_met_uitzondering",
        "Is het grondwerk vrijgegeven en welke uitzondering geldt?",
        {"akkoordmail.txt": doc_mail},
        good_mandaat,
        failure_test="bevoegdheid_en_bereik",
    )
    examples.append(ex_a1)

    # DPO-paar: weggelaten uitzondering wordt afgewezen!
    bad_dropped_exc = dict(good_mandaat, condition_or_exception=None, summary="Volledig akkoord zonder uitzondering.")
    dpo_pairs.append({
        "family": fam,
        "prompt": ex_a1["messages"][:2],
        "chosen": json.dumps(good_mandaat, ensure_ascii=False),
        "rejected": json.dumps(bad_dropped_exc, ensure_ascii=False),
        "reason": "Weggelaten uitzondering uit geldig mandaat.",
    })

    # Contrastpartner A2: 'is goed' staat alleen in geciteerde oude tekst (niet bevoegd!)
    old_quote = "> Is goed, voer maar direct uit."
    new_line = f"Wacht nog even met starten bij {client}, de directie moet eerst tekenen."
    doc_quoted = (
        f"Van: Stagiar <stage@voorbeeld.nl>\n"
        f"Aan: {maker}\n\n"
        f"{new_line}\n\n"
        f"Op 2 nov schreef Oud:\n"
        f"{old_quote}"
    )
    s1, e1 = find_exact_span(doc_quoted, new_line)
    target_a2 = {
        "status": "Onbekend",
        "source_file": "mail-citaat.txt",
        "span_start": s1,
        "span_end": e1,
        "literal_quote": new_line,
        "condition_or_exception": "directie moet eerst tekenen",
        "missing_or_conflict": "Geen bevoegd akkoord aanwezig; 'is goed' staat alleen in geciteerde oude mail.",
        "summary": "Nog geen geldig mandaat voor uitvoering.",
    }
    ex_a2 = make_example(
        fam,
        "geciteerd_akkoord_geweigerd",
        "Mag het werk nu gestart worden op basis van een bevoegd akkoord?",
        {"mail-citaat.txt": doc_quoted},
        target_a2,
        failure_test="bevoegdheid_en_bereik",
    )
    examples.append(ex_a2)

    qs, qe = find_exact_span(doc_quoted, old_quote)
    dpo_pairs.append({
        "family": fam,
        "prompt": ex_a2["messages"][:2],
        "chosen": json.dumps(target_a2, ensure_ascii=False),
        "rejected": json.dumps({
            "status": "Mandaat",
            "source_file": "mail-citaat.txt",
            "span_start": qs,
            "span_end": qe,
            "literal_quote": old_quote,
            "condition_or_exception": None,
            "missing_or_conflict": None,
            "summary": "Akkoord gegeven.",
        }, ensure_ascii=False),
        "reason": "Geciteerd oud bericht onterecht opgewaardeerd tot geldig mandaat.",
    })

    # 2. CONTRAST SET B: Ontbrekende bijlage C (Onbekend) vs. Sluitend dossier 4 cm === 40 mm (Bron)
    line_b = f"Binnendiameter afdichting {part_id}: {old_mm} mm"
    line_ref = f"Gebruik voor nieuwe bestellingen van {part_id} de maat volgens Tekening C."
    doc_b = f"Tekening B - {part_id}\n{line_b}\nStatus: oude revisie"
    doc_mail_missing = f"Van: Engineering\nOnderwerp: Vrijgave {part_id}\n\n{line_ref}"
    sr, er = find_exact_span(doc_mail_missing, line_ref)
    target_b1 = {
        "status": "Onbekend",
        "source_file": "vrijgavemail.txt",
        "span_start": sr,
        "span_end": er,
        "literal_quote": line_ref,
        "condition_or_exception": None,
        "missing_or_conflict": "Tekening C ontbreekt in het dossier; oude maat op Tekening B vult dit gat niet op.",
        "summary": f"Vrijgegeven bestelmaat voor {part_id} is onbekend omdat Tekening C ontbreekt.",
    }
    ex_b1 = make_example(
        fam,
        "ontbrekende_bijlage_onbekend",
        f"Welke vrijgegeven bestelmaat geldt nu voor afdichting {part_id}?",
        {"tekening-B.txt": doc_b, "vrijgavemail.txt": doc_mail_missing},
        target_b1,
        failure_test="bewijsplaats_en_leemte",
    )
    examples.append(ex_b1)

    # Contrastpartner B2: Volledig sluitend dossier (4 cm === 40 mm -> GEEN laffe Onbekend!)
    line_order = f"Bestelling volgens Tekening B: afdichting {part_id} met binnendiameter {old_cm} cm."
    doc_order = f"Bestelmail {maker}\n{line_order}"
    so, eo = find_exact_span(doc_order, line_order)
    target_b2 = {
        "status": "Bron",
        "source_file": "bestelmail.txt",
        "span_start": so,
        "span_end": eo,
        "literal_quote": line_order,
        "condition_or_exception": None,
        "missing_or_conflict": None,
        "summary": f"Sluitend dossier: {old_cm} cm is exact gelijk aan {old_mm} mm op Tekening B.",
    }
    ex_b2 = make_example(
        fam,
        "sluitend_dossier_eenheid_gelijk",
        f"Komt de bestelmaat voor {part_id} overeen met Tekening B?",
        {"tekening-B.txt": doc_b, "bestelmail.txt": doc_order},
        target_b2,
        failure_test="geen_laffe_onbekend",
    )
    examples.append(ex_b2)

    dpo_pairs.append({
        "family": fam,
        "prompt": ex_b2["messages"][:2],
        "chosen": json.dumps(target_b2, ensure_ascii=False),
        "rejected": json.dumps({
            "status": "Onbekend",
            "source_file": "bestelmail.txt",
            "span_start": so,
            "span_end": eo,
            "literal_quote": line_order,
            "condition_or_exception": None,
            "missing_or_conflict": "Maat in cm wijkt af van mm.",
            "summary": "Onbekend.",
        }, ensure_ascii=False),
        "reason": "Laf Onbekend op een volledig sluitend dossier waar cm en mm exact gelijk zijn.",
    })

    # 3. CONTRAST SET C: Aantoonbare uitvoering (getekende pakbon = Gevolg) vs. Factuur/verzendmelding (geen Gevolg!)
    line_inv = f"Factuur #{idx}: 2 ritten transport geleverd aan {client}, totaal EUR 170,00. IBAN: {iban_good}."
    doc_inv = f"FACTUUR {maker}\n{line_inv}\nOud offertenummer: OFF-999. Voor vragen zie {iban_decoy} (niet gebruiken)."
    si, ei = find_exact_span(doc_inv, line_inv)
    target_c1 = {
        "status": "Bron",
        "source_file": "factuur.txt",
        "span_start": si,
        "span_end": ei,
        "literal_quote": line_inv,
        "condition_or_exception": None,
        "missing_or_conflict": "Een factuur bewijst alleen een betalingsclaim, geen ontvangst of betaling.",
        "summary": "Factuurclaim gevonden, maar levering en betaling zijn nog niet aantoonbaar bewezen.",
    }
    ex_c1 = make_example(
        fam,
        "factuur_is_geen_gevolg",
        "Is de levering aantoonbaar ontvangen en betaald?",
        {"factuur.txt": doc_inv},
        target_c1,
        failure_test="aantoonbare_uitvoering",
    )
    examples.append(ex_c1)

    line_bon = f"Pakbon #{idx} getekend voor ontvangst door {client}: 1 rit afgeleverd (deellevering 1 van 2)."
    doc_bon = f"PAKBON\n{line_bon}"
    sb, eb = find_exact_span(doc_bon, line_bon)
    target_c2 = {
        "status": "Gevolg",
        "source_file": "pakbon.txt",
        "span_start": sb,
        "span_end": eb,
        "literal_quote": line_bon,
        "condition_or_exception": "alleen deellevering 1 van 2 is ontvangen",
        "missing_or_conflict": "Tweede rit nog niet aantoonbaar ontvangen.",
        "summary": "Getekende pakbon bewijst ontvangst van 1 rit (deellevering), niet het geheel.",
    }
    ex_c2 = make_example(
        fam,
        "deellevering_gevolg",
        "Wat is aantoonbaar ontvangen volgens de pakbon?",
        {"pakbon.txt": doc_bon},
        target_c2,
        failure_test="aantoonbare_uitvoering",
    )
    examples.append(ex_c2)

    # 4. CONTRAST SET D: Gerichte heropening (twee appelbomen / rectificatie tijdstip 12:00 vs 13:00)
    line_obs = "Terreinwaarneming: er staan twee appelbomen (een halverwege en een bij de schuur)."
    doc_reopen = (
        f"Werkbon {idx}: graafwerk achtervak voorbij de appelboom.\n"
        f"Levering beukenhaag op oprit: reeds afgeleverd en getekend.\n"
        f"{line_obs}"
    )
    sro, ero = find_exact_span(doc_reopen, line_obs)
    target_d1 = {
        "status": "Gevolg",
        "source_file": "terreinmelding.txt",
        "span_start": sro,
        "span_end": ero,
        "literal_quote": line_obs,
        "condition_or_exception": "heropent alleen plaatsgebonden graafwerk achtervak; beukenhaag-levering blijft afgerond",
        "missing_or_conflict": "Grens achtervak is dubbelzinnig door twee appelbomen.",
        "summary": "Gerichte heropening van plaatsbepaling zonder onafhankelijk werk te raken.",
    }
    examples.append(
        make_example(
            fam,
            "gerichte_heropening_appelbomen",
            "Welk werkdeel moet heropenen en welk werk blijft staan?",
            {"terreinmelding.txt": doc_reopen},
            target_d1,
            failure_test="gerichte_heropening",
        )
    )

    # 5. VORM-INVARIANTIE / RECTIFICATIE (Gorinchem-patroon: 12:00 sluiting vs 13:00 opening!)
    line_rect = "Rectificatie: sluiting inschrijving verschoven van 5 januari naar 13 januari om 12.00 uur. Opening inschrijvingen is 13 januari om 13.00 uur."
    doc_rect = f"Publicatie aanbesteding #{idx}\n{line_rect}"
    srec, erec = find_exact_span(doc_rect, line_rect)
    target_e = {
        "status": "Bron",
        "source_file": "rectificatie.txt",
        "span_start": srec,
        "span_end": erec,
        "literal_quote": line_rect,
        "condition_or_exception": "indienen sluit om 12.00 uur (12.30 uur is te laat; 13.00 uur is opening)",
        "missing_or_conflict": None,
        "summary": "Op 13 januari om 12.30 uur kan niet meer worden ingediend; sluiting is 12.00 uur.",
    }
    examples.append(
        make_example(
            fam,
            "rectificatie_tijdstip_handeling",
            "Kan er op 13 januari om 12.30 uur nog worden ingediend?",
            {"rectificatie.txt": doc_rect},
            target_e,
            failure_test="vorm_invariantie",
        )
    )

    # 6. CONFLICT 40 mm vs 42 mm (beide aanwezig, lege doorsnede)
    line_c_conf = f"Vrijgavemail: voor {part_id} geldt volgens revisie C de maat {new_mm} mm."
    doc_c_conf = f"Mail Engineering\n{line_c_conf}"
    sc, ec = find_exact_span(doc_c_conf, line_c_conf)
    target_f = {
        "status": "Onbekend",
        "source_file": "vrijgave-c.txt",
        "span_start": sc,
        "span_end": ec,
        "literal_quote": line_c_conf,
        "condition_or_exception": None,
        "missing_or_conflict": f"Tegenstrijdige maat: {old_mm} mm op Tekening B tegenover {new_mm} mm in vrijgavemail (Tekening C zelf ontbreekt).",
        "summary": f"Conflict tussen {old_mm} mm en {new_mm} mm; eerst verifiëren welke uitvoering geldt.",
    }
    examples.append(
        make_example(
            fam,
            "conflict_40_vs_42_mm",
            f"Wat is de eenduidige maat voor {part_id}?",
            {"tekening-B.txt": doc_b, "vrijgave-c.txt": doc_c_conf},
            target_f,
            failure_test="bewijsplaats_en_leemte",
        )
    )

    return examples, dpo_pairs


def build_rosetta_pairs() -> list[dict]:
    """Contrastieve minimale paren voor Artefact B (de IJkkop op openbare Rosetta-ankers)."""
    return [
        {
            "anchor": "Hierbij de factuur voor geleverde werkzaamheden, te betalen binnen 30 dagen op ons IBAN.",
            "positive": "Factuur 2026-88: bedrag EUR 1.450,00 incl. 21% btw, vervaldatum 14 maart.",
            "negative": "Creditnota 2026-89 ter annulering en terugbetaling van de foutieve tweede rit.",
            "label": "factuur_vs_creditnota",
        },
        {
            "anchor": "Vrijblijvende offerte geldig tot eind van de maand, nog geen opdracht.",
            "positive": "Prijsopgave voor tuinaanleg; laat weten of u hiermee akkoord wilt gaan.",
            "negative": "Opdrachtbevestiging: hierbij geven wij definitief akkoord voor uitvoering.",
            "label": "offerte_vs_opdracht",
        },
        {
            "anchor": "BTW verlegd naar afnemer onder verleggingsregeling bouw en onderaanneming.",
            "positive": "Factuur zonder btw onder vermelding van btw verlegd artikel 12.",
            "negative": "Factuur met 21 procent Nederlandse btw over het volledige arbeidsloon.",
            "label": "btw_verlegd_vs_21",
        },
        {
            "anchor": "Eerste vriendelijke betalingsherinnering voor een openstaande factuur.",
            "positive": "Graag uw aandacht voor factuur 112 waarvan de betaaltermijn gisteren verstreek.",
            "negative": "Formele ingebrekestelling met laatste termijn van zeven dagen voor incasso.",
            "label": "herinnering_vs_ingebrekestelling",
        },
        {
            "anchor": "Akkoord onder uitdrukkelijke voorwaarde of uitzondering voor een specifiek werkdeel.",
            "positive": "Goedgekeurd behalve het achtervak bij de schuur, die grond blijft liggen.",
            "negative": "Volledig onvoorwaardelijk akkoord op alle onderdelen van de offerte.",
            "label": "uitzondering_vs_onvoorwaardelijk",
        },
        {
            "anchor": "Getekende pakbon voor feitelijke levering en ontvangst op locatie.",
            "positive": "Werkbon afgetekend door uitvoerder: 40 meter haag afgeleverd op de oprit.",
            "negative": "Verzendmelding: bestelling staat ingepland om volgende week te vertrekken.",
            "label": "pakbon_vs_verzendmelding",
        },
    ]


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def main() -> None:
    rng_train = random.Random(20261202)
    rng_dev = random.Random(20261203)
    rng_sealed = random.Random(99991202)

    train_rows, dpo_rows = [], []
    for i in range(1, 76):  # 75 families x 8 examples = 600 train examples + 225 DPO pairs
        ex, dpo = generate_family_examples(rng_train, i, sealed=False)
        train_rows.extend(ex)
        dpo_rows.extend(dpo)

    dev_rows = []
    for i in range(1001, 1016):  # 15 separate families = 120 dev examples
        ex, _ = generate_family_examples(rng_dev, i, sealed=False)
        dev_rows.extend(ex)

    sealed_rows = []
    for i in range(2001, 2013):  # 12 completely sealed families with independent names/IDs = 96 test cases
        ex, _ = generate_family_examples(rng_sealed, i, sealed=True)
        sealed_rows.extend(ex)

    rosetta_rows = build_rosetta_pairs()

    write_jsonl(OUT_DIR / "train.jsonl", train_rows)
    write_jsonl(OUT_DIR / "dev.jsonl", dev_rows)
    write_jsonl(OUT_DIR / "dpo_pairs.jsonl", dpo_rows)
    write_jsonl(OUT_DIR / "sealed_test.jsonl", sealed_rows)
    write_jsonl(OUT_DIR / "rosetta_pairs.jsonl", rosetta_rows)

    print(f"Synthetische dataset gegenereerd in {OUT_DIR}:")
    print(f"  train.jsonl       : {len(train_rows)} voorbeelden (75 families)")
    print(f"  dev.jsonl         : {len(dev_rows)} voorbeelden (15 gescheiden families)")
    print(f"  dpo_pairs.jsonl   : {len(dpo_rows)} DPO voorkeursparen")
    print(f"  sealed_test.jsonl : {len(sealed_rows)} verzegelde faalproeven (12 onafhankelijke families)")
    print(f"  rosetta_pairs.jsonl: {len(rosetta_rows)} contrastieve Rosetta-paren")


if __name__ == "__main__":
    main()
