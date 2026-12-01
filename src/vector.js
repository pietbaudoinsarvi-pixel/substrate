// Substrate Vector Space Engine
// Zero-dependency dual-space embeddings (demand, supply, context) with optional OpenAI upgrade.

export const DIMENSIONS = 96;

// Multilingual concept anchors so distinct human phrasing lands in the same region of the space.
// Open-vocabulary tokens and character trigrams fill the remaining dimensions automatically.
const CONCEPT_GROUPS = [
  ['cloud', 'm365', 'microsoft', 'intune', 'azure', 'werkplek', 'workplace', 'endpoint', 'migration', 'migratie', 'saas'],
  ['security', 'soc', 'siem', 'cyber', 'cybersecurity', 'iso27001', 'nis2', 'pentest', 'monitoring', 'beveiliging', 'zero-trust'],
  ['stainless', 'rvs', 'welding', 'lassen', 'metal', 'metaal', 'cnc', 'machining', 'precision', 'precisie', 'verspaning', 'fabrication'],
  ['food', 'dairy', 'zuivel', 'hygienic', 'hygienisch', 'voeding', 'pharma', 'cleanroom', 'sanitary', 'haccp'],
  ['logistics', 'transport', 'freight', 'vracht', 'warehouse', 'magazijn', 'coldchain', 'koelketen', 'pallet', 'distribution', 'distributie'],
  ['software', 'engineering', 'developer', 'typescript', 'node', 'python', 'backend', 'api', 'devops', 'platform', 'ai', 'agent'],
  ['healthcare', 'zorg', 'hospital', 'ziekenhuis', 'clinic', 'nen7510', 'medical', 'medisch'],
  ['government', 'gemeente', 'municipality', 'public', 'overheid', 'tender', 'aanbesteding'],
  ['manufacturing', 'factory', 'fabriek', 'industrial', 'industrie', 'automation', 'plc', 'robotics', 'robot', 'machine'],
  ['energy', 'solar', 'grid', 'installatie', 'hvac', 'electrical', 'elektro', 'building', 'gebouw'],
  ['night', 'nacht', 'shift', 'weekend', 'urgent', 'spoed', 'bench', 'idle', 'surplus', 'capaciteit', 'capacity'],
  ['succession', 'opvolging', 'acquisition', 'overname', 'merger', 'fusie', 'partnership', 'samenwerking', 'coalition', 'joint'],
];

function fnv1a(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(text) {
  const norm = normalizeText(text);
  if (!norm) return [];
  return norm.split(' ').filter((w) => w.length >= 2);
}

export function l2Normalize(vec) {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    sumSq += vec[i] * vec[i];
  }
  if (sumSq === 0) return vec;
  const inv = 1 / Math.sqrt(sumSq);
  return vec.map((v) => v * inv);
}

// Lightweight bounded cache (OpenOS Budget Law: cache-first, never recompute identical text embeddings)
const EMBED_CACHE = new Map();
const MAX_EMBED_CACHE = 4096;

export function embedLocal(text) {
  const key = String(text || '');
  const cached = EMBED_CACHE.get(key);
  if (cached) return cached;

  const vec = new Array(DIMENSIONS).fill(0);
  const tokens = tokenize(key);
  if (tokens.length === 0) return vec;

  // 1. Concept anchors (first 24 dimensions: 2 dimensions per concept cluster for rich separation)
  for (const token of tokens) {
    for (let g = 0; g < CONCEPT_GROUPS.length; g += 1) {
      const group = CONCEPT_GROUPS[g];
      if (group.some((kw) => token === kw || (token.length >= 4 && kw.includes(token)) || (kw.length >= 4 && token.includes(kw)))) {
        vec[g * 2] += 2.4;
        vec[g * 2 + 1] += 1.1;
      }
    }

    // 2. Open-vocabulary word hashing into dimensions 24..95
    const idx = 24 + (fnv1a(token) % (DIMENSIONS - 24));
    const sign = (fnv1a(`s:${token}`) & 1) === 0 ? 1 : -1;
    vec[idx] += 1.0 * sign;

    // 3. Character trigrams for morphological robustness (e.g. laswerk vs lassen, migratie vs migration)
    if (token.length >= 4) {
      for (let i = 0; i <= token.length - 3; i += 1) {
        const tri = token.slice(i, i + 3);
        const tidx = 24 + (fnv1a(`t:${tri}`) % (DIMENSIONS - 24));
        const tsign = (fnv1a(`ts:${tri}`) & 1) === 0 ? 1 : -1;
        vec[tidx] += 0.25 * tsign;
      }
    }
  }

  const normalized = l2Normalize(vec);
  if (EMBED_CACHE.size >= MAX_EMBED_CACHE) {
    const oldestKey = EMBED_CACHE.keys().next().value;
    EMBED_CACHE.delete(oldestKey);
  }
  EMBED_CACHE.set(key, normalized);
  return normalized;
}

