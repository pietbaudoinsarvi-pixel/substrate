#!/usr/bin/env python3
"""
Substrate Sport 1 - Artefact A: QLoRA Vaardigheidsadapter "Werkbank-Lezer"
Draait op Google Cloud GPU / Colab (A100 / L4 / T4) op 100% synthetische en openbare data.
Echte bedrijfsdata verlaat de lokale laptop NOOIT.

Gebruik op Google GPU:
  pip install -U torch transformers peft bitsandbytes trl datasets accelerate
  python3 training/generate_synthetic_dataset.py
  python3 training/train_werkbank_qlora.py --base-model Qwen/Qwen2.5-7B-Instruct --epochs 3

Ondersteunt elk open-weights model, bijv.:
  - Qwen/Qwen2.5-7B-Instruct
  - Qwen/Qwen3-8B
  - google/gemma-3-12b-it
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent / "data"
OUT_DIR = Path(__file__).resolve().parent / "output" / "werkbank-lora"


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Substrate Werkbank-Lezer QLoRA adapter")
    parser.add_argument("--base-model", type=str, default="Qwen/Qwen2.5-7B-Instruct")
    parser.add_argument("--train-file", type=Path, default=DATA_DIR / "train.jsonl")
    parser.add_argument("--dev-file", type=Path, default=DATA_DIR / "dev.jsonl")
    parser.add_argument("--dpo-file", type=Path, default=DATA_DIR / "dpo_pairs.jsonl")
    parser.add_argument("--output-dir", type=Path, default=OUT_DIR)
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--rank", type=int, default=16)
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--batch-size", type=int, default=2)
    parser.add_argument("--grad-accum", type=int, default=8)
    parser.add_argument("--run-dpo", action="store_true", help="Draai na SFT ook de DPO anti-hallucinatie stap")
    args = parser.parse_args()

    try:
        import torch
        from datasets import load_dataset
        from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
        from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig
        from trl import SFTConfig, SFTTrainer
    except ImportError as exc:
        raise SystemExit(
            f"Ontbrekende GPU-trainingsbibliotheek: {exc}\n"
            "Installeer op je Google GPU met:\n"
            "  pip install -U torch transformers peft bitsandbytes trl datasets accelerate"
        ) from exc

    if not args.train_file.exists():
        raise SystemExit(
            f"Trainingsdata niet gevonden: {args.train_file}\n"
            "Draai eerst: python3 training/generate_synthetic_dataset.py"
        )

    args.output_dir.mkdir(parents=True, exist_ok=True)
    bf16_ok = torch.cuda.is_available() and torch.cuda.is_bf16_supported()
    compute_dtype = torch.bfloat16 if bf16_ok else torch.float16

    print(f"Basismodel: {args.base_model}")
    print(f"CUDA beschikbaar: {torch.cuda.is_available()} | dtype: {compute_dtype}")

    bnb_config = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_use_double_quant=True,
        bnb_4bit_compute_dtype=compute_dtype,
    )

    tokenizer = AutoTokenizer.from_pretrained(args.base_model, use_fast=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    model = AutoModelForCausalLM.from_pretrained(
        args.base_model,
        quantization_config=bnb_config,
        device_map="auto",
    )
    model = prepare_model_for_kbit_training(model)

    lora_config = LoraConfig(
        r=args.rank,
        lora_alpha=args.rank * 2,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )

    train_ds = load_dataset("json", data_files=str(args.train_file), split="train")
    dev_ds = load_dataset("json", data_files=str(args.dev_file), split="train")

    def format_chat(example: dict) -> dict:
        text = tokenizer.apply_chat_template(example["messages"], tokenize=False, add_generation_prompt=False)
        return {"text": text}

    train_ds = train_ds.map(format_chat, remove_columns=train_ds.column_names)
    dev_ds = dev_ds.map(format_chat, remove_columns=dev_ds.column_names)

    sft_config = SFTConfig(
        output_dir=str(args.output_dir / "sft"),
        num_train_epochs=args.epochs,
        per_device_train_batch_size=args.batch_size,
        gradient_accumulation_steps=args.grad_accum,
        learning_rate=args.lr,
        bf16=bf16_ok,
        fp16=not bf16_ok,
        logging_steps=10,
        eval_strategy="epoch",
        save_strategy="epoch",
        load_best_model_at_end=True,
        max_length=2048,
        dataset_text_field="text",
        report_to="none",
    )

    trainer = SFTTrainer(
        model=model,
        args=sft_config,
        train_dataset=train_ds,
        eval_dataset=dev_ds,
        processing_class=tokenizer,
        peft_config=lora_config,
    )

    print("Start QLoRA SFT training (Bron / Mandaat / Gevolg / Onbekend met exacte bronspannes)...")
    trainer.train()

    final_dir = args.output_dir / "final_adapter"
    trainer.save_model(str(final_dir))
    tokenizer.save_pretrained(str(final_dir))

    # Optionele DPO-stap op voorkeursparen tegen hallucinatie en weggelaten uitzonderingen
    if args.run_dpo and args.dpo_file.exists():
        from trl import DPOConfig, DPOTrainer

        print("Start DPO voorkeurstraining (straft verzonnen spannes en weggelaten uitzonderingen)...")
        dpo_ds = load_dataset("json", data_files=str(args.dpo_file), split="train")

        def format_dpo(ex: dict) -> dict:
            prompt_text = tokenizer.apply_chat_template(ex["prompt"], tokenize=False, add_generation_prompt=True)
            return {"prompt": prompt_text, "chosen": ex["chosen"], "rejected": ex["rejected"]}

        dpo_ds = dpo_ds.map(format_dpo, remove_columns=dpo_ds.column_names)
        dpo_cfg = DPOConfig(
            output_dir=str(args.output_dir / "dpo"),
            num_train_epochs=1,
            per_device_train_batch_size=1,
            gradient_accumulation_steps=8,
            learning_rate=5e-5,
            bf16=bf16_ok,
            fp16=not bf16_ok,
            logging_steps=10,
            report_to="none",
        )
        dpo_trainer = DPOTrainer(
            model=trainer.model,
            args=dpo_cfg,
            train_dataset=dpo_ds,
            processing_class=tokenizer,
        )
        dpo_trainer.train()
        dpo_trainer.save_model(str(final_dir))

    # Schrijf direct een Ollama Modelfile voor lokaal draaien op 16 GB VRAM
    modelfile_path = args.output_dir / "Modelfile.substrate-werkbank"
    modelfile_path.write_text(
        "\n".join([
            f"# Laad deze LoRA-adapter lokaal in Ollama op je 16 GB VRAM laptop:",
            f"#   ollama create substrate-werkbank -f {modelfile_path.name}",
            f"FROM qwen3.5:9b",
            f"ADAPTER ./final_adapter",
            f"PARAMETER temperature 0.0",
            f"PARAMETER num_ctx 8192",
        ]) + "\n",
        encoding="utf-8",
    )

    meta = {
        "base_model": args.base_model,
        "rank": args.rank,
        "epochs": args.epochs,
        "run_dpo": args.run_dpo,
        "adapter_dir": str(final_dir),
        "modelfile": str(modelfile_path),
    }
    (args.output_dir / "training_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Klaar! Adapter opgeslagen in {final_dir}")
    print(f"Volgende stap: toets lokaal met python3 training/evaluate_faalproeven.py")


if __name__ == "__main__":
    main()
