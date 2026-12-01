// Substrate Meetbank & Efficiency Ratchet (npm run bench)
// Inspired by OpenOS: "No performance claim without measurement and noise level."
// Measures matching latency (p50/p95/stddev), anti-spam/exclusion accuracy, Sybil resistance, and memory footprint.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  NEUTRAL_RECEIPT_MESSAGE,
  computeEarnedQuota,
  findDemandSupplyMatches,
  receiveColdInbound,
} from '../src/engine.js';
import { ensureCompanyCollections } from '../src/kernel/graph.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASELINE_PATH = path.resolve(__dirname, '../bench/baseline.json');

const SECTORS = [
  { sector: 'Cloud & M365', demand: 'ISO-27001 24/7 SOC SIEM monitoring healthcare', supply: 'M365 Intune Azure workplace migration engineers', exclude: ['WordPress'], certs: ['ISO-27001'] },
  { sector: 'Cybersecurity', demand: 'M365 Intune endpoint hardening rollout', supply: '24/7 Managed SOC SIEM NIS2 incident response', exclude: ['WordPress'], certs: ['ISO-27001'] },
  { sector: 'Metal & CNC', demand: 'Temperature controlled pallet freight Hamburg', supply: 'Hygienic RVS stainless steel welding 5-axis CNC food dairy', exclude: ['plastic'], certs: ['ISO-9001'] },
  { sector: 'Food Machinery', demand: 'Hygienic stainless steel RVS welding CNC dairy line', supply: 'Dairy processing line PLC industrial automation', exclude: ['plastic'], certs: ['ISO-9001'] },
  { sector: 'Logistics', demand: 'Industrial warehouse automation PLC', supply: 'Cold-chain pallet transport freight Benelux Hamburg', exclude: ['hazardous'], certs: ['ISO-9001'] },
];

function buildSyntheticEcosystem(companyCount = 120) {
  const nowIso = new Date().toISOString();
  const companies = [];
  for (let i = 0; i < companyCount; i += 1) {
    const template = SECTORS[i % SECTORS.length];
    const isTrap = i % 15 === 0; // Inject WordPress / plastic exclusion traps
    const weekStart = 10 + (i % 6);
    const weekEnd = weekStart + 4;
    companies.push(
      ensureCompanyCollections({
        id: `sim_cmp_${i}`,
        slug: `sim-co-${i}`,
        name: `SimCo ${i} (${template.sector})`,
        uboGroup: `ubo_sim_${i}`,
        sector: template.sector,
        customerProfile: template.sector,
        region: 'NL',
        certifications: template.certs,
        demands: [
          {
            id: `dem_${i}`,
            title: template.demand,
            description: `${template.demand} needed W${weekStart}-W${weekEnd}`,
            skills: template.demand.toLowerCase().split(/\s+/),
            exclude: template.exclude,
            requiredCerts: template.certs,
            weekStart,
            weekEnd,
            region: 'NL',
            remoteOk: true,
            status: 'confirmed',
          },
        ],
        supplies: [
          {
            id: `sup_${i}`,
            title: isTrap ? `${template.supply} and WordPress plastic extras` : template.supply,
            description: isTrap ? `WordPress plastic ${template.supply}` : template.supply,
            skills: template.supply.toLowerCase().split(/\s+/),
            weekStart,
            weekEnd,
            region: 'NL',
            remoteOk: true,
            status: 'confirmed',
          },
        ],
        proofs: [
          {
            id: `pr_${i}_1`,
            counterpartyId: `ext_${i}_a`,
            counterpartyUbo: `ubo_ext_${i}_a`,
            service: template.sector,
            domain: template.sector,
            invoiceCount: 6,
            relationshipMonths: 14,
            bankReconciled: true,
            credited: false,
            paidAt: nowIso,
          },
        ],
      })
    );
  }
  return { version: '0.3.0', companies, inboundLog: [], mandates: [], replyLinks: [], eventLog: [], peers: [] };
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  const p50 = sorted[Math.floor(sorted.length * 0.5)];
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  return {
    mean: Number(mean.toFixed(2)),
    p50: Number(p50.toFixed(2)),
    p95: Number(p95.toFixed(2)),
    stddev: Number(Math.sqrt(variance).toFixed(2)),
  };
}