export async function embedText(text) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (apiKey && process.env.SUBSTRATE_USE_REMOTE_EMBEDDINGS === '1') {
    try {
      const res = await fetch('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'text-embedding-3-small',
          input: String(text || '').slice(0, 4000),
          dimensions: DIMENSIONS,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.data?.[0]?.embedding)) {
          return l2Normalize(data.data[0].embedding);
        }
      }
    } catch {
      // Fall back cleanly to local deterministic vector space
    }
  }
  return embedLocal(text);
}

export function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

export function averageVectors(vectors) {
  if (!vectors || vectors.length === 0) return new Array(DIMENSIONS).fill(0);
  const out = new Array(DIMENSIONS).fill(0);
  for (const v of vectors) {
    for (let i = 0; i < DIMENSIONS; i += 1) {
      out[i] += v[i] || 0;
    }
  }
  return l2Normalize(out);
}

export function computeCompanyVectors(company) {
  const demandText = (company.demands || [])
    .filter((d) => d.status !== 'revoked')
    .map((d) => `${d.title} ${d.description} ${(d.skills || []).join(' ')}`)
    .join(' ');

  const supplyText = [
    ...(company.supplies || [])
      .filter((s) => s.status !== 'revoked')
      .map((s) => `${s.title} ${s.description} ${(s.skills || []).join(' ')}`),
    ...(company.proofs || [])
      .filter((p) => !p.credited)
      .map((p) => `${p.service} ${p.domain}`),
  ].join(' ');

  const contextText = [
    company.sector || '',
    company.customerProfile || '',
    company.region || '',
    ...(company.certifications || []),
    ...(company.proofs || []).map((p) => p.domain || ''),
  ].join(' ');

  const demandVector = embedLocal(demandText);
  const supplyVector = embedLocal(supplyText);
  const contextVector = embedLocal(contextText);
  const identityVector = averageVectors([demandVector, supplyVector, contextVector]);

  return { demandVector, supplyVector, contextVector, identityVector };
}

// Complementarity: high shared customer/sector context + distinct capabilities = partnership or M&A synergy.
export function complementarityScore(companyA, companyB) {
  const vecA = computeCompanyVectors(companyA);
  const vecB = computeCompanyVectors(companyB);
  const sharedContext = Math.max(0, cosineSimilarity(vecA.contextVector, vecB.contextVector));
  const supplyOverlap = Math.max(0, cosineSimilarity(vecA.supplyVector, vecB.supplyVector));
  const distinctness = Math.max(0, 1 - supplyOverlap);
  return Number((sharedContext * distinctness).toFixed(4));
}

// Deterministic 2D projection via centered 2-axis power iteration (lightweight PCA)
// so visually close nodes on the Mycelium Canvas reflect real proximity in vector space.
export function projectNetwork2D(companies) {
  if (!companies || companies.length === 0) return [];
  const raw = companies.map((c) => computeCompanyVectors(c).identityVector);
  const n = raw.length;
  const mean = new Array(DIMENSIONS).fill(0);
  for (const v of raw) {
    for (let d = 0; d < DIMENSIONS; d += 1) mean[d] += v[d] / n;
  }
  const centered = raw.map((v) => v.map((val, d) => val - mean[d]));

  function powerAxis(matrix, orthoTo = null) {
    let axis = new Array(DIMENSIONS).fill(0).map((_, i) => Math.sin(i * 1.618 + (orthoTo ? 2.1 : 0.3)));
    axis = l2Normalize(axis);
    for (let iter = 0; iter < 18; iter += 1) {
      const next = new Array(DIMENSIONS).fill(0);
      for (const row of matrix) {
        let dot = 0;
        for (let d = 0; d < DIMENSIONS; d += 1) dot += row[d] * axis[d];
        for (let d = 0; d < DIMENSIONS; d += 1) next[d] += row[d] * dot;
      }
      if (orthoTo) {
        let proj = 0;
        for (let d = 0; d < DIMENSIONS; d += 1) proj += next[d] * orthoTo[d];
        for (let d = 0; d < DIMENSIONS; d += 1) next[d] -= proj * orthoTo[d];
      }
      axis = l2Normalize(next);
    }
    return axis;
  }

  const axisX = powerAxis(centered);
  const axisY = powerAxis(centered, axisX);

  const coords = centered.map((row) => {
    let x = 0;
    let y = 0;
    for (let d = 0; d < DIMENSIONS; d += 1) {
      x += row[d] * axisX[d];
      y += row[d] * axisY[d];
    }
    return { x, y };
  });

  // Scale neatly into [0.12, 0.88] canvas coordinates
  const xs = coords.map((c) => c.x);
  const ys = coords.map((c) => c.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;

  return companies.map((company, idx) => ({
    id: company.id,
    slug: company.slug,
    name: company.name,
    sector: company.sector,
    region: company.region,
    x: Number((0.14 + ((coords[idx].x - minX) / spanX) * 0.72).toFixed(4)),
    y: Number((0.16 + ((coords[idx].y - minY) / spanY) * 0.68).toFixed(4)),
  }));
}
