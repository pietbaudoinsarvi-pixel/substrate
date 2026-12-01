# Substrate System Tree Architecture

## One Root, Modular Branches

Most companies run 10 to 25 disconnected software tools: a CRM for contacts, a ticketing system for work, a spreadsheet for planning, an accounting tool for invoices, an inbox for requests, and separate tools for outreach. Each tool traps a fragment of the company in its own database.

Substrate replaces that fragmentation with **one shared root (the Substrate Kernel)** and a **modular tree of installable capabilities**. Every company activates only the modules it actually needs today, and adds more with a single click as it grows, without data migrations or brittle integrations.

```mermaid
flowchart TD
    ROOT["Substrate Kernel: Unified Entity Graph, Commitments, Event Bus, Vector Space"]

    ROOT --> M1["quiet-door: Inbound Mail, Web & Phone Shield"]
    ROOT --> M2["ledger: Invoices, Bank Reconciliation & Own-Data Leaks"]
    ROOT --> M3["work: Projects, Tasks & Out-of-Scope Detection"]
    ROOT --> M4["capacity: People, Rosters, Machines & Idle Hours"]
    ROOT --> M5["relations: Customers, Partners & 1-Click Quotes"]

    M2 --> M6["network: Mycelium Vector Matching & Double-Blind M&A"]
    M4 --> M6
    M5 --> M6

    M1 --> M7["autonomy: Calm Morning View (Max 3 Cards) & Earned Autonomy"]
    M2 --> M7
    M3 --> M7
    M6 --> M7
```

---

## Why One Unified System Changes Everything

Because every module reads and writes to the same root graph and subscribes to the same internal Event Bus, work flows automatically across boundaries that normally require manual re-typing:

```mermaid
flowchart LR
    W["Work Module: Out-of-scope ticket closed"] -->|"event: work.billable_completed"| L["Ledger Module: Draft invoice & leak alert"]
    L -->|"event: ledger.payment_reconciled"| N["Network Module: Repeat proof & UBO quota updated"]
    C["Capacity Module: Idle hours or shortage logged"] -->|"event: capacity.updated"| V["Vector Space: Demand/Supply vectors recomputed"]
    V --> A["Autonomy Module: Calm Morning Card surfaced"]
    A -->|"Human clicks Yes"| R["Relations Module: Account-free 1-click partner link"]
    R -->|"Partner replies Yes"| W2["Work Module: New joint project ready"]
```

---

## Modularity Rules (Install Only What You Need)

1. **Zero forced bloat:** A solo founder can activate only `quiet-door` + `autonomy`. An IT service firm activates `quiet-door`, `ledger`, `work`, `capacity`, `relations`, `network`, and `autonomy`.
2. **Explicit dependency tree:** Modules declare their required peers (for example, `network` builds on `ledger` and `capacity` signals, though it degrades gracefully if optional modules are off).
3. **Tenant isolation by default:** Every entity, event, and module toggle belongs to a single company (`companyId`). Cross-company visibility happens strictly through explicit network rules: zero-leak receipts on inbound, verified non-price proof on outbound, and mutual opt-in on double-blind mandates.
4. **Open and portable:** The entire company graph exports cleanly as JSON and exposes a standard discovery manifest at `/.well-known/substrate.json`.
