# How to Test Substrate Locally (Zero Cloud, Zero API Keys)

Substrate is built so you can test the entire company OS, the vector space matcher, the modular System Tree, and true multi-node federation right on your own laptop in seconds.

---

## 1. Automated Verification Suite (1 Command)

Run everything at once (unit tests, module cascades, 3-node live HTTP federation simulation, and the 120-company Meetbank benchmark):

```bash
npm run verify
```

Or run each layer individually:

| Command | What it proves |
|---|---|
| `npm test` | All unit and integration tests (vector synonyms, hard exclusions, Sybil-proof UBO quota, zero-leak receipts, double-blind mandates, module dependency rules, cross-module event cascades). |
| `npm run sim` | Spins up **3 physically separate Substrate HTTP nodes** on local ports, runs real peer discovery via `/.well-known/substrate.json`, local private matching, cross-node zero-leak handshakes, OpenOS Deadman Stop, and Intent Synthesis. |
| `npm run bench` | **Substrate Meetbank (Efficiency Ratchet):** benchmarks 120 synthetic companies + 500 cold pitches + 100x Sybil collusion with p50/p95 latency, noise (stddev), and memory RSS against `bench/baseline.json`. |

---

## 2. Live Interactive Browser Test (10 Seconds)

Start a local node:

```bash
npm start
```

Open `http://localhost:3141` and walk through these five hands-on checks:

1. **OpenOS Intent Bar (No Folders):** Type *"Laat mijn open geldlekken zien"* or *"Zoek een SOC partner voor week 12"* into the top intent bar. Substrate synthesizes a live view across Ledger, Work, Capacity, and Network, and lets you **Pin** it for continuity.
2. **One-Root Event Cascade (`Operations` tab):** Click **Complete** on the open out-of-scope ticket -> Ledger automatically drafts an invoice. Click **Bank Reconcile** on an unpaid invoice -> Network automatically adds verified repeat proof and updates your UBO quota.
3. **Modular System Tree (`System Tree` tab):** Toggle modules on and off. Notice that uninstalling `ledger` while `network` is active is blocked by dependency safety, while installing `federation` automatically brings in what it needs.
4. **Zero-Leak Quiet Front Door (`Quiet Front Door` tab or `/door/veluwe-cloud`):** Submit pure WordPress spam, then submit a real ISO-27001 SOC offer. Confirm that the sender receives the exact same neutral receipt every time while your private filter log separates them.
5. **1-Click Viral Partner Loop (`Morning View` tab):** Click **Send 1-click request** on a card, open the generated `/reply/:token` page in a new tab (no login required), click **Yes**, and watch a new joint project appear automatically inside `Work`.

---

## 3. Run Two Real Independent Nodes Side-by-Side on Your Laptop

Want to watch two separate company servers handshake over real HTTP? Open two terminals:

**Terminal 1 (Node A on port 3141):**
```bash
PORT=3141 npm start
```

**Terminal 2 (Node B on port 3142, separate local database):**
```bash
PORT=3142 SUBSTRATE_DATA=./data/node-b.json npm start
```

Now open `http://localhost:3141`, go to **Federation**, enter `http://localhost:3142`, and click **Discover Peer**. Node A fetches `http://localhost:3142/.well-known/substrate.json`, runs private vector matching locally, and lets you fire a real cross-node handshake directly to Node B's Quiet Front Door.

---

## 4. Run 100% Local Open-Weights LLMs on a 16 GB VRAM Laptop (Zero Cloud Calls)

Substrate enforces a **local-only invariant** in `src/kernel/local-llm.js`: any non-loopback LLM host is blocked by default so private invoices, emails, and M&A truths never leave your machine.

On a 16 GB VRAM machine with [Ollama](https://ollama.com):

```bash
ollama pull qwen3.5:9b
ollama pull gemma4:12b
ollama pull bge-m3

# Compare installed local models head-to-head on Dutch & English extraction + negations:
npm run bench:llm

# Start Substrate using your winning local model:
SUBSTRATE_CHAT_MODEL=qwen3.5:9b npm start
```

The top header badge switches automatically from `100% Local-Only (Deterministic)` to `100% Local Ollama (qwen3.5:9b)`.

