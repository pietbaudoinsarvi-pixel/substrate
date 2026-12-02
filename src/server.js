// Substrate HTTP Server: Unified Kernel + Modular System Tree + Open Protocol Endpoints
// Zero-dependency Node.js server.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeEarnedQuota,
  computeRepeatProofSummary,
  createId,
  createReplyLink,
  evaluateDoubleBlindMandates,
  findDemandSupplyMatches,
  findSynergyMatches,
  generateMorningCards,
  ingestRawFootprint,
  ingestRawFootprintAsync,
  receiveColdInbound,
  submitOneClickReply,
} from './engine.js';
import { ensureCompanyCollections } from './kernel/graph.js';
import { assertActionAllowed, ensureSafetyGuard, resumeFromDeadman, triggerDeadmanStop } from './kernel/deadman.js';
import { probeLocalOllama } from './kernel/local-llm.js';
import { synthesizeIntentView } from './kernel/synthesizer.js';
import { createSubstrateRuntime } from './modules/index.js';
import { completeWorkItem, createWorkItem } from './modules/work.js';
import { createInvoice, reconcileInvoice } from './modules/ledger.js';
import { logCapacitySlot } from './modules/capacity.js';
import { addRelation } from './modules/relations.js';
import { discoverPeer, matchLocalDemandsAgainstPeers, sendFederatedHandshake } from './modules/federation.js';
import { projectNetwork2D } from './vector.js';
import { DEFAULT_DATA_PATH, loadState, saveState } from './store.js';
import { DossierRoot } from './werkbank/books.js';
import { analyzeDossier, generateOverdrachtsblad, generateTweedeKeerStrook } from './werkbank/analyzer.js';
import { DEMO_DOSSIERS, materializeDemoDossier } from './werkbank/demos.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendFile(res, filePath) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(filePath).pipe(res);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function slugify(name) {
  return String(name || 'company')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || createId('door');
}

function buildNetworkGraph(state, registry) {
  const networkCompanies = state.companies.filter((c) => registry.isInstalled(c, 'network'));
  const nodes = projectNetwork2D(networkCompanies);
  const edges = [];
  const seenSynergy = new Set();
  const netState = { ...state, companies: networkCompanies };

  for (const company of networkCompanies) {
    const matches = findDemandSupplyMatches(company, netState).slice(0, 2);
    for (const m of matches) {
      edges.push({
        kind: 'demand_supply',
        from: company.id,
        to: m.supplierId,
        score: m.score,
        label: m.demand.title,
      });
    }

    const synergies = findSynergyMatches(company, netState).slice(0, 1);
    for (const s of synergies) {
      const key = [company.id, s.partnerId].sort().join(':');
      if (seenSynergy.has(key)) continue;
      seenSynergy.add(key);
      edges.push({
        kind: 'synergy',
        from: company.id,
        to: s.partnerId,
        score: s.score,
        label: 'Complementarity synergy',
      });
    }
  }

  for (const mm of evaluateDoubleBlindMandates(netState)) {
    edges.push({
      kind: 'double_blind',
      from: mm.parties[0].companyId,
      to: mm.parties[1].companyId,
      score: mm.similarity,
      label: 'Mutual double-blind mandate',
    });
  }

  return { nodes, edges };
}

