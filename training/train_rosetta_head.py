#!/usr/bin/env python3
"""
Substrate Sport 1 - Artefact B: De IJkkop op openbare Rosetta-korrels.
Traint een kleine contrastieve projectielaag (enkele megabytes) bovenop een bevroren open inbedder
(bijv. BAAI/bge-m3 of google/embeddinggemma-300m) zodat zakelijke contrastparen scherp uiteenvallen.

Gebruik op Google GPU (duurt enkele minuten):
  pip install -U torch sentence-transformers
  python3 training/train_rosetta_head.py --embed-model BAAI/bge-m3
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent / "data"
OUT_DIR = Path(__file__).resolve().parent / "output" / "rosetta-head"


def main() -> None:
    parser = argparse.ArgumentParser(description="Train contrastieve Rosetta IJkkop")
    parser.add_argument("--embed-model", type=str, default="BAAI/bge-m3")
    parser.add_argument("--pairs-file", type=Path, default=DATA_DIR / "rosetta_pairs.jsonl")
    parser.add_argument("--output-dir", type=Path, default=OUT_DIR)
    parser.add_argument("--proj-dim", type=int, default=128)
    parser.add_argument("--steps", type=int, default=200)
    args = parser.parse_args()

    try:
        import torch
        import torch.nn as nn
        import torch.nn.functional as F
        from sentence_transformers import SentenceTransformer
    except ImportError as exc:
        raise SystemExit(
            f"Ontbrekende bibliotheek: {exc}\n"
            "Installeer op je Google GPU met:\n"
            "  pip install -U torch sentence-transformers"
        ) from exc

    if not args.pairs_file.exists():
        raise SystemExit("Draai eerst: python3 training/generate_synthetic_dataset.py")

    pairs = [json.loads(line) for line in args.pairs_file.read_text(encoding="utf-8").splitlines() if line.strip()]
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Laden bevroren inbedder: {args.embed_model} op {device}")
    encoder = SentenceTransformer(args.embed_model, device=device)

    anchors = torch.tensor(encoder.encode([p["anchor"] for p in pairs], normalize_embeddings=True), dtype=torch.float32, device=device)
    positives = torch.tensor(encoder.encode([p["positive"] for p in pairs], normalize_embeddings=True), dtype=torch.float32, device=device)
    negatives = torch.tensor(encoder.encode([p["negative"] for p in pairs], normalize_embeddings=True), dtype=torch.float32, device=device)

    in_dim = anchors.shape[1]
    head = nn.Sequential(
        nn.Linear(in_dim, args.proj_dim),
        nn.GELU(),
        nn.Linear(args.proj_dim, args.proj_dim),
    ).to(device)
    opt = torch.optim.AdamW(head.parameters(), lr=3e-3, weight_decay=1e-2)

    for step in range(1, args.steps + 1):
        opt.zero_grad()
        za = F.normalize(head(anchors), dim=-1)
        zp = F.normalize(head(positives), dim=-1)
        zn = F.normalize(head(negatives), dim=-1)
        pos_sim = (za * zp).sum(dim=-1)
        neg_sim = (za * zn).sum(dim=-1)
        loss = F.relu(0.35 - (pos_sim - neg_sim)).mean()
        loss.backward()
        opt.step()

    with torch.no_grad():
        za = F.normalize(head(anchors), dim=-1)
        zp = F.normalize(head(positives), dim=-1)
        zn = F.normalize(head(negatives), dim=-1)
        margins = (za * zp).sum(dim=-1) - (za * zn).sum(dim=-1)

    args.output_dir.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "embed_model": args.embed_model,
            "in_dim": in_dim,
            "proj_dim": args.proj_dim,
            "state_dict": head.state_dict(),
        },
        args.output_dir / "rosetta_head.pt",
    )

    report = {
        "embed_model": args.embed_model,
        "in_dim": in_dim,
        "proj_dim": args.proj_dim,
        "all_positive_margins": bool((margins > 0).all().item()),
        "pairs": [
            {"label": p["label"], "margin": round(float(m), 4)}
            for p, m in zip(pairs, margins.cpu().tolist())
        ],
    }
    (args.output_dir / "calibration_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    print(f"IJkkop opgeslagen in {args.output_dir / 'rosetta_head.pt'}")


if __name__ == "__main__":
    main()
