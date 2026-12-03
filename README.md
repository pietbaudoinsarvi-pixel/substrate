# Substrate

**Move coordination, verification, and matching into a quiet, open backend beneath the surface.**

> In a forest, trees do not shout advertisements at each other through the air. They do not make cold calls. Beneath the ground, mycelium moves nutrients, surpluses, and signals silently through the substrate, straight to where they are needed. Above the ground, the forest is quiet.

Our economy works the exact opposite way. Companies drown in noisy inboxes, disconnected spreadsheets, version conflicts, and cold outreach, while real capacity, surpluses, and trustworthy matches remain invisible.

The best technology disappears into the basement so the surface of life gets quiet again.

---

## The Core Insight: Truth Behind a Membrane

Why do real companies hide idle capacity, shortages, cost structures, or succession plans behind polished marketing copy? Not primarily out of human pride, but because of **information leak costs**: today there is only one switch in the economy. Either something is **fully public** (where competitors poach your team, buyers squeeze your margins, and spammers flood your inbox), or it is **locked inside one head or spreadsheet** (safe, but invisible to every genuine match).

Substrate introduces a **Membrane** with a sharp split between **open businesses** and **illegible humans**:
* **Inside your local books:** real documents, exact measurements, honest constraints, and all personal worker data stay strictly on your own disk. Individual humans unconditionally keep the right to remain illegible.
* **Across the membrane (`Klasse1Blad` & `&PubliekBoek`):** addressed handovers carry only verified job facts and exceptions, while voluntary Open Books progress via **Named Silence** (`Waarde / Stilte / Gat`) and **Symmetric Gaze** ("looking costs the same field") so businesses can open up safely without exposing workers or getting squeezed by closed buyers.

Substrate moves in tandem with **Modern People** (`pietbaudoinsarvi-pixel/modern-people`, where `MANIFEST.md` and the unified transformation plan `PLAN.md` live). Modern People is the broader human shift above ground; Substrate is the quiet open backend beneath it.

When truth stops being punished by the market, accurate company representations finally become possible, turning idle machines, empty trucks, open specialist hours, and craft partnerships into quiet, verifiable matches.

---

## How It Spreads Without a Sales Team

A system built to eliminate noisy cold outreach cannot rely on cold outreach to grow. Adoption rides on real day-to-day work, with **zero network effect required on day one**:

1. **Day-1 Solo Value (Sport 1: The Quiet Workbench):** One craftsperson or SME points Substrate at a local project folder on their own disk. It catches measurement conflicts (`40 mm` vs. `42 mm`, while recognizing `4 cm == 40 mm`), missing decisive attachments, open exceptions, and quoted email history, staying completely silent when a dossier is clean.
2. **Account-Free Handover Spreads Across Real Partners (Sport 2: Klasse 1 Overdrachtsblad):** When you send a clear, standalone handover sheet to a subcontractor, machine operator, or supplier, **the recipient needs no account and installs nothing**. They read the exact agreement and assumptions on paper or phone and can reply in 15 seconds using one return code (*"there are two apple trees in the excavation zone"*). That single frictionless interaction spreads Substrate along existing lines of real trust.
3. **Quiet Front Door Turns Noise Into Signal:** Incoming unknown requests hit a neutral boundary that filters on real fit and leaks nothing back to senders, turning old-world outreach into clean structured handoffs.
4. **Reverse Pull:** Once serious buyers and craft teams work quietly through open, verifiable dossiers, good suppliers plug into the same open format naturally, without ads, rankings, or sales teams.

---

## Quick Start (Rust Workspace, Primary Implementation)

Requirements: Rust toolchain (`rustc` / `cargo`, Rust 2024 edition). Zero unsafe code (`#![forbid(unsafe_code)]`), overflow checks enabled in both `dev` and `release`, and exact integer arithmetic (zero floats in canonical hashes or money).

