# Substrate Multi-Model Review Log

Every core module in the Rust workspace (`crates/substrate-core`, `crates/substrate-cli`) went through adversarial multi-model review gates comparing code against `EINDBEELD.md` and `TECHNIEKLADDER.md`.

Reviewers used:
- **OpenAI Codex (`gpt-6.2-astra`, reasoning effort `high`)**: architecture, red-team, full code audit, and plan-alignment/honesty audit.
- **Claude Opus**: deep Rust type-safety, invariant design, and domain-model review.
- **Grok 4.7 (`xhigh`)**: adversarial attack-surface stress-test on Sports 4 to 7.

---

## Stage 0: Architecture & Invariant Blueprint (Before Coding)

Reviewers: Codex Architect, Codex Red-Team, Claude Opus.

Key design decisions locked before writing Rust:
- `#![forbid(unsafe_code)]`, `edition = "2024"`, `resolver = "3"`, and `overflow-checks = true` in both `dev` and `release` profiles.
- Exact integer lattices (`Micrometer(i64)`, `Cent(i64)`, `EpochDay(i64)`, `MilliCount(i64)`) with zero floats anywhere in canonical hashing or money arithmetic.
- Strict three-book on-disk layout (`Stukken/`, `Bron/`, `Mandaat/`, `Gevolg/`, `Werkblad.txt`, `manifest.sha256`, disposable `.substrate-cache/`) readable without Substrate installed.
- Anti-chatbot 4-pane workbench served strictly on `127.0.0.1` with Host/Origin DNS-rebinding guards.

---

## Gate 1: Sports 1 to 3 Deep Audit (Fixed & Verified)

Reviewers: Codex (`gpt-6.2-astra` `high`) and Claude Opus.

| Severity | Finding | Fix Landed |
|---|---|---|
| P0 | `Cent(i128)` failed `serde_json` round-trip (`i128` serialization mismatch) | Switched `Cent` to `i64` with checked arithmetic and explicit `format_eur()` handling negative amounts |
| P0 | `SourceSpan::reverify` trusted deserialized `is_quoted_reply` and line number (quote whitewashing) | Made `SourceSpan` private-field + `#[serde(try_from)]`; `reverify()` recomputes line number and quoted-reply state (including Outlook headers) |
| P0 | `add_stuk` could overwrite an existing source file; `rename` race between concurrent first writers | Refused differing bytes under same filename (`ImmutableSourceExists`); switched initial creation to race-free `OpenOptions::create_new(true)` |
| P0 | `fold_deeds` ignored causal `parents` for `Open`/`Sluit`/`Heropen` and had no external authority check | Added external `Authorities`, transitive `causal_heads` resolution, re-closing after reopening, and authorized `Herroep` |
| P0 | `Klasse1Blad` and `VerifiedPayee` could be forged via JSON; internal `Herroep` did not block export | Removed `Deserialize`, made fields private, enforced ISO-13616 IBAN mod-97, checked internal `Herroep` before exporting shared fields, and generated minimal valid UBL-2.1 XML |
| P0 | `BankNotary` could be cloned (replay) and lost consumed tokens across restart | Removed `Clone`, added `save_state` / `load_state`, required bound `VopAttestation` + `BankBookingProof`, and verified `TrustedChannelSwapAuth` |
| P1 | `verify_manifest` was one-way (missed added/removed files); 12-hex deed filenames could collide; cache write could follow symlinks | Two-way manifest verification, full 64-hex deed filenames, full-path symlink refusal, and `write_cache_file` using atomic no-symlink writes |

---

## Gate 2: Sports 4 to 7, CLI, Honesty & Cross-Cutting Audit (Fixed & Verified)

Reviewers: Codex Lead #1 (full code audit), Codex Lead #2 (direction & honesty audit), Claude Opus, Grok 4.7 (`xhigh`).

