// Substrate Core Engine
// Implements the 3-layer funnel (Hard Facts -> Vector Space -> Reasoning & Calm Translation),
// zero-leak Quiet Front Door receipts, Sybil-proof earned quotas, and double-blind mandates.

import crypto from 'node:crypto';
import {
  complementarityScore,
  computeCompanyVectors,
  cosineSimilarity,
  embedLocal,
  normalizeText,
  tokenize,
} from './vector.js';
import { extractFootprintWithOllama } from './kernel/local-llm.js';

export const NEUTRAL_RECEIPT_MESSAGE =
  'Received by this company\'s Substrate front door. Proposals are evaluated privately in the backend. If there is a verified fit, a human will follow up.';

export function createId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function hashContent(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex').slice(0, 16);
}

// Invariant: Earned Quota per UBO group per month.
// Q = 3 + min(12, floor(D / 2))
// D counts DISTINCT OTHER UBO groups with verified, bank-reconciled, non-credited proof in the last 90 days.
// Colluding A <-> B paying each other 100 times yields D = 1 -> floor(1 / 2) = 0 extra cold quota.
export function computeEarnedQuota(company, allCompanies, now = Date.now()) {
  const cutoff = now - 90 * 24 * 60 * 60 * 1000;
  const ownUbo = company.uboGroup || company.id;
  const uboByCompanyId = new Map(allCompanies.map((c) => [c.id, c.uboGroup || c.id]));

  const distinctCounterpartyUbos = new Set();
  for (const proof of company.proofs || []) {
    if (!proof.bankReconciled || proof.credited || proof.status === 'revoked') continue;
    const paidAt = new Date(proof.paidAt).getTime();
    if (Number.isNaN(paidAt) || paidAt < cutoff) continue;
    const counterpartyUbo = proof.counterpartyUbo || uboByCompanyId.get(proof.counterpartyId);
    if (!counterpartyUbo || counterpartyUbo === ownUbo) continue;
    distinctCounterpartyUbos.add(counterpartyUbo);
  }

  const distinctVerifiedPartners = distinctCounterpartyUbos.size;
  const monthlyAllowance = 3 + Math.min(12, Math.floor(distinctVerifiedPartners / 2));
  const used = company.coldQuotaUsed || 0;

  return {
    uboGroup: ownUbo,
    distinctVerifiedPartners,
    monthlyAllowance,
    used,
    remaining: Math.max(0, monthlyAllowance - used),
  };
}

// Verified repeat relationship count (revealed preference moat: paid repeatedly without credit notes).
export function computeRepeatProofSummary(company, allCompanies) {
  const ownUbo = company.uboGroup || company.id;
  const uboByCompanyId = new Map(allCompanies.map((c) => [c.id, c.uboGroup || c.id]));
  const byUbo = new Map();

  for (const proof of company.proofs || []) {
    if (!proof.bankReconciled || proof.credited || proof.status === 'revoked') continue;
    const ubo = proof.counterpartyUbo || uboByCompanyId.get(proof.counterpartyId);
    if (!ubo || ubo === ownUbo) continue;
    const entry = byUbo.get(ubo) || { invoices: 0, services: new Set(), months: 0 };
    entry.invoices += proof.invoiceCount || 1;
    if (proof.service) entry.services.add(proof.service);
    entry.months = Math.max(entry.months, proof.relationshipMonths || 1);
    byUbo.set(ubo, entry);
  }

  let repeatPayers = 0;
  let longTermPayers = 0;
  for (const entry of byUbo.values()) {
    if (entry.invoices >= 2) repeatPayers += 1;
    if (entry.months >= 12) longTermPayers += 1;
  }

  return {
    uniquePayers: byUbo.size,
    repeatPayers,
    longTermPayers,
  };
}