```bash
# 1. Run Clippy (zero warnings allowed) and all tests in debug + release
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --locked
cargo test --release --workspace --locked

# 2. Build the single compiled binary and run the 7-rung verification bank
cargo build --release --locked --bin substrate
./target/release/substrate verify-all

# 3. Inspect a built-in craft/SME demo dossier (JSON with exact UTF-8 byte spans)
./target/release/substrate demo pomp-p17-revisie --query "42 mm"

# 4. Analyze any plain folder of .txt/.md/.eml/.csv files without mutating it
./target/release/substrate analyze /path/to/your/project-folder

# 5. Start the local 4-pane anti-chatbot workbench on 127.0.0.1
./target/release/substrate serve --port 4173
```

---

## Guiding Blueprints & Audit Trail

* **[EINDBEELD.md](EINDBEELD.md)**: the full architectural end-state (from a quiet local workbench to an open, reopenable economic commons).
* **[TECHNIEKLADDER.md](TECHNIEKLADDER.md)**: the 7-rung engineering ladder where every rung earns its own keep with binary acceptance proofs and zero throwaway work.
* **[REVIEW_LOG.md](REVIEW_LOG.md)**: transparent multi-model audit log (Codex `gpt-6.2-astra`, Claude Opus, and Grok 4.7) documenting every P0/P1 vulnerability found and fixed across Stage 0, Gate 1, and Gate 2.

---

## Honest Engineering Status by Rung (Sports 1 to 7)

We draw a sharp line between **enforced local on-disk mechanisms** and **in-process domain kernels** that still need multi-node networking, live bank APIs, or GPU-trained weights.

| Rung | Crate Module | What the Rust Code Enforces Today | Open Next-Phase Boundary |
|---|---|---|---|
| **Sport 1: Stille Werkbank & Drie Boeken** | `hash.rs`, `lattice.rs`, `span.rs`, `deed.rs`, `books.rs`, `werkbank.rs`, `humus.rs`, `rosetta.rs` | Immutable source storage (`create_new`, symlink refusal), exact UTF-8 byte spans with `reverify()` anti-whitewashing & Outlook quote filtering, exact integer units (`4 cm == 40 mm`, `40 mm != 42 mm`), 5 deterministic finding types, two-way `manifest.sha256`, disposable `.substrate-cache/`, plain-folder non-mutating scan reporting `scanned_files`/`skipped_files`. | Currently scans UTF-8 text files (`.txt`, `.md`, `.eml`, `.csv`, `.log`, `.json`, `.xml`). Native PDF/OCR/spreadsheet extraction and locally sealed 16 GB LLM fine-tuning are next. |
| **Sport 2: Zelfstandig Werkstuk & Membraan** | `membraan.rs` | Non-deserializable `Klasse1Blad` & `VerifiedPayee` (ISO-13616 IBAN mod-97), zero internal margin/price leakage verified byte-for-byte, internal `Herroep`, `Heropend` status, and broken spans block active export, minimal valid UBL-2.1 XML rejecting `<= 0` amounts, 4-line Tweede-Keer-Strook working lawfully without money (`euro_span: None`), offline return-code reopening. | Offline reply verification takes the issued `Klasse1Blad` in Rust; persistent return-code lookup index across machines is next. |
| **Sport 3: Grensrij & Bank-Notaris** | `grensrij.rs` | Two-way commutative/idempotent Merkle-DAG `BoundaryDag` refusing internal/foreign deeds, mirrored disagreements, `IndependentPair` triangulation bound to `claim_target`, non-clonable persistent `BankNotary` (`save_state`, `load_state`, `verify_and_settle_persisted`) blocking IBAN swaps, replay of `reference_token` or `bank_tx_id`, and unverified VoP. | Multi-node peer transport and live PSD2/EU VoP bank API connectors are not yet wired; VoP attestations and booking proofs are local verified inputs. |
| **Sport 4: Draagbare Keten & Cyclusverrekening** | `keten.rs` | Verified in-process `OpenPetriNet` enforcing zero unrouted boundary waste (ports + step residuals), `CapacityRegistry` blocking overlapping time windows, partial commits, aborted-tx reopens, and duplicate executions (non-clonable `PetriExecution` only constructible via `start_execution` with a non-deserializable `CommitCert`); recovery planning from actual token markings; polynomial-time `clear_debt_cycles` with runtime conservation check in release. | In-process domain kernel; cross-company distributed 2PC/reservation transport and multi-dossier ledger booking come next. |
| **Sport 5: Begrensde Open Atlas** | `atlas.rs` | Verified in-process `TidalAtlas` passing the bit-identical Mirror Test on voluntary withdrawal, optional `with_min_k_contributors(k)` k-anonymity guard (never lifted by reopened counterexamples), `checked_add` overflow refusal, and non-bypassable `SelectionDiagram` requiring explicit selection nodes and local tests. | In-process domain kernel; trained cross-node `vec2vec` Rosetta bridges and differential privacy across sequential tides come next. |
| **Sport 6: Tensor-Stofwisseling** | `stofwisseling.rs` | Verified in-process free-energy path ranking (`F_T = 100*E - T*H`) strictly inside hard admissibility bounds, non-clonable `RecoveryReserve` rejecting negative amounts and `share_bps > 10_000`, `compost_to_humus` blocking company/date/price leaks with hash-verified `OriginErasedHumus`, and `analyze_dossier_with_humus` feeding Sport 6 humus directly back into Sport 1. | Free-text statistical anonymization, Fisher-metric learning, and funded external reserve custody are next. |
| **Sport 7: Levende, Heropenbare Bodem** | `bodem.rs` | Verified in-process `PlatonischKompas` (non-deserializable, anti-Sybil cone intersection, refuses axis reversal even on `advance_generation`, treats missing axes as `Incomparable`, blocks fallowing active axes) and two-phase `ReopenLedger` (`grant_immediate_protection` -> `finalize_investigation`) binding Phase 2 to the immutable stored Phase-1 petition with shortfall recording. | Genealogical independence proofs, DPP volume weighting, and persistent cross-community governance transport come next. |

