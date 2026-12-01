import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  NEUTRAL_RECEIPT_MESSAGE,
  checkHardConstraints,
  computeEarnedQuota,
  evaluateDoubleBlindMandates,
  findDemandSupplyMatches,
  findSynergyMatches,
  generateMorningCards,
  ingestRawFootprint,
  receiveColdInbound,
} from '../src/engine.js';
import { createSeedState } from '../src/store.js';
import { createSubstrateServer } from '../src/server.js';
import { cosineSimilarity, embedLocal, projectNetwork2D } from '../src/vector.js';

test('Vector space maps cross-language synonyms close together', () => {
  const dutch = embedLocal('hygienisch RVS lassen voor voedingsindustrie en zuivelmachines');
  const english = embedLocal('hygienic stainless steel welding for food and dairy processing');
  const unrelated = embedLocal('social media marketing agency for fashion influencers');

  const relatedSim = cosineSimilarity(dutch, english);
  const unrelatedSim = cosineSimilarity(dutch, unrelated);

  assert.ok(relatedSim > 0.55, `Expected high cross-language similarity, got ${relatedSim}`);
  assert.ok(relatedSim > unrelatedSim + 0.35, `Expected related (${relatedSim}) >> unrelated (${unrelatedSim})`);
});

test('Layer 1 hard constraints reject time-window mismatch and hard exclusions despite vector overlap', () => {
  const demand = {
    title: 'Web application engineers',
    description: 'Need TypeScript engineers in week 12',
    skills: ['software', 'typescript'],
    exclude: ['WordPress'],
    requiredCerts: ['ISO-27001'],
    weekStart: 12,
    weekEnd: 13,
    region: 'NL',
    remoteOk: true,
  };

  const blockedExclusion = checkHardConstraints(
    demand,
    { title: 'WordPress and TypeScript agency', description: 'Fast WordPress sites', skills: ['wordpress'], weekStart: 12, weekEnd: 14, region: 'NL', remoteOk: true },
    { name: 'WP Studio', certifications: ['ISO-27001'] }
  );
  assert.equal(blockedExclusion.passed, false);
  assert.ok(blockedExclusion.reasons.some((r) => r.includes('WordPress')));

  const blockedWindow = checkHardConstraints(
    demand,
    { title: 'TypeScript backend team', description: 'Node APIs', skills: ['typescript'], weekStart: 16, weekEnd: 18, region: 'NL', remoteOk: true },
    { name: 'Clean Code BV', certifications: ['ISO-27001'] }
  );
  assert.equal(blockedWindow.passed, false);
  assert.ok(blockedWindow.reasons.some((r) => r.includes('Time window')));
});

test('Earned quota is Sybil-proof: colluding A <-> B paying each other 100 times earn zero extra cold quota', () => {
  const nowIso = new Date().toISOString();
  const proofs = Array.from({ length: 100 }, (_, i) => ({
    id: `p_${i}`,
    counterpartyId: 'cmp_b',
    counterpartyUbo: 'ubo_b',
    bankReconciled: true,
    credited: false,
    paidAt: nowIso,
  }));

  const companyA = { id: 'cmp_a', uboGroup: 'ubo_a', proofs, coldQuotaUsed: 0 };
  const companyB = { id: 'cmp_b', uboGroup: 'ubo_b', proofs: [], coldQuotaUsed: 0 };

  const quota = computeEarnedQuota(companyA, [companyA, companyB]);
  assert.equal(quota.distinctVerifiedPartners, 1);
  assert.equal(quota.monthlyAllowance, 3); // 3 + floor(1/2) = 3 -> zero extra quota from collusion!
});

test('Quiet Front Door returns identical neutral receipt for spam and real fit (zero bits leaked)', () => {
  const state = createSeedState();

  const spamRes = receiveColdInbound(state, 'veluwe-cloud', {
    senderOrg: 'SpamCorp',
    senderEmail: 'spam@spamcorp.example',
    proposal: 'Buy our WordPress SEO links and cold calling list today!',
  });

  const fitRes = receiveColdInbound(state, 'veluwe-cloud', {
    senderOrg: 'TrueSOC BV',
    senderEmail: 'ops@truesoc.example',
    proposal: 'ISO-27001 certified 24/7 SOC SIEM monitoring and NIS2 incident response for healthcare clinics available weeks 11 to 15.',
  });

  assert.equal(spamRes.statusCode, 202);
  assert.equal(fitRes.statusCode, 202);
  assert.equal(spamRes.receipt.status, 'received');
  assert.equal(fitRes.receipt.status, 'received');
  assert.equal(spamRes.receipt.message, NEUTRAL_RECEIPT_MESSAGE);
  assert.equal(fitRes.receipt.message, NEUTRAL_RECEIPT_MESSAGE);

  // Internally, however, the backend classified them completely differently
  const fitEntry = state.inboundLog.find((e) => e.id === fitRes.receipt.reference);
  const spamEntry = state.inboundLog.find((e) => e.id === spamRes.receipt.reference);
  assert.equal(fitEntry.internalVerdict, 'surfaced_fit');
  assert.notEqual(spamEntry.internalVerdict, 'surfaced_fit');
});

