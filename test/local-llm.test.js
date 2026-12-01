import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import {
  assertLocalOnlyUrl,
  embedViaOllama,
  evaluateMatchWithOllama,
  probeLocalOllama,
} from '../src/kernel/local-llm.js';
import { ingestRawFootprintAsync } from '../src/engine.js';
import { createSeedState } from '../src/store.js';

test('Local-only invariant blocks all non-loopback LLM hosts by default', () => {
  assert.equal(assertLocalOnlyUrl('http://127.0.0.1:11434'), 'http://127.0.0.1:11434');
  assert.equal(assertLocalOnlyUrl('http://localhost:11434'), 'http://localhost:11434');

  assert.throws(
    () => assertLocalOnlyUrl('https://api.openai.com/v1'),
    /Local-only invariant blocked non-loopback LLM host/
  );
  assert.throws(
    () => assertLocalOnlyUrl('https://api.anthropic.com'),
    /Local-only invariant blocked non-loopback LLM host/
  );
  assert.throws(
    () => assertLocalOnlyUrl('http://10.0.0.5:11434'),
    /Local-only invariant blocked non-loopback LLM host/
  );
});

test('Local Ollama adapter integrates end-to-end against a loopback Ollama server and falls back cleanly when offline', async () => {
  // Spin up a local mock Ollama server on 127.0.0.1:0
  const mockOllama = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ models: [{ name: 'qwen3.5:9b' }, { name: 'bge-m3:latest' }] }));
      }
      if (req.url === '/api/embed') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ embeddings: [[3, 4, 0, 0]] }));
      }
      if (req.url === '/api/chat') {
        const body = JSON.parse(raw);
        const isMatchEval = body.messages?.[0]?.content?.includes('Layer 3 of Substrate');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (isMatchEval) {
          return res.end(
            JSON.stringify({
              message: {
                content: JSON.stringify({
                  fit: true,
                  reason: 'Certified ISO-27001 and available in weeks 12 to 15.',
                  calmSummary: 'IJssel Cyber can cover your SOC requirement in week 12 with verified healthcare proof.',
                }),
              },
            })
          );
        }
        return res.end(
          JSON.stringify({
            message: {
              content: JSON.stringify({
                kind: 'demand',
                title: 'ISO-27001 SOC partner needed W12-W16',
                description: 'Need 24/7 SOC monitoring in healthcare, no WordPress agencies.',
                skills: ['soc', 'siem', 'healthcare'],
                exclude: ['WordPress'],
                requiredCerts: ['ISO-27001'],
                weekStart: 12,
                weekEnd: 16,
                remoteOk: true,
              }),
            },
          })
        );
      }
      res.writeHead(404);
      res.end();
    });
  });

  await new Promise((resolve) => mockOllama.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${mockOllama.address().port}`;

  try {
    // 1. Probe detects local models
    const probe = await probeLocalOllama({ url, chatModel: 'qwen3.5:9b', embedModel: 'bge-m3' });
    assert.equal(probe.mode, 'ollama_local');
    assert.equal(probe.localOnly, true);
    assert.equal(probe.hasChatModel, true);
    assert.equal(probe.hasEmbedModel, true);

    // 2. Local embedding normalizes vector ([3, 4, 0, 0] -> [0.6, 0.8, 0, 0])
    const vec = await embedViaOllama('hygienic RVS welding', { url, embedModel: 'bge-m3' });
    assert.equal(vec.length, 4);
    assert.ok(Math.abs(vec[0] - 0.6) < 1e-6);
    assert.ok(Math.abs(vec[1] - 0.8) < 1e-6);

    // 3. Footprint ingestion uses local Ollama strict JSON schema
    const state = createSeedState();
    const company = state.companies[0];
    const ing = await ingestRawFootprintAsync(
      company,
      { sourceType: 'owner_note', rawText: 'We zoeken een ISO-27001 SOC partner week 12-16, geen WordPress.' },
      { url, chatModel: 'qwen3.5:9b' }
    );
    assert.equal(ing.extractor, 'ollama:qwen3.5:9b');
    assert.deepEqual(ing.exclusions, ['WordPress']);
    assert.deepEqual(ing.detectedWindow, [12, 16]);

    // 4. Layer 3 match evaluation via local Ollama
    const ev = await evaluateMatchWithOllama(
      { demand: { title: 'SOC' }, supply: { title: '24/7 SOC' }, supplierName: 'IJssel Cyber' },
      { url, chatModel: 'qwen3.5:9b' }
    );
    assert.equal(ev.fit, true);
    assert.equal(ev.model, 'qwen3.5:9b');
  } finally {
    await new Promise((resolve) => mockOllama.close(resolve));
  }

  // 5. Once Ollama is offline, ingestion falls back cleanly to local_deterministic
  const state2 = createSeedState();
  const fallback = await ingestRawFootprintAsync(
    state2.companies[0],
    { sourceType: 'owner_note', rawText: 'Need Kubernetes help in week 14, no WordPress.' },
    { url: 'http://127.0.0.1:1', chatModel: 'qwen3.5:9b' }
  );
  assert.equal(fallback.extractor, 'local_deterministic');
  assert.ok(fallback.exclusions.includes('WordPress'));
});