---

## Core Design Principles Verified in Rust

1. **Zero Goodhart KPI Scores:** No hidden supplier ratings, star scores, or pay-to-rank boosts in the Rust workspace.
2. **Optional EuroSpan:** `Option<EuroSpan>` is first-class everywhere; `None` (money-free knowledge or direct exchange) is distinct from `0 EUR` and works end-to-end without penalty.
3. **Anti-Chatbot 4-Pane Workbench:** Local UI served strictly on `127.0.0.1` with strict `Host` and exact `Origin` checks (rejecting DNS-rebinding and malformed headers).
4. **Zero Throwaway Work:** Verified end-to-end by `end_to_end_zero_throwaway_chain_and_plain_folder_honesty` (Sport 1 -> Sport 2 handover & return code -> Sport 7 two-phase reopen -> TidalAtlas & Kompas gen 2 -> Sport 6 humus -> Sport 1 workbench).

---

## Repository Layout

* `Cargo.toml`, `Cargo.lock`: Rust 2024 workspace manifest and lockfile.
* `crates/substrate-core/`: Pure, `#![forbid(unsafe_code)]` library covering Sports 1 to 7 + integration tests (`tests/sport1_to_3.rs`, `tests/sport4_to_7.rs`).
* `crates/substrate-cli/`: Single-binary CLI + local Axum HTTP server with embedded 4-pane HTML workbench (`ui.html`).
* `training/`: Python QLoRA + Rosetta `vec2vec` training kit ready for Google GPU runs (kept in Python intentionally).
* `src/` & `package.json`: Superseded early Node.js prototype (kept for historical reference only; contains an early paid-relationship match proxy that was intentionally removed from the Rust core).
* `EINDBEELD.md`, `TECHNIEKLADDER.md`, `REVIEW_LOG.md`, `LICENSE`.

---

## License

MIT. See [LICENSE](LICENSE).
