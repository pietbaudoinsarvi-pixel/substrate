// Substrate Kernel: 100% Local-Only LLM & Embedding Adapter (Ollama)
// Hard architectural invariant: by default, ZERO bytes ever leave localhost.
// Any non-loopback URL is rejected unless SUBSTRATE_ALLOW_REMOTE_LLM=1 is explicitly set.

import { l2Normalize } from '../vector.js';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function getLocalLlmConfig() {
  const url = process.env.SUBSTRATE_OLLAMA_URL || 'http://127.0.0.1:11434';
  const chatModel = process.env.SUBSTRATE_CHAT_MODEL || 'qwen3.5:9b';
  const embedModel = process.env.SUBSTRATE_EMBED_MODEL || 'bge-m3';
  const allowRemote = process.env.SUBSTRATE_ALLOW_REMOTE_LLM === '1';
  const disabled = process.env.SUBSTRATE_LOCAL_LLM === '0';
  return { url, chatModel, embedModel, allowRemote, disabled };
}

export function assertLocalOnlyUrl(rawUrl, allowRemote = false) {
  const parsed = new URL(String(rawUrl || '').trim());
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Local LLM URL must use http or https');
  }
  if (!allowRemote && !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `Local-only invariant blocked non-loopback LLM host "${parsed.hostname}". Substrate keeps private company data on localhost.`
    );
  }
  return parsed.origin;
}

export async function probeLocalOllama(overrideConfig = null) {
  const cfg = { ...getLocalLlmConfig(), ...(overrideConfig || {}) };
  if (cfg.disabled) {
    return {
      mode: 'deterministic_local',
      localOnly: !cfg.allowRemote,
      ollamaReachable: false,
      chatModel: cfg.chatModel,
      embedModel: cfg.embedModel,
      installedModels: [],
    };
  }

  const origin = assertLocalOnlyUrl(cfg.url, cfg.allowRemote);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);

  try {
    const res = await fetch(`${origin}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const installedModels = (data.models || []).map((m) => m.name);
    const hasChat = installedModels.some((n) => n === cfg.chatModel || n.startsWith(`${cfg.chatModel}:`));
    const hasEmbed = installedModels.some((n) => n === cfg.embedModel || n.startsWith(`${cfg.embedModel}:`));

    return {
      mode: hasChat ? 'ollama_local' : 'deterministic_local',
      localOnly: !cfg.allowRemote,
      ollamaReachable: true,
      url: origin,
      chatModel: cfg.chatModel,
      embedModel: cfg.embedModel,
      hasChatModel: hasChat,
      hasEmbedModel: hasEmbed,
      installedModels,
    };
  } catch {
    clearTimeout(timer);
    return {
      mode: 'deterministic_local',
      localOnly: !cfg.allowRemote,
      ollamaReachable: false,
      url: origin,
      chatModel: cfg.chatModel,
      embedModel: cfg.embedModel,
      hasChatModel: false,
      hasEmbedModel: false,
      installedModels: [],
    };
  }
}

const REMOTE_EMBED_CACHE = new Map();
const MAX_REMOTE_CACHE = 2048;

export async function embedViaOllama(text, overrideConfig = null) {
  const cfg = { ...getLocalLlmConfig(), ...(overrideConfig || {}) };
  if (cfg.disabled) return null;
  const origin = assertLocalOnlyUrl(cfg.url, cfg.allowRemote);
  const cacheKey = `${origin}:${cfg.embedModel}:${text}`;
  if (REMOTE_EMBED_CACHE.has(cacheKey)) return REMOTE_EMBED_CACHE.get(cacheKey);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${origin}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: cfg.embedModel,
        input: String(text || '').slice(0, 4000),
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const rawVec = Array.isArray(data?.embeddings?.[0])
      ? data.embeddings[0]
      : Array.isArray(data?.embedding)
        ? data.embedding
        : null;
    if (!rawVec || rawVec.length === 0) return null;

    const normalized = l2Normalize(rawVec);
    if (REMOTE_EMBED_CACHE.size >= MAX_REMOTE_CACHE) {
      REMOTE_EMBED_CACHE.delete(REMOTE_EMBED_CACHE.keys().next().value);
    }
    REMOTE_EMBED_CACHE.set(cacheKey, normalized);
    return normalized;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export const FOOTPRINT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['demand', 'supply', 'private_truth', 'both'] },
    title: { type: 'string' },
    description: { type: 'string' },
    skills: { type: 'array', items: { type: 'string' } },
    exclude: { type: 'array', items: { type: 'string' } },
    requiredCerts: { type: 'array', items: { type: 'string' } },
    weekStart: { type: ['integer', 'null'] },
    weekEnd: { type: ['integer', 'null'] },
    remoteOk: { type: 'boolean' },
  },
  required: ['kind', 'title', 'description', 'skills', 'exclude', 'requiredCerts', 'remoteOk'],
};

export async function extractFootprintWithOllama(rawText, overrideConfig = null) {
  const cfg = { ...getLocalLlmConfig(), ...(overrideConfig || {}) };
  if (cfg.disabled) return null;
  const origin = assertLocalOnlyUrl(cfg.url, cfg.allowRemote);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${origin}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: cfg.chatModel,
        stream: false,
        format: FOOTPRINT_JSON_SCHEMA,
        options: { temperature: 0 },
        messages: [
          {
            role: 'system',
            content:
              'You extract structured company signals for Substrate. Extract hard exclusions ("no WordPress", "geen plastic") into the exclude array without the negation word. Extract week numbers if present. Return strictly valid JSON matching the schema.',
          },
          {
            role: 'user',
            content: String(rawText || '').slice(0, 3000),
          },
        ],
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const content = data?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content);
    if (!parsed || typeof parsed.title !== 'string') return null;
    return {
      extractor: `ollama:${cfg.chatModel}`,
      parsed,
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export const MATCH_EVAL_SCHEMA = {
  type: 'object',
  properties: {
    fit: { type: 'boolean' },
    reason: { type: 'string' },
    calmSummary: { type: 'string' },
  },
  required: ['fit', 'reason', 'calmSummary'],
};

export async function evaluateMatchWithOllama({ demand, supply, supplierName }, overrideConfig = null) {
  const cfg = { ...getLocalLlmConfig(), ...(overrideConfig || {}) };
  if (cfg.disabled) return null;
  const origin = assertLocalOnlyUrl(cfg.url, cfg.allowRemote);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${origin}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: cfg.chatModel,
        stream: false,
        format: MATCH_EVAL_SCHEMA,
        options: { temperature: 0 },
        messages: [
          {
            role: 'system',
            content:
              'You are Layer 3 of Substrate. Verify whether the supplier truly satisfies the demand without violating any exclusions, time windows, or certifications. Write a calm two-sentence summary with no hype and no em dashes.',
          },
          {
            role: 'user',
            content: JSON.stringify({ demand, supply, supplierName }),
          },
        ],
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const parsed = JSON.parse(data?.message?.content || 'null');
    if (!parsed || typeof parsed.fit !== 'boolean') return null;
    return { model: cfg.chatModel, ...parsed };
  } catch {
    clearTimeout(timer);
    return null;
  }
}
