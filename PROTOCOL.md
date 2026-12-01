# Substrate Wire Protocol (The LLM-Graph Protocol)

Instead of one giant central AI owning the economy, Substrate forms an **LLM-Graph**: millions of small, locally trained company models connected as peers.

Communication between nodes uses exactly **four verbs**. Today they travel as signed JSON over HTTPS (v0.3); the exact same four verbs are designed to carry aligned vectors (`vec2vec`) and task-scoped **Cache-to-Cache (C2C)** projections as local models evolve.

```mermaid
flowchart LR
    A["Company A Local LLM"] -->|"1. PULSE (public capabilities)"| B["Company B Local LLM"]
    A -->|"2. KNOCK (flow + proof)"| B
    B -->|"Always constant neutral ACK"| A
    B -->|"3. CHAIN (A -> B -> D -> C slice)"| C["Company C & D Local LLMs"]
    A <-->|"4. SEAL (verified delivery & learning)"| C
```

---

## The Four Verbs

### 1. `PULSE` (Public Heartbeat)
* **Where:** `GET /.well-known/substrate.json` (passively mirrored by peers).
* **Carries:** Explicitly public capability summaries, coarse skill vectors (alignable across heterogeneous model families via `vec2vec`), time windows, region, and certifications.
* **Never carries:** Private demand, margins, rates, internal alerts, or confidential M&A intent.

### 2. `KNOCK` (Quiet Handshake)
* **Where:** `POST /api/door/:slug`
* **Carries:** A signed envelope containing a specific `Flow` (what, when, where, constraints), verifiable repeat-delivery proof (UBO-grouped, bank-reconciled), and optionally a task-scoped C2C projection.
* **Invariant response:** The receiving node **always** replies with an identical neutral `ACK` (`status: "received"`), independent of internal verdict or timing. Zero bits leaked.

### 3. `CHAIN` (Multi-Hop Operator Composition)
* **Purpose:** Connects 3 or more companies (`A -> B -> D -> C`) when tensor contraction finds a multi-step chain that resolves a shortage or unlocks an unexplored joint offer.
* **Privacy rule:** Each company in the chain sees only its own link (`incoming flow -> your operator -> outgoing flow + window`) until every required participant clicks **Yes**. Only on unanimous consent do the full chain contacts open together.

### 4. `SEAL` (Mutual Confirmation & Local Learning)
* **Purpose:** After real delivery and reconciled payment without dispute, both local nodes record a verifiable completion trace in their own memory.
* **Effect:** Increases verified repeat proof and Sybil-proof earned quota (`Q = 3 + min(12, floor(D / 2))`) across the LLM-Graph without any central rating authority or paid reviews.
