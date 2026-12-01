import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createSubstrateServer } from '../src/server.js';
import { createSeedState } from '../src/store.js';
import { assertActionAllowed, resumeFromDeadman, triggerDeadmanStop } from '../src/kernel/deadman.js';

test('OpenOS Deadman Switch halts autonomous actions and blocks autonomy escalation until explicitly resumed', () => {
  const company = { id: 'cmp_dm', autonomyLevel: 2 };
  triggerDeadmanStop(company, 'Test halt');
  assert.equal(company.autonomyLevel, 0);
  assert.throws(() => assertActionAllowed(company, { autonomous: true }), /Deadman stop is active/);

  resumeFromDeadman(company);
  assert.equal(company.autonomyLevel, 0);
  assert.doesNotThrow(() => assertActionAllowed(company, { autonomous: true, euroAmount: 500 }));

  // Exceeding hard daily euro cap fails loudly
  assert.throws(() => assertActionAllowed(company, { autonomous: true, euroAmount: 99999 }), /euro cap exceeded/);
});

test('OpenOS Intent Synthesizer generates dynamic views across modules and supports pinning for continuity', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'substrate-openos-'));
  const dataPath = path.join(tmpDir, 'substrate.json');
  const server = createSubstrateServer({ dataPath });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Synthesize cash/revenue leak view in Dutch
    const fin = await fetch(`${base}/api/companies/cmp_nordic_cloud/intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent: 'Laat mijn open facturen en geldlekken zien' }),
    }).then((r) => r.json());
    assert.match(fin.view.title, /Cash & Revenue Leaks/);
    assert.ok(fin.view.widgets.length >= 2);

    // 2. Pin the synthesized view for continuity
    const pin = await fetch(`${base}/api/companies/cmp_nordic_cloud/views`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: fin.view.title, intent: fin.view.intent }),
    }).then((r) => r.json());
    assert.equal(pin.savedViews.length, 1);

    // 3. Deadman stop via HTTP blocks autonomy escalation
    await fetch(`${base}/api/companies/cmp_nordic_cloud/deadman/stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Safety audit' }),
    });
    const blockedAutonomy = await fetch(`${base}/api/companies/cmp_nordic_cloud/autonomy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ level: 2 }),
    });
    assert.equal(blockedAutonomy.status, 400);

    // 4. Resume cleanly
    const resumed = await fetch(`${base}/api/companies/cmp_nordic_cloud/deadman/resume`, { method: 'POST' });
    assert.equal(resumed.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('True 2-node HTTP federation discovers remote peer manifest and runs local private vector matching', async () => {
  const fullSeed = createSeedState();
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'substrate-peer-a-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'substrate-peer-b-'));

  const serverA = createSubstrateServer({
    dataPath: path.join(dirA, 'a.json'),
    initialState: { version: '0.3.0', companies: [fullSeed.companies[0]], peers: [], eventLog: [], inboundLog: [], mandates: [], replyLinks: [] },
  });
  const serverB = createSubstrateServer({
    dataPath: path.join(dirB, 'b.json'),
    initialState: { version: '0.3.0', companies: [fullSeed.companies[1]], peers: [], eventLog: [], inboundLog: [], mandates: [], replyLinks: [] },
  });

  await new Promise((resolve) => serverA.listen(0, '127.0.0.1', resolve));
  await new Promise((resolve) => serverB.listen(0, '127.0.0.1', resolve));
  const urlA = `http://127.0.0.1:${serverA.address().port}`;
  const urlB = `http://127.0.0.1:${serverB.address().port}`;

  try {
    const disc = await fetch(`${urlA}/api/peers/discover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ peerUrl: urlB }),
    }).then((r) => r.json());

    assert.equal(disc.peer.doors[0].slug, 'ijssel-cyber');

    const stA = await fetch(`${urlA}/api/state?companyId=cmp_nordic_cloud`).then((r) => r.json());
    assert.ok(stA.peerMatches.length >= 1);
    assert.equal(stA.peerMatches[0].targetSlug, 'ijssel-cyber');
  } finally {
    await new Promise((resolve) => serverA.close(resolve));
    await new Promise((resolve) => serverB.close(resolve));
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  }
});