// Layer 1: Hard fact & constraint filter (time windows, region, certifications, hard exclusions/negations).
export function checkHardConstraints(demand, supply, supplierCompany) {
  const reasons = [];

  // 1. Time window overlap (week numbers or ISO dates)
  if (demand.weekStart && demand.weekEnd && supply.weekStart && supply.weekEnd) {
    const overlaps = demand.weekStart <= supply.weekEnd && supply.weekStart <= demand.weekEnd;
    if (!overlaps) {
      reasons.push(`Time window mismatch (need W${demand.weekStart}-W${demand.weekEnd}, available W${supply.weekStart}-W${supply.weekEnd})`);
    }
  }

  // 2. Region / remote constraint
  if (demand.region && !demand.remoteOk && supply.region && !supply.remoteOk) {
    const rA = normalizeText(demand.region);
    const rB = normalizeText(supply.region);
    if (rA !== rB && rA !== 'nl' && rB !== 'nl' && !rA.includes(rB) && !rB.includes(rA)) {
      reasons.push(`Region mismatch (${demand.region} vs ${supply.region})`);
    }
  }

  // 3. Hard certifications
  if (Array.isArray(demand.requiredCerts) && demand.requiredCerts.length > 0) {
    const supplierCerts = new Set((supplierCompany.certifications || []).map(normalizeText));
    for (const cert of demand.requiredCerts) {
      if (!supplierCerts.has(normalizeText(cert))) {
        reasons.push(`Missing required certification: ${cert}`);
      }
    }
  }

  // 4. Hard exclusions / negations (where pure vector spaces fail!)
  if (Array.isArray(demand.exclude) && demand.exclude.length > 0) {
    const supplyBlob = normalizeText(
      `${supply.title} ${supply.description} ${(supply.skills || []).join(' ')} ${supplierCompany.name}`
    );
    for (const ex of demand.exclude) {
      const term = normalizeText(ex);
      if (term && supplyBlob.includes(term)) {
        reasons.push(`Excluded by hard rule: no ${ex}`);
      }
    }
  }

  return {
    passed: reasons.length === 0,
    reasons,
  };
}

// Layer 1 + Layer 2 + Layer 3: Match demands of one company against all other companies' supplies.
export function findDemandSupplyMatches(buyer, state) {
  const results = [];
  const allCompanies = state.companies;
  const existingPartners = new Set(
    (buyer.spends || []).filter((s) => s.bankReconciled).map((s) => s.supplierId)
  );

  for (const demand of buyer.demands || []) {
    if (demand.status === 'revoked') continue;
    const demandVec = embedLocal(`${demand.title} ${demand.description} ${(demand.skills || []).join(' ')}`);

    for (const supplier of allCompanies) {
      if (supplier.id === buyer.id) continue;
      const proofSummary = computeRepeatProofSummary(supplier, allCompanies);

      for (const supply of supplier.supplies || []) {
        if (supply.status === 'revoked') continue;

        // Layer 1: Hard facts first
        const hard = checkHardConstraints(demand, supply, supplier);
        if (!hard.passed) continue;

        // Layer 2: Vector similarity in dual demand/supply space
        const supplyVec = embedLocal(`${supply.title} ${supply.description} ${(supply.skills || []).join(' ')}`);
        const vectorScore = cosineSimilarity(demandVec, supplyVec);
        if (vectorScore < 0.28) continue;

        // Prefer proven repeat relationships; never rank on paid placement or leaked third-party prices.
        const isExistingPartner = existingPartners.has(supplier.id);
        const proofBoost = Math.min(0.18, proofSummary.repeatPayers * 0.03);
        const partnerBoost = isExistingPartner ? 0.06 : 0;
        const totalScore = Number(Math.min(0.99, vectorScore + proofBoost + partnerBoost).toFixed(3));

        // Layer 3: Plain-language explanation with verifiable evidence (never exposing third-party rates)
        const evidence = [];
        if (supply.weekStart && supply.weekEnd) {
          evidence.push(`Available W${supply.weekStart}-W${supply.weekEnd}`);
        }
        if (proofSummary.repeatPayers > 0) {
          evidence.push(`${proofSummary.repeatPayers} repeat paying clients (bank-verified, no credit notes)`);
        }
        if (isExistingPartner) {
          evidence.push('You have already paid this partner before');
        }
        if ((supplier.certifications || []).length > 0) {
          evidence.push(`Certified: ${supplier.certifications.join(', ')}`);
        }

        results.push({
          type: 'demand_supply',
          score: totalScore,
          vectorScore: Number(vectorScore.toFixed(3)),
          demand,
          supply,
          supplierId: supplier.id,
          supplierName: supplier.name,
          supplierRegion: supplier.region,
          isExistingPartner,
          proofSummary,
          evidence,
          summary: `${supplier.name} (${supplier.region}) matches "${demand.title}" with "${supply.title}".`,
        });
      }
    }
  }

  return results.sort((a, b) => b.score - a.score);
}