export function createSubstrateServer({ dataPath = DEFAULT_DATA_PATH, initialState = null } = {}) {
  let state;
  if (initialState) {
    state = initialState;
    state.eventLog = state.eventLog || [];
    state.peers = state.peers || [];
    for (const c of state.companies || []) ensureCompanyCollections(c);
    saveState(state, dataPath);
  } else {
    state = loadState(dataPath);
  }
  const { bus, registry } = createSubstrateRuntime();

  const persist = () => saveState(state, dataPath);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';

    try {
      // Open Federation Discovery Manifest
      if (method === 'GET' && pathname === '/.well-known/substrate.json') {
        const publicDoors = state.companies.filter((c) => registry.isInstalled(c, 'quiet-door'));
        return sendJson(res, 200, {
          protocol: 'substrate/0.3',
          architecture: 'unified-kernel-modular-tree-federated',
          description: 'Unified modular company OS kernel + open federated quiet commerce node',
          modulesAvailable: registry.listCatalog().map((m) => ({
            id: m.id,
            name: m.name,
            replaces: m.replaces,
            requires: m.requires,
          })),
          principles: [
            'one unified company root, modularly installable branches',
            'intent-driven UI synthesized on command with pinning',
            'deadman switch bounds every autonomous action',
            'zero-leak neutral inbound receipts',
            'placement is never for sale',
            'earned UBO-grouped quota',
            'no cross-tenant supplier price leakage',
          ],
          doors: publicDoors.map((c) => ({
            slug: c.slug,
            name: c.name,
            sector: c.sector,
            region: c.region,
            certifications: c.certifications || [],
            intakeEndpoint: `/api/door/${c.slug}`,
            // Only coarse, explicitly public supply capabilities (never rates, margins, or private truths)
            publicCapabilities: (c.supplies || [])
              .filter((s) => s.status !== 'revoked')
              .map((s) => ({
                title: s.title,
                skills: s.skills || [],
                weekStart: s.weekStart || null,
                weekEnd: s.weekEnd || null,
                region: s.region || c.region,
              })),
          })),
        });
      }

      // Full dashboard state for active UI
      if (method === 'GET' && pathname === '/api/state') {
        const activeId = url.searchParams.get('companyId') || state.companies[0]?.id;
        const active = state.companies.find((c) => c.id === activeId) || state.companies[0];
        if (active) ensureCompanyCollections(active);

        const companiesSummary = state.companies.map((c) => ({
          id: c.id,
          slug: c.slug,
          name: c.name,
          sector: c.sector,
          region: c.region,
          certifications: c.certifications || [],
          installedModules: c.installedModules || [],
          autonomyLevel: c.autonomyLevel || 0,
          approvedActions: c.approvedActions || 0,
          quota: computeEarnedQuota(c, state.companies),
          proofSummary: computeRepeatProofSummary(c, state.companies),
        }));

        const networkOn = active && registry.isInstalled(active, 'network');
        const scopedState = networkOn ? state : { ...state, companies: active ? [active] : [], mandates: [] };
        const cards = active ? generateMorningCards(active, scopedState) : [];
        const inbound = active ? (state.inboundLog || []).filter((e) => e.targetId === active.id).slice(0, 12) : [];
        const replyLinks = active ? (state.replyLinks || []).filter((l) => l.fromCompanyId === active.id).slice(0, 10) : [];
        const ownMandates = active ? (state.mandates || []).filter((m) => m.companyId === active.id) : [];
        const events = active
          ? (state.eventLog || []).filter((e) => !e.companyId || e.companyId === active.id).slice(0, 15)
          : [];
        const peerMatches = active && registry.isInstalled(active, 'federation')
          ? matchLocalDemandsAgainstPeers(active, state).slice(0, 8)
          : [];

        return sendJson(res, 200, {
          activeCompany: active,
          activeQuota: active ? computeEarnedQuota(active, state.companies) : null,
          activeProofSummary: active ? computeRepeatProofSummary(active, state.companies) : null,
          safetyGuard: active ? ensureSafetyGuard(active) : null,
          savedViews: active ? active.savedViews || [] : [],
          intentHistory: active ? (active.intentHistory || []).slice(0, 8) : [],
          modules: registry.listCatalog(active),
          companies: companiesSummary,
          cards,
          inbound,
          replyLinks,
          ownMandates,
          events,
          peers: state.peers || [],
          peerMatches,
          graph: buildNetworkGraph(state, registry),
        });
      }

      // Create / claim a new company node (zero-config modular onboarding)
      if (method === 'POST' && pathname === '/api/companies') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        if (!name) return sendJson(res, 400, { error: 'Company name is required' });

        let slug = slugify(body.slug || name);
        if (state.companies.some((c) => c.slug === slug)) {
          slug = `${slug}-${Math.floor(Math.random() * 900 + 100)}`;
        }

        const requestedModules = Array.isArray(body.installedModules) && body.installedModules.length > 0
          ? body.installedModules
          : ['quiet-door', 'ledger', 'work', 'capacity', 'relations', 'network', 'autonomy'];

        const company = ensureCompanyCollections({
          id: createId('cmp'),
          slug,
          name,
          uboGroup: createId('ubo'),
          sector: String(body.sector || 'Independent Company').trim(),
          customerProfile: String(body.customerProfile || 'B2B customers').trim(),
          region: String(body.region || 'NL').trim(),
          certifications: Array.isArray(body.certifications) ? body.certifications : [],
          autonomyLevel: 0,
          approvedActions: 0,
          coldQuotaUsed: 0,
          installedModules: [],
        });

        for (const modId of requestedModules) {
          registry.install(company, modId);
        }

        state.companies.push(company);
        if (body.initialFootprint) {
          ingestRawFootprint(company, { sourceType: 'onboarding', rawText: body.initialFootprint });
        }
        persist();
        return sendJson(res, 201, { company });
      }

      // Modular System Tree: List / Install / Uninstall per company
      const modListMatch = pathname.match(/^\/api\/companies\/([^/]+)\/modules$/);
      if (method === 'GET' && modListMatch) {
        const company = state.companies.find((c) => c.id === modListMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        return sendJson(res, 200, { modules: registry.listCatalog(company) });
      }

      const modInstallMatch = pathname.match(/^\/api\/companies\/([^/]+)\/modules\/install$/);
      if (method === 'POST' && modInstallMatch) {
        const company = state.companies.find((c) => c.id === modInstallMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const result = registry.install(company, body.moduleId);
        bus.emit('system.module_installed', {
          companyId: company.id,
          summary: `Installed module(s): ${result.added.join(', ') || body.moduleId}`,
        }, { state, registry });
        persist();
        return sendJson(res, 200, { ...result, modules: registry.listCatalog(company) });
      }

      const modUninstallMatch = pathname.match(/^\/api\/companies\/([^/]+)\/modules\/uninstall$/);
      if (method === 'POST' && modUninstallMatch) {
        const company = state.companies.find((c) => c.id === modUninstallMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const result = registry.uninstall(company, body.moduleId);
        bus.emit('system.module_uninstalled', {
          companyId: company.id,
          summary: `Uninstalled module: ${body.moduleId}`,
        }, { state, registry });
        persist();
        return sendJson(res, 200, { ...result, modules: registry.listCatalog(company) });
      }

      // Module: Work (create & complete -> auto-triggers Ledger on out-of-scope hours!)
      const workCreateMatch = pathname.match(/^\/api\/companies\/([^/]+)\/work$/);
      if (method === 'POST' && workCreateMatch) {
        const company = state.companies.find((c) => c.id === workCreateMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const result = createWorkItem(company, body, { bus, state, registry });
        persist();
        return sendJson(res, 201, result);
      }

      const workCompleteMatch = pathname.match(/^\/api\/companies\/([^/]+)\/work\/([^/]+)\/complete$/);
      if (method === 'POST' && workCompleteMatch) {
        const company = state.companies.find((c) => c.id === workCompleteMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const result = completeWorkItem(company, workCompleteMatch[2], { bus, state, registry });
        persist();
        return sendJson(res, 200, result);
      }

      // Module: Ledger (create invoice & bank-reconcile -> auto-triggers Network verified proof + quota!)
      const invCreateMatch = pathname.match(/^\/api\/companies\/([^/]+)\/invoices$/);
      if (method === 'POST' && invCreateMatch) {
        const company = state.companies.find((c) => c.id === invCreateMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const result = createInvoice(company, body, { registry });
        persist();
        return sendJson(res, 201, result);
      }

      const invReconcileMatch = pathname.match(/^\/api\/companies\/([^/]+)\/invoices\/([^/]+)\/reconcile$/);
      if (method === 'POST' && invReconcileMatch) {
        const company = state.companies.find((c) => c.id === invReconcileMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const result = reconcileInvoice(company, invReconcileMatch[2], { bus, state, registry });
        persist();
        return sendJson(res, 200, result);
      }

      // Module: Capacity (log idle hours or shortage -> auto-updates Vector Space & Morning Cards!)
      const capCreateMatch = pathname.match(/^\/api\/companies\/([^/]+)\/capacity$/);
      if (method === 'POST' && capCreateMatch) {
        const company = state.companies.find((c) => c.id === capCreateMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const result = logCapacitySlot(company, body, { bus, state, registry });
        persist();
        return sendJson(res, 201, result);
      }

      // Module: Relations
      const relCreateMatch = pathname.match(/^\/api\/companies\/([^/]+)\/relations$/);
      if (method === 'POST' && relCreateMatch) {
        const company = state.companies.find((c) => c.id === relCreateMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const result = addRelation(company, body, { registry });
        persist();
        return sendJson(res, 201, result);
      }

      // Local-only LLM status probe (Ollama on 127.0.0.1 vs local deterministic fallback)
      if (method === 'GET' && pathname === '/api/llm/status') {
        const status = await probeLocalOllama();
        return sendJson(res, 200, status);
      }

      // Ingest raw footprint (email, invoice snippet, capacity note, or raw owner truth)
      const ingestMatch = pathname.match(/^\/api\/companies\/([^/]+)\/ingest$/);
      if (method === 'POST' && ingestMatch) {
        const company = state.companies.find((c) => c.id === ingestMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const result = await ingestRawFootprintAsync(company, body);
        bus.emit('kernel.footprint_ingested', {
          companyId: company.id,
          summary: `Ingested ${result.created.length} signal(s) via ${result.extractor} (${body.sourceType || 'owner_note'})`,
        }, { state, registry });
        persist();
        return sendJson(res, 201, result);
      }

      // Update earned autonomy level (only by explicit human opt-in and never while deadman stop is active)
      const autonomyMatch = pathname.match(/^\/api\/companies\/([^/]+)\/autonomy$/);
      if (method === 'POST' && autonomyMatch) {
        const company = state.companies.find((c) => c.id === autonomyMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const level = Math.max(0, Math.min(3, Number(body.level || 0)));
        if (level > 0) {
          assertActionAllowed(company, { euroAmount: 0, autonomous: false });
        }
        company.autonomyLevel = level;
        persist();
        return sendJson(res, 200, { autonomyLevel: company.autonomyLevel });
      }

      // OpenOS Intent Synthesizer: generate a dynamic UI view on command from the unified root
      const intentMatch = pathname.match(/^\/api\/companies\/([^/]+)\/intent$/);
      if (method === 'POST' && intentMatch) {
        const company = state.companies.find((c) => c.id === intentMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const view = synthesizeIntentView(company, state, registry, body.intent);
        bus.emit('kernel.intent_synthesized', {
          companyId: company.id,
          summary: `Synthesized UI for intent: "${body.intent.slice(0, 60)}"`,
        }, { state, registry });
        persist();
        return sendJson(res, 200, { view });
      }

      // Pin / Save synthesized view for continuity
      const viewsMatch = pathname.match(/^\/api\/companies\/([^/]+)\/views$/);
      if (method === 'POST' && viewsMatch) {
        const company = state.companies.find((c) => c.id === viewsMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        if (!body.intent || !body.title) return sendJson(res, 400, { error: 'title and intent are required' });
        company.savedViews = company.savedViews || [];
        const saved = {
          id: createId('pin'),
          title: String(body.title).trim(),
          intent: String(body.intent).trim(),
          pinnedAt: new Date().toISOString(),
        };
        company.savedViews.unshift(saved);
        persist();
        return sendJson(res, 201, { savedView: saved, savedViews: company.savedViews });
      }

      const viewDeleteMatch = pathname.match(/^\/api\/companies\/([^/]+)\/views\/([^/]+)$/);
      if (method === 'DELETE' && viewDeleteMatch) {
        const company = state.companies.find((c) => c.id === viewDeleteMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        company.savedViews = (company.savedViews || []).filter((v) => v.id !== viewDeleteMatch[2]);
        persist();
        return sendJson(res, 200, { savedViews: company.savedViews });
      }

      // OpenOS Deadman Switch (Emergency Stop & Explicit Resume)
      const deadmanStopMatch = pathname.match(/^\/api\/companies\/([^/]+)\/deadman\/stop$/);
      if (method === 'POST' && deadmanStopMatch) {
        const company = state.companies.find((c) => c.id === deadmanStopMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const guard = triggerDeadmanStop(company, body.reason, { bus, state, registry });
        persist();
        return sendJson(res, 200, { safetyGuard: guard, autonomyLevel: company.autonomyLevel });
      }

      const deadmanResumeMatch = pathname.match(/^\/api\/companies\/([^/]+)\/deadman\/resume$/);
      if (method === 'POST' && deadmanResumeMatch) {
        const company = state.companies.find((c) => c.id === deadmanResumeMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const guard = resumeFromDeadman(company, { bus, state, registry });
        persist();
        return sendJson(res, 200, { safetyGuard: guard, autonomyLevel: company.autonomyLevel });
      }

      // Open Multi-Node Federation API (Peer Discovery & Cross-Node Handshake)
      if (method === 'GET' && pathname === '/api/peers') {
        return sendJson(res, 200, { peers: state.peers || [] });
      }

      if (method === 'POST' && pathname === '/api/peers/discover') {
        const body = await readJsonBody(req);
        if (!body.peerUrl) return sendJson(res, 400, { error: 'peerUrl is required' });
        const peer = await discoverPeer(state, body.peerUrl, { bus, registry });
        persist();
        return sendJson(res, 200, { peer, peers: state.peers });
      }

      const peerHandshakeMatch = pathname.match(/^\/api\/companies\/([^/]+)\/peers\/handshake$/);
      if (method === 'POST' && peerHandshakeMatch) {
        const company = state.companies.find((c) => c.id === peerHandshakeMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const result = await sendFederatedHandshake(company, body, { bus, state, registry });
        persist();
        return sendJson(res, 202, result);
      }

      // Decide on a Morning Card (yes / no / later)
      const cardMatch = pathname.match(/^\/api\/companies\/([^/]+)\/cards\/([^/]+)\/decide$/);
      if (method === 'POST' && cardMatch) {
        const company = state.companies.find((c) => c.id === cardMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const cardId = decodeURIComponent(cardMatch[2]);
        const body = await readJsonBody(req);
        const decision = body.decision || 'later';

        company.dismissedCardIds = company.dismissedCardIds || [];
        let replyLink = null;
        const alreadyDismissed = company.dismissedCardIds.includes(cardId);

        if (decision === 'yes' && !alreadyDismissed) {
          company.approvedActions = (company.approvedActions || 0) + 1;
          if (body.targetCompanyName) {
            replyLink = createReplyLink(state, {
              fromCompany: company,
              toCompanyId: body.targetCompanyId,
              toCompanyName: body.targetCompanyName,
              subject: body.title || 'Substrate availability check',
              summary: body.body || '',
              cardId,
            });
          }
          company.dismissedCardIds.push(cardId);
        } else if (decision === 'no' && !alreadyDismissed) {
          company.dismissedCardIds.push(cardId);
        }

        persist();
        return sendJson(res, 200, { decision, approvedActions: company.approvedActions, replyLink });
      }

      // Sign a double-blind strategic mandate (M&A / succession / joint venture)
      if (method === 'POST' && pathname === '/api/mandates') {
        const body = await readJsonBody(req);
        const company = state.companies.find((c) => c.id === body.companyId);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        if (!body.criteria || !body.releaseContact) {
          return sendJson(res, 400, { error: 'Criteria and releaseContact are required' });
        }

        const mandate = {
          id: createId('mnd'),
          companyId: company.id,
          intent: body.intent || 'joint_venture',
          criteria: String(body.criteria).trim(),
          releaseContact: String(body.releaseContact).trim(),
          status: 'active',
          createdAt: new Date().toISOString(),
        };
        state.mandates = state.mandates || [];
        state.mandates.push(mandate);
        persist();
        return sendJson(res, 201, {
          mandate,
          note: 'Stored privately. Zero hints are shared unless another party independently signs a matching mandate.',
        });
      }

      // Public Quiet Front Door API (GET metadata + POST cold submission with constant neutral receipt)
      const apiDoorMatch = pathname.match(/^\/api\/door\/([^/]+)$/);
      if (apiDoorMatch) {
        const slug = apiDoorMatch[1];
        const target = state.companies.find((c) => c.slug === slug);
        if (!target || !registry.isInstalled(target, 'quiet-door')) {
          return sendJson(res, 404, { error: 'Front door not active' });
        }
        if (method === 'GET') {
          return sendJson(res, 200, {
            slug: target.slug,
            name: target.name,
            sector: target.sector,
            region: target.region,
          });
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const result = receiveColdInbound(state, slug, body);
          if (!result.ok) return sendJson(res, result.statusCode, { error: result.error });
          bus.emit('door.inbound_received', {
            companyId: target.id,
            summary: `Quiet Front Door processed inbound submission (${result.receipt.reference})`,
          }, { state, registry });
          persist();
          return sendJson(res, result.statusCode, result.receipt);
        }
      }

      // Account-free 1-Click Outbound Reply API
      const apiReplyMatch = pathname.match(/^\/api\/reply\/([^/]+)$/);
      if (apiReplyMatch) {
        const token = apiReplyMatch[1];
        if (method === 'GET') {
          const link = (state.replyLinks || []).find((l) => l.token === token);
          if (!link) return sendJson(res, 404, { error: 'Reply link not found' });
          return sendJson(res, 200, { link });
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const updated = submitOneClickReply(state, token, body);
          if (!updated) return sendJson(res, 404, { error: 'Reply link not found' });

          let effects = [];
          if (updated.reply?.choice === 'yes') {
            const fromCompany = state.companies.find((c) => c.id === updated.fromCompanyId);
            if (fromCompany) {
              const cascade = bus.emit('relations.partner_confirmed', {
                companyId: fromCompany.id,
                company: fromCompany,
                link: updated,
                summary: `Partner ${updated.toCompanyName} confirmed "${updated.subject}" via 1-click reply`,
              }, { state, registry });
              effects = cascade.effects;
            }
          }

          persist();
          return sendJson(res, 200, {
            link: updated,
            effects,
            claimMessage: 'Answered in seconds with zero account. Claim your own Substrate quiet front door in 2 minutes.',
            claimUrl: '/?claim=1',
          });
        }
      }

      // Export entire company graph in open schema (anti-lock-in invariant)
      const exportMatch = pathname.match(/^\/api\/companies\/([^/]+)\/export$/);
      if (method === 'GET' && exportMatch) {
        const company = state.companies.find((c) => c.id === exportMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        return sendJson(res, 200, { exportedAt: new Date().toISOString(), schema: 'substrate/0.2', company });
      }

      // =========================================================================
      // SPORT 1: DE STILLE WERKBANK & DRIE BOEKEN (Stukken / Bron / Mandaat / Gevolg)
      // =========================================================================
      const werkbankBaseDir = path.join(path.dirname(dataPath), 'werkbank-dossiers');

      if (method === 'GET' && pathname === '/api/werkbank/dossiers') {
        fs.mkdirSync(werkbankBaseDir, { recursive: true });
        const existingIds = fs
          .readdirSync(werkbankBaseDir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name)
          .sort();
        return sendJson(res, 200, {
          baseDir: werkbankBaseDir,
          existingIds,
          demos: DEMO_DOSSIERS.map(({ id, title, sector, description }) => ({ id, title, sector, description })),
        });
      }

      const wbDemoMatch = pathname.match(/^\/api\/werkbank\/demos\/([a-z0-9_-]+)$/);
      if (method === 'POST' && wbDemoMatch) {
        const result = materializeDemoDossier(werkbankBaseDir, wbDemoMatch[1]);
        const stateSnap = result.root.reconstruct();
        const manifest = result.root.verifyManifest();
        return sendJson(res, 200, {
          dossierId: result.spec.id,
          title: result.spec.title,
          analysis: result.analysis,
          reconstruct: stateSnap,
          manifest,
        });
      }

      const wbGetMatch = pathname.match(/^\/api\/werkbank\/dossiers\/([a-z0-9_-]+)$/);
      if (method === 'GET' && wbGetMatch) {
        const dir = path.join(werkbankBaseDir, wbGetMatch[1]);
        if (!fs.existsSync(dir)) return sendJson(res, 404, { error: 'Dossier niet gevonden' });
        const q = url.searchParams.get('q') || '';
        const root = new DossierRoot(dir, wbGetMatch[1]);
        const analysis = analyzeDossier(dir, q);
        const stateSnap = root.reconstruct();
        const manifest = root.verifyManifest();
        const werkbladPath = path.join(dir, 'Werkblad.txt');
        const werkblad = fs.existsSync(werkbladPath) ? fs.readFileSync(werkbladPath, 'utf8') : '';
        return sendJson(res, 200, { dossierId: wbGetMatch[1], analysis, reconstruct: stateSnap, manifest, werkblad });
      }

      const wbStukMatch = pathname.match(/^\/api\/werkbank\/dossiers\/([a-z0-9_-]+)\/stuk$/);
      if (method === 'POST' && wbStukMatch) {
        const body = await readJsonBody(req);
        const dir = path.join(werkbankBaseDir, wbStukMatch[1]);
        const root = new DossierRoot(dir, wbStukMatch[1]);
        const filename = String(body.filename || `stuk-${Date.now()}.txt`).trim();
        const content = String(body.content || '');
        if (!content.trim()) return sendJson(res, 400, { error: 'Bestandsinhoud mag niet leeg zijn' });
        const stuk = root.addStuk(filename, content);
        const analysis = analyzeDossier(dir, body.query || '');
        return sendJson(res, 201, { stuk: { filename: stuk.filename, sha256: stuk.sha256 }, analysis });
      }

      const wbNoteMatch = pathname.match(/^\/api\/werkbank\/dossiers\/([a-z0-9_-]+)\/note$/);
      if (method === 'POST' && wbNoteMatch) {
        const body = await readJsonBody(req);
        const dir = path.join(werkbankBaseDir, wbNoteMatch[1]);
        const root = new DossierRoot(dir, wbNoteMatch[1]);
        const note = root.appendBron({
          title: body.title || 'Vakmens-waarneming',
          literalQuote: String(body.text || '').trim(),
          author: body.author || 'Vakmens op locatie',
          membrane: body.membrane === 'intern' ? 'intern' : 'gedeeld',
          subject: body.subject || 'locatie',
        });
        const analysis = analyzeDossier(dir);
        return sendJson(res, 201, { bron: note, analysis });
      }

      const wbReopenMatch = pathname.match(/^\/api\/werkbank\/dossiers\/([a-z0-9_-]+)\/reopen$/);
      if (method === 'POST' && wbReopenMatch) {
        const body = await readJsonBody(req);
        const dir = path.join(werkbankBaseDir, wbReopenMatch[1]);
        const root = new DossierRoot(dir, wbReopenMatch[1]);
        const bron = root.appendBron({
          title: body.title || 'Nieuwe waarneming ter plekke',
          literalQuote: String(body.observation || '').trim(),
          author: body.author || 'Uitvoerder ter plekke',
          membrane: 'gedeeld',
          subject: body.workPart || 'algemeen',
        });
        const gevolg = root.appendGevolg({
          title: body.title || 'Gerichte heropening',
          action: 'heropend',
          workPart: body.workPart || 'algemeen',
          affectsAssumption: String(body.assumption || '').trim(),
          assumptionVerdict: body.verdict || 'weerlegd',
          supportingBronIds: [bron.id],
          author: body.author || 'Uitvoerder ter plekke',
          summary: String(body.observation || '').trim(),
        });
        const analysis = analyzeDossier(dir);
        return sendJson(res, 201, { bron, gevolg, analysis, reconstruct: root.reconstruct() });
      }

      const wbBladMatch = pathname.match(/^\/api\/werkbank\/dossiers\/([a-z0-9_-]+)\/overdrachtsblad$/);
      if (method === 'POST' && wbBladMatch) {
        const body = await readJsonBody(req);
        const dir = path.join(werkbankBaseDir, wbBladMatch[1]);
        const blad = generateOverdrachtsblad(dir, body || {});
        const strook = body.includeStrook
          ? generateTweedeKeerStrook({
              senderName: body.senderName || 'Piet Hoveniers BV',
              iban: body.iban || 'NL91ABNA0417164300',
              amountEur: body.amountEur || 1250,
              reference: blad.code,
              secondTimeNote: body.secondTimeNote,
              replyEmail: body.replyEmail,
            })
          : null;
        return sendJson(res, 200, { blad, strook });
      }

      const wbDeleteCacheMatch = pathname.match(/^\/api\/werkbank\/dossiers\/([a-z0-9_-]+)\/verwijderproef$/);
      if (method === 'POST' && wbDeleteCacheMatch) {
        const dir = path.join(werkbankBaseDir, wbDeleteCacheMatch[1]);
        if (!fs.existsSync(dir)) return sendJson(res, 404, { error: 'Dossier niet gevonden' });
        const root = new DossierRoot(dir, wbDeleteCacheMatch[1]);
        root.clearCache();
        const reconstructed = root.reconstruct();
        const manifest = root.verifyManifest();
        return sendJson(res, 200, {
          cacheDeleted: !reconstructed.hasCache,
          manifest,
          reconstructed,
          passed: !reconstructed.hasCache && manifest.valid,
        });
      }

      // Reset demo data cleanly
      if (method === 'POST' && pathname === '/api/reset') {
        if (fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
        state = loadState(dataPath);
        return sendJson(res, 200, { reset: true });
      }

      // Public HTML routes: /door/:slug, /reply/:token, and main app /
      if (method === 'GET' && pathname.startsWith('/door/')) {
        return sendFile(res, path.join(PUBLIC_DIR, 'door.html'));
      }
      if (method === 'GET' && pathname.startsWith('/reply/')) {
        return sendFile(res, path.join(PUBLIC_DIR, 'reply.html'));
      }
      if (method === 'GET' && pathname === '/') {
        return sendFile(res, path.join(PUBLIC_DIR, 'index.html'));
      }

      // Static assets from public/
      if (method === 'GET') {
        const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
        const assetPath = path.join(PUBLIC_DIR, safePath);
        if (assetPath.startsWith(PUBLIC_DIR) && fs.existsSync(assetPath) && fs.statSync(assetPath).isFile()) {
          return sendFile(res, assetPath);
        }
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 400, { error: err.message || 'Bad request' });
    }
  });

  return server;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const port = Number(process.env.PORT || 3141);
  const dataPath = process.env.SUBSTRATE_DATA
    ? path.resolve(process.cwd(), process.env.SUBSTRATE_DATA)
    : DEFAULT_DATA_PATH;
  const server = createSubstrateServer({ dataPath });
  server.listen(port, () => {
    console.log(`Substrate OS running quietly at http://localhost:${port}`);
    console.log(`Data store:                ${dataPath}`);
    console.log(`Open discovery manifest:   http://localhost:${port}/.well-known/substrate.json`);
  });
}
