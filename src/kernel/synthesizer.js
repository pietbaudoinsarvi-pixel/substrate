// Substrate Kernel: OpenOS-Inspired Intent Synthesizer (Dynamic UI on Command)
// "No folders. Tell the system what you want to achieve right now, and it synthesizes the exact view
// across all unified modules, with 1-click pinning for continuity."

import { makeId } from './graph.js';
import { cosineSimilarity, embedLocal, normalizeText } from '../vector.js';
import {
  computeEarnedQuota,
  computeRepeatProofSummary,
  evaluateDoubleBlindMandates,
  findDemandSupplyMatches,
  findSynergyMatches,
} from '../engine.js';

export function synthesizeIntentView(company, state, registry, rawIntent) {
  const intent = String(rawIntent || '').trim();
  if (!intent) throw new Error('Intent text is required');

  const norm = normalizeText(intent);
  const intentVec = embedLocal(intent);

  // Track active intent history ("what is the user trying to achieve right now?")
  company.intentHistory = company.intentHistory || [];
  company.intentHistory.unshift({
    id: makeId('int'),
    intent,
    at: new Date().toISOString(),
  });
  if (company.intentHistory.length > 20) company.intentHistory.length = 20;

  const isFinance = /\b(geld|money|euro|factuur|facturen|invoice|invoices|lek|leak|cash|ledger|betaal|omzet|cost|kosten|spend|abonnement)\b/.test(norm);
  const isCapacityOrMatch = /\b(match|partner|capaciteit|capacity|vrij|idle|shortage|tekort|week|engineer|las|weld|cnc|soc|intune|freight|vracht|leverancier|supplier|inhuur)\b/.test(norm);
  const isQuietDoor = /\b(spam|door|voordeur|cold|koud|inbox|mail|telefoon|phone|noise|ruis|quotum|quota)\b/.test(norm);
  const isStrategy = /\b(fusie|overname|opvolg|succession|merger|acquire|m&a|synergie|synergy|joint|coalitie|coalition|samenwerk)\b/.test(norm);
  const isSystem = /\b(module|modules|boom|tree|system|vervang|replace|tool|saas|event|bus|peer|federat)\b/.test(norm);

  const widgets = [];

  // 1. Finance & Revenue Leak lens (Ledger + Work)
  if (isFinance) {
    const unpaid = (company.invoices || []).filter((i) => !i.bankReconciled);
    const unbilledWork = (company.workItems || []).filter((w) => w.outOfScope && w.status !== 'done');
    const unpaidTotal = unpaid.reduce((sum, i) => sum + Number(i.amount || 0), 0);
    const unbilledTotal = unbilledWork.reduce((sum, w) => sum + Math.round((w.hours || 0) * (w.hourlyRate || 0)), 0);

    widgets.push({
      kind: 'metrics',
      title: 'Own Financial Pulse (Zero Third-Party Leakage)',
      items: [
        { label: 'Unreconciled Invoices', value: `€${unpaidTotal.toLocaleString('en-US')}` },
        { label: 'Unbilled Out-of-Scope Work', value: `€${unbilledTotal.toLocaleString('en-US')}` },
        { label: 'Own Leak Alerts', value: String((company.internalAlerts || []).length) },
      ],
    });

    widgets.push({
      kind: 'list',
      title: 'Actionable Invoices & Unbilled Work',
      items: [
        ...unpaid.map((i) => ({
          title: `€${Number(i.amount).toLocaleString('en-US')} from ${i.counterpartyName} (${i.status})`,
          meta: `${i.service} | ${i.sourceRef || 'ledger'}`,
          action: { type: 'reconcile_invoice', id: i.id, label: 'Bank Reconcile' },
        })),
        ...unbilledWork.map((w) => ({
          title: `${w.title} (${w.hours}h @ €${w.hourlyRate}/h)`,
          meta: `Client: ${w.clientName} | Out-of-scope open work`,
          action: { type: 'complete_work', id: w.id, label: 'Complete & Draft Invoice' },
        })),
      ],
    });
  }

  // 2. Capacity & Vector Match lens (Capacity + Network + Federated Peers)
  if (isCapacityOrMatch) {
    const localMatches = findDemandSupplyMatches(company, state).slice(0, 4);
    const peerMatches = findFederatedPeerMatchesForIntent(intentVec, state.peers || []).slice(0, 3);

    widgets.push({
      kind: 'list',
      title: 'Live Vector Space Matches (Local + Federated Peers)',
      items: [
        ...localMatches.map((m) => ({
          title: `${m.supplierName}: ${m.supply.title}`,
          meta: `Score ${Math.round(m.score * 100)}% | ${m.evidence.join(' | ')}`,
          action: {
            type: 'send_reply_link',
            targetCompanyId: m.supplierId,
            targetCompanyName: m.supplierName,
            subject: m.demand.title,
            summary: m.summary,
            label: 'Send 1-Click Request',
          },
        })),
        ...peerMatches.map((pm) => ({
          title: `[Federated Peer] ${pm.doorName}: ${pm.capabilityTitle}`,
          meta: `Peer ${pm.peerUrl} | Vector score ${Math.round(pm.score * 100)}% | ${pm.region}`,
          action: {
            type: 'federated_handshake',
            peerUrl: pm.peerUrl,
            targetSlug: pm.slug,
            label: 'Send Backend Handshake',
          },
        })),
      ],
    });
  }

  // 3. Quiet Front Door & Anti-Spam lens
  if (isQuietDoor) {
    const quota = computeEarnedQuota(company, state.companies);
    const inbound = (state.inboundLog || []).filter((e) => e.targetId === company.id).slice(0, 6);
    widgets.push({
      kind: 'metrics',
      title: 'Quiet Front Door & Anti-Spam Status',
      items: [
        { label: 'Public Front Door', value: `/door/${company.slug}` },
        { label: 'Earned Monthly Quota', value: `${quota.remaining} / ${quota.monthlyAllowance}` },
        { label: 'Noise Filtered', value: String(inbound.filter((e) => e.internalVerdict !== 'surfaced_fit').length) },
      ],
    });
    widgets.push({
      kind: 'list',
      title: 'Recent Inbound Handshakes (Private Filter Log)',
      items: inbound.map((e) => ({
        title: `${e.senderOrg} (${e.channel}) -> ${e.internalVerdict}`,
        meta: `Vector score ${e.internalScore}${e.exclusionHit ? ` | Blocked: no ${e.exclusionHit}` : ''}`,
      })),
    });
  }

  // 4. Strategic Synergy & Double-Blind M&A lens
  if (isStrategy) {
    const synergies = findSynergyMatches(company, state).slice(0, 3);
    const mutual = evaluateDoubleBlindMandates(state).filter((m) =>
      m.parties.some((p) => p.companyId === company.id)
    );
    widgets.push({
      kind: 'list',
      title: 'Unexplored Partnerships & Mutual Double-Blind Mandates',
      items: [
        ...mutual.map((m) => ({
          title: `[MUTUAL OPT-IN] ${m.summary}`,
          meta: `Similarity ${Math.round(m.similarity * 100)}% | Zero leakage prior to mutual match`,
        })),
        ...synergies.map((s) => ({
          title: `Synergy with ${s.partnerName} (${s.partnerRegion})`,
          meta: `Complementarity ${Math.round(s.score * 100)}% | ${s.summary}`,
        })),
      ],
    });
  }

  // 5. System Tree lens
  if (isSystem) {
    const catalog = registry.listCatalog(company);
    widgets.push({
      kind: 'list',
      title: 'Installed Modular Branches on Your Root',
      items: catalog.map((m) => ({
        title: `${m.name} [${m.installed ? 'ON' : 'OFF'}]`,
        meta: `Replaces: ${m.replaces.join(', ')}`,
      })),
    });
  }

  // 6. Always run cross-module semantic search across the entire unified company root
  const semanticHits = searchUnifiedRoot(company, intentVec, norm).slice(0, 5);
  if (widgets.length === 0 || semanticHits.length > 0) {
    const proof = computeRepeatProofSummary(company, state.companies);
    if (widgets.length === 0) {
      widgets.push({
        kind: 'metrics',
        title: `${company.name} Unified Context`,
        items: [
          { label: 'Active Modules', value: String((company.installedModules || []).length) },
          { label: 'Verified Repeat Payers', value: String(proof.repeatPayers) },
          { label: 'Matching Records Found', value: String(semanticHits.length) },
        ],
      });
    }
    widgets.push({
      kind: 'list',
      title: 'Cross-Module Semantic Retrieval (No Folders)',
      items: semanticHits.length
        ? semanticHits.map((h) => ({
            title: `[${h.module}] ${h.title}`,
            meta: `${h.detail} | relevance ${Math.round(h.score * 100)}%`,
          }))
        : [{ title: 'No exact records matched that phrase yet', meta: 'Try feeding a raw footprint or logging capacity.' }],
    });
  }

  const title = buildViewTitle(intent, { isFinance, isCapacityOrMatch, isQuietDoor, isStrategy, isSystem });

  return {
    id: makeId('view'),
    title,
    intent,
    generatedAt: new Date().toISOString(),
    widgets,
  };
}