// Unexplored Partnerships & Synergies via Complementarity Vector Space
export function findSynergyMatches(company, state) {
  const synergies = [];
  const allCompanies = state.companies;

  for (const other of allCompanies) {
    if (other.id === company.id) continue;
    const score = complementarityScore(company, other);
    if (score < 0.18) continue;

    const vecA = computeCompanyVectors(company);
    const vecB = computeCompanyVectors(other);
    const sharedContext = Number(Math.max(0, cosineSimilarity(vecA.contextVector, vecB.contextVector)).toFixed(3));
    const supplyOverlap = Number(Math.max(0, cosineSimilarity(vecA.supplyVector, vecB.supplyVector)).toFixed(3));
    const proofOther = computeRepeatProofSummary(other, allCompanies);

    const ownSkill = company.supplies?.[0]?.title || company.sector;
    const otherSkill = other.supplies?.[0]?.title || other.sector;

    synergies.push({
      type: 'synergy',
      score,
      sharedContext,
      supplyOverlap,
      partnerId: other.id,
      partnerName: other.name,
      partnerSector: other.sector,
      partnerRegion: other.region,
      proofSummary: proofOther,
      summary: `Strong complementarity with ${other.name}: you serve overlapping customers (${company.customerProfile || company.sector}) without competing on core delivery (${ownSkill} + ${otherSkill}).`,
    });
  }

  return synergies.sort((a, b) => b.score - a.score);
}

// Double-Blind Mandates (for succession, M&A, or confidential strategic moves).
// Zero leakage on one-sided opt-in: neither party sees a hint until BOTH independently sign a compatible mandate.
export function evaluateDoubleBlindMandates(state) {
  const active = (state.mandates || []).filter((m) => m.status === 'active');
  const revealed = [];

  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i];
      const b = active[j];
      if (a.companyId === b.companyId) continue;

      const complementaryIntent =
        (a.intent === 'sell_or_succession' && b.intent === 'acquire_or_merge') ||
        (b.intent === 'sell_or_succession' && a.intent === 'acquire_or_merge') ||
        (a.intent === 'joint_venture' && b.intent === 'joint_venture');

      if (!complementaryIntent) continue;

      const sim = cosineSimilarity(embedLocal(a.criteria), embedLocal(b.criteria));
      if (sim < 0.32) continue;

      const compA = state.companies.find((c) => c.id === a.companyId);
      const compB = state.companies.find((c) => c.id === b.companyId);
      if (!compA || !compB) continue;

      revealed.push({
        id: `dbm_${[a.id, b.id].sort().join('_')}`,
        intent: a.intent === 'joint_venture' ? 'joint_venture' : 'succession_ma',
        similarity: Number(sim.toFixed(3)),
        parties: [
          { companyId: compA.id, name: compA.name, contact: a.releaseContact },
          { companyId: compB.id, name: compB.name, contact: b.releaseContact },
        ],
        summary: `Mutual double-blind mandate matched between ${compA.name} and ${compB.name}. Both sides independently opted in before any identity was revealed.`,
      });
    }
  }

  return revealed;
}

