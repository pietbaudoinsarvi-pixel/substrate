// Module: federation (True Multi-Node HTTP Federation via /.well-known/substrate.json)
// Allows independent Substrate nodes (local or remote) to mirror public capability catalogs
// and run local private matching + zero-leak cross-node handshakes without a central monopolist.

import { assertActionAllowed, recordGuardedAction } from '../kernel/deadman.js';
import { computeEarnedQuota } from '../engine.js';
import { cosineSimilarity, embedLocal, normalizeText } from '../vector.js';

export const federationModule = {
  id: 'federation',
  name: 'Open Peer Federation',
  category: 'network',
  replaces: ['Central Marketplaces', 'Vendor Lock-in Directories', 'EDI Gateways'],
  requires: ['network'],
  description: 'Discovers independent Substrate nodes via /.well-known/substrate.json, mirrors public capability catalogs locally, and runs cross-node handshakes over HTTP.',
  wire() {},
};

export function normalizePeerUrl(rawUrl) {
  const parsed = new URL(String(rawUrl || '').trim());
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Peer URL must use http or https');
  }
  return parsed.origin;
}

export async function discoverPeer(state, rawPeerUrl, { bus, registry } = {}) {
  const origin = normalizePeerUrl(rawPeerUrl);
  const manifestUrl = `${origin}/.well-known/substrate.json`;

  const res = await fetch(manifestUrl, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Peer discovery failed (${res.status}) at ${manifestUrl}`);
  }
  const manifest = await res.json();
  if (!manifest?.protocol || !String(manifest.protocol).startsWith('substrate/')) {
    throw new Error('Remote endpoint is not a valid Substrate protocol node');
  }

  state.peers = state.peers || [];
  const peerRecord = {
    url: origin,
    protocol: manifest.protocol,
    syncedAt: new Date().toISOString(),
    doors: (manifest.doors || []).map((d) => ({
      slug: d.slug,
      name: d.name,
      sector: d.sector,
      region: d.region,
      certifications: d.certifications || [],
      intakeEndpoint: d.intakeEndpoint || `/api/door/${d.slug}`,
      publicCapabilities: d.publicCapabilities || [],
    })),
  };

  const existingIdx = state.peers.findIndex((p) => p.url === origin);
  if (existingIdx >= 0) {
    state.peers[existingIdx] = peerRecord;
  } else {
    state.peers.push(peerRecord);
  }

  if (bus) {
    bus.emit(
      'federation.peer_synced',
      {
        companyId: null,
        summary: `Synced peer node ${origin} (${peerRecord.doors.length} public door(s))`,
      },
      { state, registry }
    );
  }

  return peerRecord;
}

// Local private evaluation of mirrored remote peer catalogs (Nk scaling, zero private data sent outward!)
export function matchLocalDemandsAgainstPeers(company, state) {
  const hits = [];
  for (const demand of company.demands || []) {
    if (demand.status === 'revoked') continue;
    const dVec = embedLocal(`${demand.title} ${demand.description} ${(demand.skills || []).join(' ')}`);

    for (const peer of state.peers || []) {
      for (const door of peer.doors || []) {
        if (door.slug === company.slug) continue;
        const doorCerts = new Set((door.certifications || []).map(normalizeText));
        const missingCert = (demand.requiredCerts || []).find((c) => !doorCerts.has(normalizeText(c)));
        if (missingCert) continue;

        for (const cap of door.publicCapabilities || []) {
          // Layer 1: hard window & exclusion check locally
          if (demand.weekStart && demand.weekEnd && cap.weekStart && cap.weekEnd) {
            if (!(demand.weekStart <= cap.weekEnd && cap.weekStart <= demand.weekEnd)) continue;
          }
          const capBlob = normalizeText(`${cap.title} ${(cap.skills || []).join(' ')} ${door.name}`);
          if ((demand.exclude || []).some((ex) => capBlob.includes(normalizeText(ex)))) continue;

          // Layer 2: vector similarity locally
          const cVec = embedLocal(`${cap.title} ${(cap.skills || []).join(' ')} ${door.sector || ''}`);
          const score = cosineSimilarity(dVec, cVec);
          if (score < 0.28) continue;

          hits.push({
            peerUrl: peer.url,
            targetSlug: door.slug,
            targetName: door.name,
            targetRegion: door.region,
            intakeEndpoint: door.intakeEndpoint,
            demandTitle: demand.title,
            capabilityTitle: cap.title,
            score: Number(score.toFixed(3)),
          });
        }
      }
    }
  }
  return hits.sort((a, b) => b.score - a.score);
}

// Send an actual HTTP handshake from our node to a remote Substrate node's Quiet Front Door
export async function sendFederatedHandshake(company, { peerUrl, targetSlug, proposal }, { bus, state, registry }) {
  if (!registry.isInstalled(company, 'federation')) {
    throw new Error('Module "federation" is not installed for this company');
  }

  // Respect OpenOS Deadman Switch & Earned Quota before any outbound network call
  assertActionAllowed(company, { euroAmount: 0, autonomous: company.autonomyLevel >= 1 });
  const quota = computeEarnedQuota(company, state.companies);
  if (quota.remaining <= 0) {
    throw new Error('Monthly earned cold quota exhausted for this UBO group');
  }

  const origin = normalizePeerUrl(peerUrl);
  const endpoint = `${origin}/api/door/${encodeURIComponent(targetSlug)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      senderOrg: company.name,
      senderEmail: `agent@${company.slug}.substrate`,
      channel: 'federated_http',
      proposal: String(proposal || '').trim(),
    }),
  });
  const receipt = await res.json();
  if (!res.ok) {
    throw new Error(receipt.error || `Remote front door rejected handshake (${res.status})`);
  }

  company.coldQuotaUsed = (company.coldQuotaUsed || 0) + 1;
  recordGuardedAction(company, { euroAmount: 0 });

  bus.emit(
    'federation.handshake_sent',
    {
      companyId: company.id,
      summary: `Federated HTTP handshake sent to ${origin}/door/${targetSlug} (ref: ${receipt.reference})`,
    },
    { state, registry }
  );

  return { endpoint, receipt };
}