function buildViewTitle(intent, flags) {
  if (flags.isFinance) return 'Synthesized Flow: Cash & Revenue Leaks';
  if (flags.isCapacityOrMatch) return 'Synthesized Flow: Capacity & Vector Matches';
  if (flags.isQuietDoor) return 'Synthesized Flow: Quiet Front Door Shield';
  if (flags.isStrategy) return 'Synthesized Flow: Partnerships & Double-Blind M&A';
  if (flags.isSystem) return 'Synthesized Flow: Modular System Tree';
  return `Synthesized View: ${intent.slice(0, 48)}`;
}

function searchUnifiedRoot(company, intentVec, normQuery) {
  const corpus = [
    ...(company.demands || []).map((d) => ({ module: 'demand', title: d.title, detail: d.description, text: `${d.title} ${d.description}` })),
    ...(company.supplies || []).map((s) => ({ module: 'supply', title: s.title, detail: s.description, text: `${s.title} ${s.description}` })),
    ...(company.workItems || []).map((w) => ({ module: 'work', title: w.title, detail: `${w.clientName} (${w.status}, ${w.hours}h)`, text: `${w.title} ${w.clientName} ${w.service || ''}` })),
    ...(company.invoices || []).map((i) => ({ module: 'ledger', title: `€${i.amount} ${i.counterpartyName}`, detail: `${i.service} (${i.status})`, text: `${i.counterpartyName} ${i.service}` })),
    ...(company.capacitySlots || []).map((c) => ({ module: 'capacity', title: `${c.kind}: ${c.title}`, detail: `${c.resourceName} W${c.weekStart}-W${c.weekEnd}`, text: `${c.title} ${c.resourceName}` })),
    ...(company.privateTruths || []).map((p) => ({ module: 'private_truth', title: p.text.slice(0, 80), detail: 'Private to your agent', text: p.text })),
  ];

  return corpus
    .map((item) => {
      const vecScore = cosineSimilarity(intentVec, embedLocal(item.text));
      const lexicalBoost = normQuery && normalizeText(item.text).includes(normQuery) ? 0.35 : 0;
      return { ...item, score: Number(Math.min(0.99, vecScore + lexicalBoost).toFixed(3)) };
    })
    .filter((item) => item.score >= 0.22)
    .sort((a, b) => b.score - a.score);
}

function findFederatedPeerMatchesForIntent(intentVec, peers) {
  const hits = [];
  for (const peer of peers) {
    for (const door of peer.doors || []) {
      for (const cap of door.publicCapabilities || []) {
        const capVec = embedLocal(`${cap.title} ${(cap.skills || []).join(' ')} ${door.sector || ''}`);
        const score = cosineSimilarity(intentVec, capVec);
        if (score >= 0.25) {
          hits.push({
            peerUrl: peer.url,
            slug: door.slug,
            doorName: door.name,
            region: door.region,
            capabilityTitle: cap.title,
            score: Number(score.toFixed(3)),
          });
        }
      }
    }
  }
  return hits.sort((a, b) => b.score - a.score);
}