// Zero-forms Footprint Ingestion: parses raw pasted text (emails, invoices, planning, or raw owner truth)
// into structured, source-cited records with exclusions and expiry.
export function ingestRawFootprint(company, { sourceType = 'owner_note', rawText, weekStart, weekEnd }) {
  const clean = String(rawText || '').trim();
  if (!clean) throw new Error('Empty footprint text');

  const lower = normalizeText(clean);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString();
  const sourceRef = `${sourceType}:${hashContent(clean + nowIso)}`;

  // Extract hard exclusions ("no X", "geen X", "except X", "zonder X")
  const exclusions = [];
  const exMatches = clean.matchAll(/\b(?:no|geen|not|zonder|without)\s+([a-zA-Z0-9-]{3,24})/gi);
  for (const m of exMatches) {
    const candidate = m[1].trim();
    if (!['the', 'een', 'het', 'for', 'met', 'dat', 'dit', 'van', 'and'].includes(candidate.toLowerCase())) {
      exclusions.push(candidate);
    }
  }

  // Extract week window if mentioned ("week 12", "w12-w15")
  let detectedStart = weekStart ? Number(weekStart) : null;
  let detectedEnd = weekEnd ? Number(weekEnd) : null;
  const weekMatches = [...clean.matchAll(/\b(?:week|wk|w)\s*(\d{1,2})\b/gi)].map((m) => Number(m[1]));
  if (!detectedStart && weekMatches.length > 0) {
    detectedStart = Math.min(...weekMatches);
    detectedEnd = Math.max(...weekMatches) + (weekMatches.length === 1 ? 2 : 0);
  }

  // Classify intent: supply/idle capacity vs. demand/shortage vs. private strategic truth
  const isSupplySignal = /\b(available|beschikbaar|idle|bench|vrij|over|surplus|aanbod|we offer|wij leveren|capaciteit over|lege)\b/.test(lower);
  const isDemandSignal = /\b(need|zoek|zoeken|shortage|tekort|looking for|missing|missen|achterstand|backlog|want|nodig|inkoop)\b/.test(lower);
  const isStrategicSignal = /\b(sell my company|verkopen|opvolg|succession|overname|acquire|merge|fusie|exit)\b/.test(lower);

  const created = [];

  if (isSupplySignal) {
    const item = {
      id: createId('sup'),
      title: clean.slice(0, 72),
      description: clean,
      skills: tokenize(clean).slice(0, 8),
      weekStart: detectedStart || 10,
      weekEnd: detectedEnd || 16,
      region: company.region || 'NL',
      remoteOk: /\b(remote|op afstand|online|eu|global)\b/.test(lower),
      sourceRef,
      observedAt: nowIso,
      expiresAt,
      status: 'confirmed',
    };
    company.supplies.push(item);
    created.push({ kind: 'supply', item });
  }

  if (isDemandSignal || (!isSupplySignal && !isStrategicSignal)) {
    const item = {
      id: createId('dem'),
      title: clean.slice(0, 72),
      description: clean,
      skills: tokenize(clean).slice(0, 8),
      exclude: exclusions,
      requiredCerts: [],
      weekStart: detectedStart || 10,
      weekEnd: detectedEnd || 16,
      region: company.region || 'NL',
      remoteOk: /\b(remote|op afstand|online|eu|global)\b/.test(lower),
      sourceRef,
      observedAt: nowIso,
      expiresAt,
      status: 'hypothesis',
    };
    company.demands.push(item);
    created.push({ kind: 'demand', item });
  }

  if (isStrategicSignal) {
    const note = {
      id: createId('priv'),
      text: clean,
      sourceRef,
      observedAt: nowIso,
      visibility: 'private_only',
    };
    company.privateTruths = company.privateTruths || [];
    company.privateTruths.push(note);
    created.push({ kind: 'private_truth', item: note });
  }

  return { extractor: 'local_deterministic', created, exclusions, detectedWindow: detectedStart ? [detectedStart, detectedEnd] : null };
}

