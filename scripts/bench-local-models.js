// Substrate Local Model Meetbank (npm run bench:llm)
// Benchmarks installed local Ollama models (e.g. qwen3.5:9b, gemma4:12b, arete)
// on the exact same Dutch & English extraction tasks: JSON validity, negation accuracy,
// week-window extraction, certification detection, and p50/p95 latency. Zero bytes leave localhost.

import { performance } from 'node:perf_hooks';
import { extractFootprintWithOllama, probeLocalOllama } from '../src/kernel/local-llm.js';

const CASES = [
  {
    name: 'NL demand + negation + window + cert',
    text: 'We zoeken een ISO-27001 SOC partner voor week 12 tot week 16 in de zorg. Geen WordPress bureaus.',
    expectKind: 'demand',
    expectExclude: 'wordpress',
    expectCert: 'iso-27001',
    expectWeekStart: 12,
  },
  {
    name: 'EN idle supply + window',
    text: 'We have 2 senior Azure and Intune engineers sitting idle in week 11 to week 14, remote OK across NL.',
    expectKind: 'supply',
    expectWeekStart: 11,
  },
  {
    name: 'NL industrial stainless + exclusion',
    text: 'Tekort aan hygienisch RVS laswerk voor zuivelmachines in week 13 tot 15, geen plastic bewerkers.',
    expectKind: 'demand',
    expectExclude: 'plastic',
    expectWeekStart: 13,
  },
  {
    name: 'NL private M&A / succession truth',
    text: 'Ik ben 63 en wil mijn metaalbedrijf over twee jaar rustig overdragen aan een goede opvolger, nog niets publiek maken.',
    expectKind: 'private_truth',
  },
  {
    name: 'EN freight capacity surplus',
    text: 'Empty refrigerated truck return capacity from Arnhem to Hamburg available weeks 10 to 18 (18 pallets/week).',
    expectKind: 'supply',
    expectWeekStart: 10,
  },
];

function scoreCase(tc, parsed) {
  let hits = 0;
  let total = 1;
  if (parsed.kind === tc.expectKind || (tc.expectKind !== 'private_truth' && parsed.kind === 'both')) hits += 1;

  if (tc.expectExclude) {
    total += 1;
    const ex = (parsed.exclude || []).map((x) => String(x).toLowerCase()).join(' ');
    if (ex.includes(tc.expectExclude)) hits += 1;
  }
  if (tc.expectCert) {
    total += 1;
    const certs = (parsed.requiredCerts || []).map((x) => String(x).toLowerCase()).join(' ');
    if (certs.includes(tc.expectCert)) hits += 1;
  }
  if (tc.expectWeekStart) {
    total += 1;
    if (parsed.weekStart === tc.expectWeekStart) hits += 1;
  }
  return { hits, total };
}

async function main() {
  const probe = await probeLocalOllama();
  if (!probe.ollamaReachable) {
    console.log('\nOllama is not running on 127.0.0.1:11434.');
    console.log('On your 16 GB VRAM laptop, run:');
    console.log('  ollama pull qwen3.5:9b');
    console.log('  ollama pull gemma4:12b');
    console.log('  ollama pull bge-m3');
    console.log('  npm run bench:llm\n');
    return;
  }

  const cliModels = process.argv.slice(2);
  const candidates = cliModels.length > 0
    ? cliModels
    : probe.installedModels.filter((m) => !/embed|bge|nomic/i.test(m));

  if (candidates.length === 0) {
    console.log('No local chat models installed in Ollama yet. Pull one (e.g. ollama pull qwen3.5:9b) and retry.');
    return;
  }

  console.log(`\n=== SUBSTRATE LOCAL LLM MEETBANK (100% LOCALHOST: ${probe.url}) ===\n`);

  for (const model of candidates) {
    const latencies = [];
    let validJson = 0;
    let scoreHits = 0;
    let scoreTotal = 0;

    for (const tc of CASES) {
      const t0 = performance.now();
      const res = await extractFootprintWithOllama(tc.text, { chatModel: model });
      const dt = performance.now() - t0;
      latencies.push(dt);
      if (res?.parsed) {
        validJson += 1;
        const sc = scoreCase(tc, res.parsed);
        scoreHits += sc.hits;
        scoreTotal += sc.total;
      } else {
        scoreTotal += 1;
      }
    }

    const sorted = [...latencies].sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.5)].toFixed(0);
    const p95 = sorted[sorted.length - 1].toFixed(0);
    const acc = Math.round((scoreHits / Math.max(1, scoreTotal)) * 100);
    console.log(
      `  ${model.padEnd(24)} | JSON: ${validJson}/${CASES.length} | Accuracy: ${String(acc).padStart(3)}% (${scoreHits}/${scoreTotal}) | p50=${p50}ms | p95=${p95}ms`
    );
  }
  console.log('');
}

main().catch((err) => {
  console.error('Local LLM benchmark failed:', err);
  process.exit(1);
});