test('Double-blind mandates leak zero matches on one-sided opt-in and reveal only on mutual match', () => {
  const state = createSeedState();
  state.mandates = [
    {
      id: 'm1',
      companyId: 'cmp_twente_rvs',
      intent: 'sell_or_succession',
      criteria: 'hygienic stainless steel cnc food dairy machinery NL',
      releaseContact: 'owner@twente.nl',
      status: 'active',
    },
  ];
  assert.equal(evaluateDoubleBlindMandates(state).length, 0);

  state.mandates.push({
    id: 'm2',
    companyId: 'cmp_brabant_dairy',
    intent: 'acquire_or_merge',
    criteria: 'stainless steel cnc food dairy machinery builder NL',
    releaseContact: 'ma@brabant.nl',
    status: 'active',
  });
  const revealed = evaluateDoubleBlindMandates(state);
  assert.equal(revealed.length, 1);
  assert.equal(revealed[0].intent, 'succession_ma');
});

test('Seed ecosystem discovers real cross-company demand/supply matches, synergies, and max 3 calm morning cards', () => {
  const state = createSeedState();
  const veluwe = state.companies.find((c) => c.id === 'cmp_nordic_cloud');
  const matches = findDemandSupplyMatches(veluwe, state);
  assert.ok(matches.length >= 1);
  assert.equal(matches[0].supplierId, 'cmp_ijssel_sec');

  const synergies = findSynergyMatches(veluwe, state);
  assert.ok(synergies.length >= 1);

  const cards = generateMorningCards(veluwe, state);
  assert.ok(cards.length >= 1 && cards.length <= 3);

  const projected = projectNetwork2D(state.companies);
  assert.equal(projected.length, state.companies.length);
  for (const node of projected) {
    assert.ok(node.x >= 0 && node.x <= 1 && node.y >= 0 && node.y <= 1);
  }
});

test('Zero-form footprint ingestion extracts exclusions and week windows automatically', () => {
  const state = createSeedState();
  const company = state.companies[0];
  const res = ingestRawFootprint(company, {
    sourceType: 'owner_note',
    rawText: 'We need Kubernetes platform help in week 14 to week 16, no WordPress shops.',
  });
  assert.ok(res.exclusions.includes('WordPress'));
  assert.deepEqual(res.detectedWindow, [14, 16]);
  assert.equal(res.created[0].kind, 'demand');
});

test('Live HTTP server serves open manifest, Quiet Front Door, and 1-Click Reply end-to-end', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'substrate-test-'));
  const dataPath = path.join(tmpDir, 'substrate.json');
  const server = createSubstrateServer({ dataPath });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Open discovery manifest
    const wellKnown = await fetch(`${base}/.well-known/substrate.json`).then((r) => r.json());
    assert.equal(wellKnown.protocol, 'substrate/0.3');
    assert.ok(wellKnown.doors.length >= 5);

    // 2. State + Morning Cards
    const st = await fetch(`${base}/api/state`).then((r) => r.json());
    assert.ok(st.cards.length >= 1 && st.cards.length <= 3);

    // 3. Approve top card -> creates account-free 1-click reply link
    const topCard = st.cards[0];
    const dec = await fetch(
      `${base}/api/companies/${st.activeCompany.id}/cards/${encodeURIComponent(topCard.id)}/decide`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision: 'yes',
          title: topCard.title,
          body: topCard.body,
          targetCompanyId: topCard.targetCompanyId,
          targetCompanyName: topCard.targetCompanyName,
        }),
      }
    ).then((r) => r.json());

    assert.ok(dec.replyLink?.token);

    // 4. Partner submits 1-click reply without an account
    const rep = await fetch(`${base}/api/reply/${dec.replyLink.token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ choice: 'yes', note: 'Ready from week 12', responderName: 'IJssel Cyber' }),
    }).then((r) => r.json());

    assert.equal(rep.link.status, 'replied');
    assert.equal(rep.link.reply.choice, 'yes');
    assert.equal(rep.claimUrl, '/?claim=1');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