// Local-only LLM-upgraded ingestion: uses local Ollama (strict JSON schema) when running,
// otherwise falls back seamlessly to local_deterministic with zero external API calls.
export async function ingestRawFootprintAsync(company, payload, llmConfig = null) {
  const clean = String(payload?.rawText || '').trim();
  if (!clean) throw new Error('Empty footprint text');

  const llmRes = await extractFootprintWithOllama(clean, llmConfig);
  if (!llmRes) {
    return ingestRawFootprint(company, payload);
  }

  const { extractor, parsed } = llmRes;
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString();
  const sourceRef = `${payload.sourceType || 'owner_note'}:${hashContent(clean + nowIso)}`;
  const weekStart = Number.isInteger(parsed.weekStart) ? parsed.weekStart : payload.weekStart || 10;
  const weekEnd = Number.isInteger(parsed.weekEnd) ? parsed.weekEnd : payload.weekEnd || 16;
  const created = [];

  if (parsed.kind === 'supply' || parsed.kind === 'both') {
    const item = {
      id: createId('sup'),
      title: parsed.title.slice(0, 96),
      description: parsed.description || clean,
      skills: (parsed.skills || []).slice(0, 10),
      weekStart,
      weekEnd,
      region: company.region || 'NL',
      remoteOk: Boolean(parsed.remoteOk),
      sourceRef,
      observedAt: nowIso,
      expiresAt,
      status: 'confirmed',
    };
    company.supplies.push(item);
    created.push({ kind: 'supply', item });
  }

  if (parsed.kind === 'demand' || parsed.kind === 'both') {
    const item = {
      id: createId('dem'),
      title: parsed.title.slice(0, 96),
      description: parsed.description || clean,
      skills: (parsed.skills || []).slice(0, 10),
      exclude: parsed.exclude || [],
      requiredCerts: parsed.requiredCerts || [],
      weekStart,
      weekEnd,
      region: company.region || 'NL',
      remoteOk: Boolean(parsed.remoteOk),
      sourceRef,
      observedAt: nowIso,
      expiresAt,
      status: 'hypothesis',
    };
    company.demands.push(item);
    created.push({ kind: 'demand', item });
  }

  if (parsed.kind === 'private_truth') {
    const note = {
      id: createId('priv'),
      text: clean,
      sourceRef,
      observedAt: nowIso,
      visibility: 'private_only',
    };
    company.privateTruths = company.privateTruths || [];
    company.privateTruths.push(note);
    created.push({ kind: 'private_truth', item: note });
  }

  return {
    extractor,
    created,
    exclusions: parsed.exclude || [],
    detectedWindow: [weekStart, weekEnd],
  };
}

