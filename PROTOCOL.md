# Substrate Wire Protocol (The LLM-Graph Protocol)

Instead of one giant central AI owning the economy, Substrate forms an **LLM-Graph**: sovereign local company nodes connected as peers, operating in tandem with Modern People (`pietbaudoinsarvi-pixel/modern-people`).

Communication between nodes uses exactly **four verbs**. Today they travel as signed JSON/file envelopes (and evolve toward HTTPS peer endpoints at `/.well-known/substrate.json`, aligned `vec2vec` bridges, and task-scoped projections as local models mature).

*Engineering status note:* The Rust 2024 core (`crates/substrate-core/`) enforces local books, `Klasse1Blad`, Merkle-DAG `BoundaryDag`, and `BankNotary` on disk; live multi-node HTTPS transport for these four verbs is the next engineering milestone (April 2027). The superseded early Node.js prototype in `src/engine.js` still contains legacy quota code (`computeEarnedQuota`) that is intentionally retired from this protocol specification and excluded from the Rust core.

```mermaid
flowchart LR
    A["Company A Local Node"] -->|"1. PULSE (public & Named Silence fields only)"| B["Company B Local Node"]
    A -->|"2. KNOCK (request + counterpart field / proof)"| B
    B -->|"Always constant neutral ACK"| A
    B -->|"3. CHAIN (A -> B -> D -> C slice, no gaze transfer)"| C["Company C & D Local Nodes"]
    A <-->|"4. SEAL (verified deed, paid or money-free)"| C
```

---

## Core Protocol Invariants

1. **Named Silence (`Waarde / Stilte / Gat`):** Every agreed schema field in an Open Book holds either a source-verified `Waarde`, an authorized `Stilte` (fixed reason + `EpochDay` reopening date), or a visible `Gat`. Nothing opens automatically on a reopening date; the question may simply be raised again.
2. **Role-Appropriate Symmetric Gaze:** Public product, provenance, and repair fields are freely readable. Requesting extra operational insight requires the requester to present the agreed counterpart field from their own book (same field for equal roles; pre-agreed role pair for asymmetric roles such as buyer/bank/insurer/government vs. craftsperson). Solo craftspeople never expose personal income as margin.
3. **Human Illegibility Boundary (`&PubliekBoek`):** Personal worker identifiers, individual wages, schedules, sick leave, and personal notes are rejected at the export type boundary and never travel on the wire.
4. **No Payment-History Quotas & Contestable Refusals:** Legacy earned-quota formulas (`Q = 3 + min(12, floor(D / 2))`) and mandatory bank-history gates are permanently removed. Spam and unsolicited load are controlled locally by recipient preferences, rate limits, and explicit revocable mandates. Any refusal or exclusion with impact on a party emits a private, contestable decision receipt with a paper-compatible return code.

---

## The Four Verbs

### 1. `PULSE` (Public Heartbeat)
* **Where:** `GET /.well-known/substrate.json` (passively mirrored by peers; offline file export always remains valid).
* **Carries:** Explicitly public `&PubliekBoek` fields only: capabilities, repair documentation, provenance, coarse skill vectors, time windows, region, and `NamedSilence` markers where fields are intentionally closed.
* **Never carries:** Personal employee data, private demand, unagreed internal margins, or confidential strategy.

### 2. `KNOCK` (Quiet Handshake & Symmetric Gaze Request)
* **Where:** `POST /api/door/:slug` (or signed offline file envelope).
* **Carries:** A signed envelope containing a specific `Flow` (what, when, where, constraints), task-scoped proof (sample work, delivery proof, or reference, never requiring bank-history quotas), and when extra insight is requested, the requester's own counterpart field plus explicit purpose.
* **Invariant response:** The receiving node **always** replies with an identical neutral `ACK` (`status: "received"`), independent of internal verdict or timing. Zero bits leaked.

### 3. `CHAIN` (Multi-Hop Operator Composition)
* **Purpose:** Connects 3 or more nodes (`A -> B -> D -> C`) when an Open Petri Net finds a multi-step chain that resolves a shortage, routes a residual stream, or unlocks a joint offer.
* **Privacy & Gaze Rule:** Each node sees only its own link (`incoming flow -> your operator -> outgoing flow + window`) until every required participant confirms. **Gaze permissions never transitively pass through `CHAIN`**: insight granted between `A` and `B` never grants `C` the right to inspect `A`.

### 4. `SEAL` (Mutual Confirmation, Paid or Money-Free)
* **Purpose:** After real delivery, repair, or handoff without unresolved dispute, both local nodes record a verifiable completion trace in `Gevolg/`. Works identically for invoiced work (`Some(EuroSpan)`, honoring clean invoice freedom) and money-free collaboration (`None`).
* **Effect:** Strengthens verifiable local proof, feeds optional anonymized humus into the Open Atlas, and preserves the offline return code for future second-time repair or reopening, with zero central ratings, leaderboards, or paid reviews.