| Severity | Finding | Fix Landed |
|---|---|---|
| P0 | `CapacityRegistry::commit_atomic` accepted partial subsets, did not detect overlapping time windows, and allowed forged deserializable `CommitCert` or cloned/direct `PetriExecution` | `commit_atomic` now takes `&OpenPetriNet`, validates `validate_zero_boundary_waste` (including `step.residual_place`), requires exact `required == held`, checks `CapacityKey::overlaps` across and within transactions, makes `CommitCert` non-deserializable with private fields, makes `PetriExecution` non-clonable with `pub(crate) fn start`, records `aborted_txs`, and enforces single execution via `start_execution` |
| P0 | `clear_debt_cycles` used `debug_assert_eq!` (stripped in release), allowed `amount <= 0` / `from == to`, and used exponential DFS backtracking | Rejects `amount <= 0` and `from == to` upfront, uses polynomial DFS (tested on 25-node dense DAG), and enforces runtime `ConservationViolated` check in release |
| P0 | `Klasse1Blad` could re-export a `Heropend` workpart as active `AFSPRAAK`, allow negative UBL amounts, or export with broken spans | `build_with_authorities` verifies `reconstruct` has zero `span_verification_errors`, blocks `Heropend`/`Verzacht`/`Conflict`, verifies `full_view.scope == shared_view.scope`, and `render_minimal_ubl_xml` rejects `amount <= 0` |
| P0 | `reconstruct_with_authorities` recorded broken source spans but still folded those deeds into state | Quarantines broken-span deeds out of `verified_deeds` before `fold_deeds` |
| P0 | `RecoveryReserve::absorb_failure` accepted negative `Cent` (inflating reserve), `ReopenPetition` self-certified `causal_link_confirmed`, and Phase 2 trusted re-supplied party names | Rejected `<= 0` amounts and `share_bps > 10_000`; split independent `InvestigationVerdict` from `ReopenPetition`; added two-phase `ReopenLedger` (`grant_immediate_protection` -> `finalize_investigation`) storing the immutable Phase-1 petition and verifying exact match on Phase 2 with shortfall recording |
| P0 | `PlatonischKompas::advance_generation` could flip an axis direction; missing axis defaulted to `0` on `LowerIsBetter` | `advance_generation` returns `Result` and refuses direction reversal; missing measurements return `Incomparable`; internal case-variant conflicts rejected; active compass axes cannot be marked fallow |
| P0 | `BankNotary` only deduplicated `reference_token`, not `bank_tx_id`, and returned receipt before save | Added `consumed_bank_tx_ids` tracking and `verify_and_settle_persisted` saving state before returning the receipt |
| P1 | `TidalAtlas` k-anonymity diff leak on single-contributor withdrawal; reopened counterexample lifted k-threshold on voluntary data | Added `with_min_k_contributors(k)` keeping voluntary cells strictly gated on `>= k` distinct voluntary contributors even when a reopened counterexample shares the anchor |
| P1 | `substrate analyze <raw_dir>` created `Stukken/` and returned calm-empty on plain folders; `"revisie B vervalt niet"` triggered false revision finding | `list_stukken_with_skipped` reads plain `.txt`/`.md`/`.eml`/`.csv`/`.log`/`.json`/`.xml` folders without mutating them; reports `scanned_files`/`skipped_files`; never reports calm when 0 files scanned; expanded negation filter |
| P1 | `Origin` header check allowed `http://localhost.evil.com` or invalid UTF-8; CLI `--port` silently fell back; temp dirs could leak on error | Required `Host` header, exact `origin == format!("http://{host}")` (rejecting non-UTF-8), `TempDirGuard` RAII cleanup, `spawn_blocking`, and strict `--port` parsing |
| P1 | End-to-end zero-throwaway link between Sport 2, Sport 7, Sport 6 humus, and Sport 1 was untested | Added `analyze_dossier_with_humus` and `end_to_end_zero_throwaway_chain_and_plain_folder_honesty` integration test |

---

## Remaining Open Production Boundaries (Explicitly Documented)

To keep the repository 100% honest, the following boundaries are open by design at this stage and documented in `README.md`:
- **Local vs. Distributed (Sports 3 to 7):** Sports 1 to 3 enforce on-disk file, hash, span, manifest, and membrane invariants locally. Sports 4 to 7 are verified, hardened **in-process Rust domain kernels**; multi-node networking, live PSD2/VoP bank API integration, and cryptographic external identities come in the next engineering phase.
- **Document formats:** The Sport 1 Rust workbench currently scans UTF-8 text files (`.txt`, `.md`, `.eml`, `.csv`, `.log`, `.json`, `.xml`). Native PDF/OCR/spreadsheet extraction is not yet implemented in Rust.
- **Local AI Model Training:** `training/` remains in Python for Google GPU QLoRA + Rosetta `vec2vec` runs; no pre-trained model weights are bundled in this repo yet.
