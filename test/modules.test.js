import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createSubstrateRuntime } from '../src/modules/index.js';
import { completeWorkItem, createWorkItem } from '../src/modules/work.js';
import { reconcileInvoice } from '../src/modules/ledger.js';
import { logCapacitySlot } from '../src/modules/capacity.js';
import { createSeedState } from '../src/store.js';
import { createSubstrateServer } from '../src/server.js';
import { computeEarnedQuota, findDemandSupplyMatches } from '../src/engine.js';

test('Module registry enforces dependencies on install and blocks unsafe uninstall', () => {
  const { registry } = createSubstrateRuntime();
  const company = { id: 'cmp_min', installedModules: ['quiet-door'] };

  // Installing network pulls in its required peers (ledger, capacity)
  const inst = registry.install(company, 'network');
  assert.ok(company.installedModules.includes('ledger'));
  assert.ok(company.installedModules.includes('capacity'));
  assert.ok(company.installedModules.includes('network'));
  assert.ok(inst.added.includes('network'));

  // Trying to uninstall ledger while network is installed must fail loudly
  assert.throws(
    () => registry.uninstall(company, 'ledger'),
    /Cannot uninstall "ledger" while required by: network/
  );

  // Removing network first makes ledger uninstallable
  registry.uninstall(company, 'network');
  registry.uninstall(company, 'ledger');
  assert.equal(registry.isInstalled(company, 'ledger'), false);
});

test('Cross-module cascade: Work completion -> Ledger draft invoice -> Bank reconcile -> Network proof & quota', () => {
  const state = createSeedState();
  const { bus, registry } = createSubstrateRuntime();
  const company = state.companies.find((c) => c.id === 'cmp_nordic_cloud');

  const initialInvoices = company.invoices.length;
  const initialProofs = company.proofs.length;

  // 1. Create and complete an out-of-scope work item for a brand new distinct UBO client
  const created = createWorkItem(
    company,
    {
      title: 'Emergency Azure AD recovery',
      clientName: 'Stichting Nieuwe Zorg',
      clientUbo: 'ubo_nieuwe_zorg_distinct',
      service: 'Azure Recovery',
      hours: 10,
      hourlyRate: 130,
      outOfScope: true,
    },
    { bus, state, registry }
  );

  const completed = completeWorkItem(company, created.item.id, { bus, state, registry });
  assert.equal(completed.item.status, 'done');
  assert.equal(company.invoices.length, initialInvoices + 1);

  const draftInv = company.invoices[0];
  assert.equal(draftInv.amount, 1300);
  assert.equal(draftInv.status, 'draft');

  // 2. Bank-reconcile that draft invoice -> triggers Network verified proof automatically
  const beforePartners = computeEarnedQuota(company, state.companies).distinctVerifiedPartners;
  const reconciled = reconcileInvoice(company, draftInv.id, { bus, state, registry });
  assert.equal(reconciled.invoice.bankReconciled, true);
  assert.equal(company.proofs.length, initialProofs + 1);

  const afterPartners = computeEarnedQuota(company, state.companies).distinctVerifiedPartners;
  assert.equal(afterPartners, beforePartners + 1);
});

test('Capacity shortage logged in Capacity module immediately surfaces vector-matched supplier', () => {
  const state = createSeedState();
  const { bus, registry } = createSubstrateRuntime();
  const brabant = state.companies.find((c) => c.id === 'cmp_brabant_dairy');

  logCapacitySlot(
    brabant,
    {
      kind: 'shortage',
      resourceName: 'Export Logistics',
      title: 'Temperature-controlled pallet freight to Hamburg',
      hours: 16,
      weekStart: 12,
      weekEnd: 15,
      remoteOk: true,
    },
    { bus, state, registry }
  );

  const matches = findDemandSupplyMatches(brabant, state);
  assert.ok(matches.some((m) => m.supplierId === 'cmp_rijn_logistics'), 'Expected Rijn Koellogistiek match from newly logged capacity shortage');
});

test('Full HTTP end-to-end: module toggle, work->ledger->network cascade, 1-click reply->work project, and JSON export', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'substrate-mod-test-'));
  const dataPath = path.join(tmpDir, 'substrate.json');
  const server = createSubstrateServer({ dataPath });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Claim a brand new company with minimal modules (quiet-door only)
    const created = await fetch(`${base}/api/companies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Modular Test Studio',
        sector: 'Software Engineering',
        region: 'NL',
        installedModules: ['quiet-door'],
      }),
    }).then((r) => r.json());

    const cid = created.company.id;
    assert.deepEqual(created.company.installedModules, ['quiet-door']);

    // 2. Trying to create work when work module is uninstalled returns 400
    const blockedWork = await fetch(`${base}/api/companies/${cid}/work`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Should fail' }),
    });
    assert.equal(blockedWork.status, 400);

    // 3. Install work + network (which auto-installs ledger & capacity)
    await fetch(`${base}/api/companies/${cid}/modules/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moduleId: 'work' }),
    });
    const netInstall = await fetch(`${base}/api/companies/${cid}/modules/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moduleId: 'network' }),
    }).then((r) => r.json());
    assert.ok(netInstall.installed.includes('ledger'));
    assert.ok(netInstall.installed.includes('capacity'));

    // 4. Complete work item -> auto-draft invoice -> bank-reconcile -> verify event log & export
    const workRes = await fetch(`${base}/api/companies/${cid}/work`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'API hardening sprint',
        clientName: 'Delta Robotics',
        hours: 12,
        hourlyRate: 150,
        outOfScope: true,
      }),
    }).then((r) => r.json());

    const compRes = await fetch(`${base}/api/companies/${cid}/work/${workRes.item.id}/complete`, {
      method: 'POST',
    }).then((r) => r.json());
    const ledgerEffect = compRes.effects.find((e) => e.module === 'ledger');
    assert.equal(ledgerEffect.amount, 1800);

    const recRes = await fetch(`${base}/api/companies/${cid}/invoices/${ledgerEffect.invoiceId}/reconcile`, {
      method: 'POST',
    }).then((r) => r.json());
    assert.ok(recRes.effects.some((e) => e.module === 'network'));

    // 5. Partner confirms 1-click reply on Veluwe Cloud -> auto-creates joint project in Work!
    const veluweState = await fetch(`${base}/api/state?companyId=cmp_nordic_cloud`).then((r) => r.json());
    const beforeWorkCount = veluweState.activeCompany.workItems.length;
    const card = veluweState.cards[0];
    const dec = await fetch(
      `${base}/api/companies/cmp_nordic_cloud/cards/${encodeURIComponent(card.id)}/decide`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision: 'yes',
          title: card.title,
          body: card.body,
          targetCompanyId: card.targetCompanyId,
          targetCompanyName: card.targetCompanyName,
        }),
      }
    ).then((r) => r.json());

    const replyRes = await fetch(`${base}/api/reply/${dec.replyLink.token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ choice: 'yes', note: 'Confirmed' }),
    }).then((r) => r.json());
    assert.ok(replyRes.effects.some((e) => e.module === 'work' && e.action === 'created_joint_project'));

    const veluweAfter = await fetch(`${base}/api/state?companyId=cmp_nordic_cloud`).then((r) => r.json());
    assert.equal(veluweAfter.activeCompany.workItems.length, beforeWorkCount + 1);

    // 6. Export full company graph (anti-lock-in)
    const exported = await fetch(`${base}/api/companies/${cid}/export`).then((r) => r.json());
    assert.equal(exported.schema, 'substrate/0.2');
    assert.equal(exported.company.invoices.length, 1);
    assert.equal(exported.company.proofs.length, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
