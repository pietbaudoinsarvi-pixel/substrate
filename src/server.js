// Substrate HTTP Server & Open Protocol Endpoints
// Zero-dependency Node.js server: REST API + Quiet Front Door + 1-Click Reply + /.well-known/substrate.json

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
  receiveColdInbound,
  submitOneClickReply,
} from './engine.js';
import { projectNetwork2D } from './vector.js';
import { DEFAULT_DATA_PATH, loadState, saveState } from './store.js';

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

function buildNetworkGraph(state) {
  const nodes = projectNetwork2D(state.companies);
  const edges = [];
  const seenSynergy = new Set();

  for (const company of state.companies) {
    const matches = findDemandSupplyMatches(company, state).slice(0, 2);
    for (const m of matches) {
      edges.push({
        kind: 'demand_supply',
        from: company.id,
        to: m.supplierId,
        score: m.score,
        label: m.demand.title,
      });
    }

    const synergies = findSynergyMatches(company, state).slice(0, 1);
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

  for (const mm of evaluateDoubleBlindMandates(state)) {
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

export function createSubstrateServer({ dataPath = DEFAULT_DATA_PATH } = {}) {
  let state = loadState(dataPath);

  const persist = () => saveState(state, dataPath);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';

    try {
      // Open Federation Discovery Manifest
      if (method === 'GET' && pathname === '/.well-known/substrate.json') {
        return sendJson(res, 200, {
          protocol: 'substrate/0.1',
          description: 'Quiet backend commerce representation and discovery node',
          principles: [
            'zero-leak neutral inbound receipts',
            'placement is never for sale',
            'earned UBO-grouped quota',
            'no cross-tenant supplier price leakage',
          ],
          doors: state.companies.map((c) => ({
            slug: c.slug,
            name: c.name,
            sector: c.sector,
            region: c.region,
            certifications: c.certifications || [],
            intakeEndpoint: `/api/door/${c.slug}`,
          })),
        });
      }

      // Full dashboard state for active UI
      if (method === 'GET' && pathname === '/api/state') {
        const activeId = url.searchParams.get('companyId') || state.companies[0]?.id;
        const active = state.companies.find((c) => c.id === activeId) || state.companies[0];
        const companiesSummary = state.companies.map((c) => ({
          id: c.id,
          slug: c.slug,
          name: c.name,
          sector: c.sector,
          region: c.region,
          certifications: c.certifications || [],
          autonomyLevel: c.autonomyLevel || 0,
          approvedActions: c.approvedActions || 0,
          quota: computeEarnedQuota(c, state.companies),
          proofSummary: computeRepeatProofSummary(c, state.companies),
        }));

        const cards = active ? generateMorningCards(active, state) : [];
        const inbound = active ? (state.inboundLog || []).filter((e) => e.targetId === active.id).slice(0, 12) : [];
        const replyLinks = active ? (state.replyLinks || []).filter((l) => l.fromCompanyId === active.id).slice(0, 10) : [];
        const ownMandates = active ? (state.mandates || []).filter((m) => m.companyId === active.id) : [];

        return sendJson(res, 200, {
          activeCompany: active,
          activeQuota: active ? computeEarnedQuota(active, state.companies) : null,
          activeProofSummary: active ? computeRepeatProofSummary(active, state.companies) : null,
          companies: companiesSummary,
          cards,
          inbound,
          replyLinks,
          ownMandates,
          graph: buildNetworkGraph(state),
        });
      }

      // Create / claim a new company node (zero-config 2-minute onboarding)
      if (method === 'POST' && pathname === '/api/companies') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        if (!name) return sendJson(res, 400, { error: 'Company name is required' });

        let slug = slugify(body.slug || name);
        if (state.companies.some((c) => c.slug === slug)) {
          slug = `${slug}-${Math.floor(Math.random() * 900 + 100)}`;
        }

        const company = {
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
          dismissedCardIds: [],
          demands: [],
          supplies: [],
          spends: [],
          proofs: [],
          internalAlerts: [],
          privateTruths: [],
        };

        state.companies.push(company);
        if (body.initialFootprint) {
          ingestRawFootprint(company, { sourceType: 'onboarding', rawText: body.initialFootprint });
        }
        persist();
        return sendJson(res, 201, { company });
      }

      // Ingest raw footprint (email, invoice snippet, capacity note, or raw owner truth)
      const ingestMatch = pathname.match(/^\/api\/companies\/([^/]+)\/ingest$/);
      if (method === 'POST' && ingestMatch) {
        const company = state.companies.find((c) => c.id === ingestMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const result = ingestRawFootprint(company, body);
        persist();
        return sendJson(res, 201, result);
      }

      // Update earned autonomy level (only by explicit human opt-in)
      const autonomyMatch = pathname.match(/^\/api\/companies\/([^/]+)\/autonomy$/);
      if (method === 'POST' && autonomyMatch) {
        const company = state.companies.find((c) => c.id === autonomyMatch[1]);
        if (!company) return sendJson(res, 404, { error: 'Company not found' });
        const body = await readJsonBody(req);
        const level = Math.max(0, Math.min(3, Number(body.level || 0)));
        company.autonomyLevel = level;
        persist();
        return sendJson(res, 200, { autonomyLevel: company.autonomyLevel });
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

        if (decision === 'yes') {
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
        } else if (decision === 'no') {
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
        if (method === 'GET') {
          const target = state.companies.find((c) => c.slug === slug);
          if (!target) return sendJson(res, 404, { error: 'Front door not found' });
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
          persist();
          return sendJson(res, 200, {
            link: updated,
            claimMessage: 'Answered in seconds with zero account. Claim your own Substrate quiet front door in 2 minutes.',
            claimUrl: '/?claim=1',
          });
        }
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
  const server = createSubstrateServer();
  server.listen(port, () => {
    console.log(`Substrate running quietly at http://localhost:${port}`);
    console.log(`Open discovery manifest:   http://localhost:${port}/.well-known/substrate.json`);
  });
}