// Quiet Front Door: accepts any cold proposal (from web, email, or phone transcript).
// INVARIANT: Always returns the exact same neutral receipt to the sender BEFORE revealing any match verdict.
export function receiveColdInbound(state, targetSlug, payload) {
  const target = state.companies.find((c) => c.slug === targetSlug);
  if (!target) {
    return { ok: false, statusCode: 404, error: 'Front door not found' };
  }

  const senderEmail = String(payload.senderEmail || 'unknown@external').trim().toLowerCase();
  const senderOrg = String(payload.senderOrg || senderEmail.split('@')[1] || 'Unknown').trim();
  const body = String(payload.proposal || '').trim();
  const messageId = payload.messageId || hashContent(`${target.id}:${senderEmail}:${body}`);

  state.inboundLog = state.inboundLog || [];

  // Deduplication by messageId
  const duplicate = state.inboundLog.find((entry) => entry.messageId === messageId && entry.targetId === target.id);
  if (duplicate) {
    return {
      ok: true,
      statusCode: 202,
      receipt: {
        status: 'received',
        reference: duplicate.id,
        message: NEUTRAL_RECEIPT_MESSAGE,
        claimFrontDoorUrl: '/?claim=1',
      },
    };
  }

  // Check if sender is a known company with an earned quota
  const senderCompany = state.companies.find(
    (c) => normalizeText(c.name) === normalizeText(senderOrg) || c.slug === normalizeText(senderOrg)
  );

  let quotaBlocked = false;
  if (senderCompany) {
    const quota = computeEarnedQuota(senderCompany, state.companies);
    if (quota.remaining <= 0) {
      quotaBlocked = true;
    } else {
      senderCompany.coldQuotaUsed = (senderCompany.coldQuotaUsed || 0) + 1;
    }
  }

  // Private internal evaluation (NEVER returned to the sender!)
  let internalScore = 0;
  let matchedDemandTitle = null;
  let exclusionHit = null;

  if (!quotaBlocked && body.length > 0) {
    const pitchVec = embedLocal(body);
    const pitchNorm = normalizeText(body);
    for (const demand of target.demands || []) {
      if (demand.status === 'revoked') continue;
      const blockedByExclusion = (demand.exclude || []).find((ex) => pitchNorm.includes(normalizeText(ex)));
      if (blockedByExclusion) {
        exclusionHit = blockedByExclusion;
        continue;
      }
      const dVec = embedLocal(`${demand.title} ${demand.description} ${(demand.skills || []).join(' ')}`);
      const sim = cosineSimilarity(pitchVec, dVec);
      if (sim > internalScore) {
        internalScore = Number(sim.toFixed(3));
        matchedDemandTitle = demand.title;
      }
    }
  }

  const internalVerdict = quotaBlocked
    ? 'held_quota'
    : exclusionHit && internalScore < 0.35
      ? 'filtered_exclusion'
      : internalScore >= 0.34
        ? 'surfaced_fit'
        : 'filtered_noise';

  const entry = {
    id: createId('inb'),
    messageId,
    targetId: target.id,
    senderOrg,
    senderEmail,
    channel: payload.channel || 'front_door',
    proposal: body,
    receivedAt: new Date().toISOString(),
    internalScore,
    internalVerdict,
    matchedDemandTitle,
    exclusionHit,
  };
  state.inboundLog.unshift(entry);

  // Constant, leak-free receipt: identical whether fit, noise, exclusion, or quota-held.
  return {
    ok: true,
    statusCode: 202,
    receipt: {
      status: 'received',
      reference: entry.id,
      message: NEUTRAL_RECEIPT_MESSAGE,
      claimFrontDoorUrl: '/?claim=1',
    },
  };
}