function runBenchmark() {
  const COMPANY_COUNT = 120;
  const RUNS = 5;
  const state = buildSyntheticEcosystem(COMPANY_COUNT);

  // 1. Measure vector + hard-filter matching across 120 companies (5 repeated trials)
  const perCompanyMs = [];
  let exclusionViolations = 0;
  let totalMatchesFound = 0;

  for (let r = 0; r < RUNS; r += 1) {
    for (let i = 0; i < 25; i += 1) {
      const buyer = state.companies[i];
      const t0 = performance.now();
      const matches = findDemandSupplyMatches(buyer, state);
      const dt = performance.now() - t0;
      perCompanyMs.push(dt);
      totalMatchesFound += matches.length;

      for (const m of matches) {
        const blob = `${m.supply.title} ${m.supply.description}`.toLowerCase();
        for (const ex of m.demand.exclude || []) {
          if (blob.includes(ex.toLowerCase())) exclusionViolations += 1;
        }
      }
    }
  }

  // 2. Measure 500 cold inbound pitches & verify 100% zero-leak receipt uniformity
  const inboundStart = performance.now();
  let leakViolations = 0;
  for (let i = 0; i < 500; i += 1) {
    const isFit = i % 10 === 0;
    const res = receiveColdInbound(state, 'sim-co-1', {
      senderOrg: `Sender ${i}`,
      senderEmail: `s${i}@example.test`,
      proposal: isFit
        ? 'Certified M365 Intune Azure workplace migration engineers available W11-W15'
        : `Cold WordPress SEO blast #${i}`,
    });
    if (res.statusCode !== 202 || res.receipt.message !== NEUTRAL_RECEIPT_MESSAGE || res.receipt.status !== 'received') {
      leakViolations += 1;
    }
  }
  const inboundTotalMs = Number((performance.now() - inboundStart).toFixed(2));

  // 3. Sybil collusion stress test (A <-> B 100 mutual reconciled payments)
  const nowIso = new Date().toISOString();
  const sybilA = {
    id: 'sybil_a',
    uboGroup: 'ubo_sybil_a',
    coldQuotaUsed: 0,
    proofs: Array.from({ length: 100 }, (_, k) => ({
      id: `sp_${k}`,
      counterpartyId: 'sybil_b',
      counterpartyUbo: 'ubo_sybil_b',
      bankReconciled: true,
      credited: false,
      paidAt: nowIso,
    })),
  };
  const sybilQuota = computeEarnedQuota(sybilA, [sybilA]);
  const sybilExtraQuota = sybilQuota.monthlyAllowance - 3;

  const matchStats = stats(perCompanyMs);
  const rssMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));

  // Hard correctness assertions
  assert.equal(exclusionViolations, 0, 'Hard exclusion rule was violated!');
  assert.equal(leakViolations, 0, 'Zero-leak receipt invariant was violated!');
  assert.equal(sybilExtraQuota, 0, 'Sybil collusion earned extra quota!');
  assert.ok(totalMatchesFound > 0, 'Expected real matches in synthetic ecosystem');

  const report = {
    measuredAt: new Date().toISOString(),
    ecosystemCompanies: COMPANY_COUNT,
    trials: RUNS,
    matchPerCompanyMs: matchStats,
    inbound500TotalMs: inboundTotalMs,
    exclusionViolations,
    leakViolations,
    sybilExtraQuota,
    rssMemoryMb: rssMb,
  };

  console.log('\n=== SUBSTRATE MEETBANK (EFFICIENCY RATCHET) ===');
  console.log(`  Ecosystem size:       ${COMPANY_COUNT} companies (${RUNS} trials x 25 buyers)`);
  console.log(`  Match latency / co:   p50=${matchStats.p50}ms | p95=${matchStats.p95}ms | noise(stddev)=±${matchStats.stddev}ms`);
  console.log(`  500 cold inbounds:    ${inboundTotalMs}ms (${(inboundTotalMs / 500).toFixed(2)}ms/msg)`);
  console.log(`  Hard exclusions:      ${exclusionViolations} violations (100% blocked)`);
  console.log(`  Zero-leak receipts:   ${leakViolations} violations (100% identical)`);
  console.log(`  Sybil extra quota:    ${sybilExtraQuota} (100% blocked)`);
  console.log(`  Memory RSS:           ${rssMb} MB`);

  if (fs.existsSync(BASELINE_PATH)) {
    const prev = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    const deltaP95 = Number((matchStats.p95 - prev.matchPerCompanyMs.p95).toFixed(2));
    console.log(`  Ratchet vs baseline:  p95 delta = ${deltaP95 >= 0 ? '+' : ''}${deltaP95}ms (baseline ${prev.matchPerCompanyMs.p95}ms)`);
  } else {
    fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(report, null, 2), 'utf8');
    console.log(`  Ratchet baseline:     saved to bench/baseline.json`);
  }
  console.log('');
}

runBenchmark();
