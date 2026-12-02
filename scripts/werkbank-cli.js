#!/usr/bin/env node
// Substrate Sport 1 CLI: Wijs één rommelige klusmap aan -> Drie Boeken + 5 Werkbank-vondsten + Overdrachtsblad in seconden.
// Gebruik:
//   npm run werkbank -- /pad/naar/klusmap [--vraag "wat is de maat van P17?"] [--out /pad/naar/dossier]
//   npm run werkbank -- --demo hovenier-achtertuin

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DossierRoot } from '../src/werkbank/books.js';
import { analyzeDossier, generateOverdrachtsblad } from '../src/werkbank/analyzer.js';
import { DEMO_DOSSIERS, materializeDemoDossier } from '../src/werkbank/demos.js';

const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.csv', '.eml', '.json', '.xml', '.ubl', '.log', '.tsv']);

function parseArgs(argv) {
  const args = { input: null, out: null, query: '', demo: null, verifyDelete: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--vraag' || a === '-q') args.query = argv[++i] || '';
    else if (a === '--out' || a === '-o') args.out = argv[++i] || '';
    else if (a === '--demo') args.demo = argv[++i] || 'hovenier-achtertuin';
    else if (a === '--verwijderproef') args.verifyDelete = true;
    else if (!a.startsWith('-')) args.input = a;
  }
  return args;
}

function collectReadableFiles(inputPath) {
  const stat = fs.statSync(inputPath);
  if (stat.isFile()) return [inputPath];
  const out = [];
  for (const entry of fs.readdirSync(inputPath, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(inputPath, entry.name);
    if (entry.isFile() && TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out.sort();
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.input && !args.demo) {
    console.log('Substrate Sport 1: De Stille Werkbank');
    console.log('');
    console.log('Gebruik:');
    console.log('  npm run werkbank -- /pad/naar/klusmap [--vraag "jouw werkvraag"] [--verwijderproef]');
    console.log('  npm run werkbank -- --demo <id>');
    console.log('');
    console.log('Beschikbare proefdossiers:');
    for (const d of DEMO_DOSSIERS) {
      console.log(`  - ${d.id}: ${d.title}`);
    }
    process.exit(0);
  }

  let dossierDir;
  let analysis;

  if (args.demo) {
    const base = args.out || path.join(os.tmpdir(), 'substrate-werkbank-demos');
    const res = materializeDemoDossier(base, args.demo);
    dossierDir = res.root.rootDir;
    analysis = analyzeDossier(dossierDir, args.query);
    console.log(`Proefdossier geladen: ${res.spec.title}`);
  } else {
    const src = path.resolve(args.input);
    if (!fs.existsSync(src)) {
      console.error(`Pad niet gevonden: ${src}`);
      process.exit(1);
    }
    const files = collectReadableFiles(src);
    dossierDir = args.out ? path.resolve(args.out) : path.join(src, '.substrate-dossier');
    const root = new DossierRoot(dossierDir, path.basename(src));
    root.init();
    for (const f of files) {
      root.addStuk(path.basename(f), fs.readFileSync(f, 'utf8'));
    }
    analysis = analyzeDossier(dossierDir, args.query);
    generateOverdrachtsblad(dossierDir);
  }

  console.log(`Dossiermap: ${dossierDir}`);
  console.log(`Gelezen stukken: ${analysis.stukkenCount}`);
  console.log(`Rosetta-cel: ${analysis.rosetta.cell} (kalibratie: ${analysis.rosetta.calibrationPassed ? 'GESLAAGD' : 'LET OP'})`);
  console.log('');

  if (analysis.calm) {
    console.log(`[RUSTIG SCHERM] ${analysis.calmMessage}`);
  } else {
    console.log(`Werkbank-vondsten (${analysis.findings.length}):`);
    for (const f of analysis.findings) {
      console.log(`  - [${f.kind.toUpperCase()}] ${f.title}`);
      console.log(`    ${f.explanation}`);
      for (const ev of f.evidence || []) {
        if (ev.sourceFile && ev.literalQuote) {
          console.log(`    Bron: ${ev.sourceFile} (regel ${ev.line}, tekens ${ev.spanStart}..${ev.spanEnd}): "${ev.literalQuote}"`);
        }
      }
    }
  }

  if (analysis.queryHits.length > 0) {
    console.log('');
    console.log(`Zoekresultaten voor "${args.query}":`);
    for (const h of analysis.queryHits.slice(0, 3)) {
      console.log(`  - ${h.sourceFile}:${h.line} (${h.score}): "${h.literalQuote}"`);
    }
  }

  if (analysis.startHumus.length > 0) {
    console.log('');
    console.log('Open Start-Humus (publieke contrastkaart):');
    for (const h of analysis.startHumus) {
      console.log(`  - ${h.title} [${h.publicSource}]`);
      console.log(`    Lokale toetsvraag: ${h.localTestQuestion}`);
    }
  }

  if (args.verifyDelete) {
    const root = new DossierRoot(dossierDir);
    root.clearCache();
    const rec = root.reconstruct();
    const man = root.verifyManifest();
    console.log('');
    console.log(
      `[VERWIJDERPROEF] .substrate-cache gewist: ${!rec.hasCache} | manifest.sha256 geldig: ${man.valid} (${man.checked} bestanden)`
    );
  }
}

main();
