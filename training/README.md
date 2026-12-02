# Substrate Sport 1: Google GPU Trainingskit (100% Openbaar & Synthetisch)

**Harde regel:** echte bedrijfsdata verlaat jouw lokale laptop **nooit**.
Op je Google Cloud GPU (via je Google Ultra tegoed) trainen we uitsluitend op **synthetische en openbare data**, en brengen daarna alleen de piepkleine, open **LoRA-adapter** (enkele tientallen MB) en de **Rosetta IJkkop** (enkele MB) terug naar je eigen 16 GB VRAM laptop.

---

## Wat trainen we?

1. **Artefact A: De Vaardigheidsadapter "Werkbank-Lezer" (`train_werkbank_qlora.py`)**
   * Leert een open 9B tot 12B basismodel om in rommelige zakelijke dossiers (mails, offertes, tekeningen, pakbonnen, facturen) feilloos te scheiden tussen `Bron`, `Mandaat`, `Gevolg` en `Onbekend`.
   * **Anti-hallucinatie structuur:** het model mag alleen exacte bronspannes (`source_file`, `span_start`, `span_end`, `literal_quote`) teruggeven. Geciteerde oude mailregels (`>` of `Op ... schreef`) worden genegeerd; ontbrekende bijlagen worden eerlijk `Onbekend`; een volledig sluitend dossier (`4 cm === 40 mm`) krijgt juist geen laf `Onbekend`.
2. **Artefact B: De IJkkop op Rosetta-Korrels (`train_rosetta_head.py`)**
   * Traint een kleine contrastieve projectielaag bovenop een open inbedmodel (`BAAI/bge-m3`) zodat zakelijke contrastparen (`factuur vs creditnota`, `offerte vs opdracht`, `btw verlegd vs 21%`, `pakbon vs verzendmelding`) zuiver uit elkaar liggen.

---

## In 4 stappen draaien op Google GPU (Colab / Vertex / Cloud VM)

### Stap 1: Synthetische Contrast Sets + verzegelde toetsbank genereren
```bash
python3 training/generate_synthetic_dataset.py
python3 training/evaluate_faalproeven.py --verify-ground-truth
```
Dit maakt `training/data/train.jsonl` (675 voorbeelden over 75 gescheiden families), `dev.jsonl` (135 voorbeelden), `dpo_pairs.jsonl` (225 anti-hallucinatie voorkeursparen), `sealed_test.jsonl` (108 verzegelde faalproeven met compleet andere namen en sjablonen), en `rosetta_pairs.jsonl`.

### Stap 2: GPU-pakketten installeren (op je Google GPU)
```bash
pip install -U torch transformers peft bitsandbytes trl datasets accelerate sentence-transformers
```

### Stap 3: Artefact A (QLoRA + DPO) en Artefact B (Rosetta IJkkop) trainen
```bash
# Artefact A: Vaardigheidsadapter (kies je gewenste open basismodel, bijv. Qwen of Gemma)
python3 training/train_werkbank_qlora.py \
  --base-model Qwen/Qwen2.5-7B-Instruct \
  --epochs 3 \
  --run-dpo

# Artefact B: Contrastieve Rosetta IJkkop
python3 training/train_rosetta_head.py --embed-model BAAI/bge-m3
```

### Stap 4: Terug op je eigen 16 GB laptop toetsen met de 6 Binaire Faalproeven
Laad de gedownloade adapter lokaal in Ollama (`ollama create substrate-werkbank -f training/output/werkbank-lora/Modelfile.substrate-werkbank`) en draai de verzegelde toetsbank:
```bash
python3 training/evaluate_faalproeven.py --ollama-model substrate-werkbank
```
Geen percentage om op te sturen: één kritieke fout (een verzonnen bronspanne, een weggelaten uitzondering, een geciteerde mail als mandaat, of een factuur als levering) betekent **GEZAKT** met de exacte lijst gezakte gevallen.