// Calm Morning View: at most 3 calm cards per company (Yes / No / Later).
export function generateMorningCards(company, state) {
  const cards = [];
  const dismissed = new Set(company.dismissedCardIds || []);

  // Card 1: Best Demand/Supply match (or surfaced inbound fit)
  const inboundFits = (state.inboundLog || []).filter(
    (e) => e.targetId === company.id && e.internalVerdict === 'surfaced_fit' && !dismissed.has(e.id)
  );
  const matches = findDemandSupplyMatches(company, state).filter(
    (m) => !dismissed.has(`match_${m.demand.id}_${m.supply.id}`)
  );

  if (matches.length > 0) {
    const top = matches[0];
    const cardId = `match_${top.demand.id}_${top.supply.id}`;
    cards.push({
      id: cardId,
      category: 'capacity_match',
      badge: top.isExistingPartner ? 'Trusted partner match' : 'Verified match',
      title: `${top.supplierName} can cover "${top.demand.title}"`,
      body: `${top.supply.title}. ${top.evidence.join(' | ')}. Pricing stays private between both parties.`,
      score: top.score,
      sourceCitation: `Your demand (${top.demand.sourceRef || 'footprint'}) matched via Substrate vector space`,
      actionLabel: 'Send 1-click request',
      targetCompanyId: top.supplierId,
      targetCompanyName: top.supplierName,
      demandId: top.demand.id,
    });
  } else if (inboundFits.length > 0) {
    const fit = inboundFits[0];
    cards.push({
      id: fit.id,
      category: 'inbound_fit',
      badge: 'Quiet door fit',
      title: `${fit.senderOrg} fits "${fit.matchedDemandTitle}"`,
      body: fit.proposal.slice(0, 220),
      score: fit.internalScore,
      sourceCitation: `Inbound via ${fit.channel} (${fit.senderEmail})`,
      actionLabel: 'Open conversation',
    });
  }

  // Card 2: Own-data Internal Mirror & Quiet Door relief (never cross-tenant price comparison!)
  const quietCount = (state.inboundLog || []).filter(
    (e) => e.targetId === company.id && e.internalVerdict !== 'surfaced_fit'
  ).length;
  const ownSavings = (company.internalAlerts || []).find((a) => !dismissed.has(a.id));

  if (ownSavings) {
    cards.push({
      id: ownSavings.id,
      category: 'internal_mirror',
      badge: 'Your own data only',
      title: ownSavings.title,
      body: `${ownSavings.detail} (Also quietly absorbed ${quietCount} unsolicited pitches at your front door.)`,
      sourceCitation: ownSavings.sourceRef,
      actionLabel: ownSavings.actionLabel || 'Review item',
    });
  } else {
    cards.push({
      id: `quiet_summary_${company.id}`,
      category: 'internal_mirror',
      badge: 'Quiet door report',
      title: quietCount > 0 ? `${quietCount} cold pitches quietly filtered` : 'Your front door is calm today',
      body:
        quietCount > 0
          ? 'All unsolicited messages received a neutral confirmation with zero data leaked. Nothing requires your attention.'
          : 'No urgent internal gaps or unverified noise. A quiet screen is part of the product.',
      sourceCitation: 'Substrate Quiet Front Door log',
      actionLabel: 'Acknowledge',
    });
  }

  // Card 3: Double-blind strategic match (if mutually revealed) OR unexplored complementarity synergy
  const mutualMandates = evaluateDoubleBlindMandates(state).filter(
    (m) => m.parties.some((p) => p.companyId === company.id) && !dismissed.has(m.id)
  );
  if (mutualMandates.length > 0) {
    const mm = mutualMandates[0];
    const other = mm.parties.find((p) => p.companyId !== company.id);
    cards.push({
      id: mm.id,
      category: 'double_blind_match',
      badge: 'Mutual double-blind opt-in',
      title: `Mutual strategic match with ${other.name}`,
      body: `${mm.summary} Released contact: ${other.contact}.`,
      score: mm.similarity,
      sourceCitation: 'Signed double-blind mandate (zero leakage prior to mutual opt-in)',
      actionLabel: 'Confirm introduction',
    });
  } else {
    const synergies = findSynergyMatches(company, state).filter(
      (s) => !dismissed.has(`syn_${company.id}_${s.partnerId}`)
    );
    if (synergies.length > 0) {
      const topSyn = synergies[0];
      cards.push({
        id: `syn_${company.id}_${topSyn.partnerId}`,
        category: 'synergy',
        badge: 'Unexplored partnership',
        title: `Joint opportunity with ${topSyn.partnerName}`,
        body: topSyn.summary,
        score: topSyn.score,
        sourceCitation: `Complementarity score ${Math.round(topSyn.score * 100)}% (shared customer context, distinct specialty)`,
        actionLabel: 'Send 1-click joint proposal',
        targetCompanyId: topSyn.partnerId,
        targetCompanyName: topSyn.partnerName,
      });
    }
  }

  return cards.slice(0, 3);
}

// Create an account-free 1-click outbound reply link (the DocuSign viral loop)
export function createReplyLink(state, { fromCompany, toCompanyName, toCompanyId, subject, summary, cardId }) {
  const token = crypto.randomBytes(8).toString('hex');
  const link = {
    token,
    cardId,
    fromCompanyId: fromCompany.id,
    fromCompanyName: fromCompany.name,
    toCompanyId: toCompanyId || null,
    toCompanyName: toCompanyName || 'Partner',
    subject,
    summary,
    status: 'pending',
    reply: null,
    createdAt: new Date().toISOString(),
    repliedAt: null,
  };
  state.replyLinks = state.replyLinks || [];
  state.replyLinks.unshift(link);
  return link;
}

export function submitOneClickReply(state, token, { choice, note, responderName }) {
  const link = (state.replyLinks || []).find((l) => l.token === token);
  if (!link) return null;
  link.status = 'replied';
  link.reply = {
    choice: choice || 'yes',
    note: String(note || '').trim(),
    responderName: String(responderName || link.toCompanyName).trim(),
  };
  link.repliedAt = new Date().toISOString();
  return link;
}
