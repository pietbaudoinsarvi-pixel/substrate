// Substrate Sport 1: De Stille Werkbank Engine
// Tweesporig zoeken (vectoren + exacte verwijzingen), 5 universele werkbank-vondsten,
// tralie-vergelijking (40 mm vs 42 mm, 4 cm === 40 mm), Membraan-overdrachtsblad,
// Tweede-Keer-Strook en volledig wegwerpbare .substrate-cache/.

import fs from 'node:fs';
import path from 'node:path';
import { embedText, cosineSimilarity } from '../vector.js';
import { getLocalLlmConfig, probeLocalOllama, assertLocalOnlyUrl } from '../kernel/local-llm.js';
import {
  DossierRoot,
  meetIntervals,
  normalizeMeasurement,
  shortHash,
  verifySourceSpan,
} from './books.js';
import { matchStartHumus } from './start-humus.js';
import { evaluateLocalRosettaCalibration, rosettaCoordinates } from './rosetta.js';

const WORD_TO_NUM = {
  een: 1,
  'één': 1,
  twee: 2,
  drie: 3,
  vier: 4,
  vijf: 5,
  zes: 6,
  zeven: 7,
  acht: 8,
  negen: 9,
  tien: 10,
};

// ============================================================================
// 1. EXACT SPAN SPLITTING & QUOTED-REPLY DETECTION
// ============================================================================

export function extractUnitsWithSpans(text) {
  const raw = String(text || '');
  const units = [];
  let inQuotedBlock = false;
  let offset = 0;
  const lines = raw.split('\n');

  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i];
    const lineStart = offset;
    const lineEnd = offset + lineText.length;
    offset = lineEnd + 1; // +1 for \n

    const trimmed = lineText.trim();
    if (!trimmed) continue;

    if (
      /^-----+\s*(original message|oorspronkelijk bericht)/i.test(trimmed) ||
      /^op\s+.+\s+schreef\s+.+:/i.test(trimmed) ||
      /^on\s+.+\s+wrote:/i.test(trimmed)
    ) {
      inQuotedBlock = true;
      continue;
    }

    const isQuoted = inQuotedBlock || /^\s*>/.test(lineText);
    const leadingWs = lineText.length - lineText.trimStart().length;
    const start = lineStart + leadingWs;
    const end = start + trimmed.length;

    units.push({
      line: i + 1,
      spanStart: start,
      spanEnd: end,
      text: trimmed,
      isQuoted,
    });
  }
  return units;
}

function classifyDocumentRole(filename, text) {
  const lower = `${filename} ${text.slice(0, 300)}`.toLowerCase();
  if (/factuur|invoice|rekening/.test(lower)) return 'factuur';
  if (/pakbon|werkbon|leverbon|ontvangst/.test(lower)) return 'werkbon';
  if (/offerte|prijsopgave/.test(lower)) return 'offerte';
  if (/tekening|zaagstaat|inmeetblad|specificatie|schema/.test(lower)) return 'tekening';
  if (/akkoord|bevestig|vrijgave|mail|bericht|re:/.test(lower)) return 'mail';
  return 'stuk';
}

function detectVariantTag(text) {
  const lower = text.toLowerCase();
  if (/oude\s+as|oude\s+uitvoering|bestaande\s+as/.test(lower)) return 'oude_as';
  if (/nieuwe\s+as|nieuwe\s+uitvoering|vervangen\s+as/.test(lower)) return 'nieuwe_as';
  return null;
}

function detectSubjectKey(text) {
  const lower = text.toLowerCase();
  if (/\b(afdichting|keerring|o-ring|ring|asring|binnendiameter|pomp|p17)\b/.test(lower)) return 'afdichting';
  if (/\b(nis|kast|zaagstaat|inmeetblad|breedte)\b/.test(lower)) return 'nis_maat';
  if (/\b(achtervak|appelboom|grond|afvoer|tuin|waterberging|wadi|beukenhaag)\b/.test(lower)) return 'grondwerk';
  if (/\b(rit|ritten|transport|bezorging)\b/.test(lower)) return 'ritten';
  if (/\b(foto|campagne|website|licentie|gebruiksrecht)\b/.test(lower)) return 'gebruiksrecht';
  return 'algemeen';
}

// ============================================================================
// 2. DETERMINISTIC EXTRACTION PASS (SECONDS, ZERO HALLUCINATION)
// ============================================================================

function findReferencedDocs(text) {
  const refs = [];
  const regex = /\b(?:volgens|zie|conform|op|in|naar)?\s*(tekening|bijlage|revisie|zaagstaat)\s+([A-Z0-9][A-Z0-9._-]{0,10})\b/gi;
  let m;
  while ((m = regex.exec(text)) !== null) {
    const prefix = m[0].toLowerCase();
    const kind = m[1].toLowerCase();
    const code = m[2].replace(/[.,;:!?]+$/, '');
    const isDecisiveRef = /volgens|zie|conform|vrijgave|geeft\s+.+\s+vrij/.test(text.toLowerCase());
    refs.push({ kind, code, label: `${kind} ${code}`, isDecisiveRef, prefix });
  }
  return refs;
}

function stukMatchesRef(stuk, ref) {
  const fname = stuk.filename.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const header = stuk.text.slice(0, 260).toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const code = ref.code.toLowerCase();
  const kind = ref.kind.toLowerCase();
  const pattern = new RegExp(`\\b${kind}\\s+${code}\\b`, 'i');
  if (pattern.test(fname)) return true;
  // Match explicit document title line at start of file
  const firstLines = stuk.text.split('\n').slice(0, 4).join(' ');
  if (new RegExp(`^.*\\b${kind}\\s+${code}\\b`, 'i').test(firstLines) && !/volgens|zie|conform|ontbreekt/i.test(firstLines)) {
    return true;
  }
  if (fname.includes(`${kind} ${code}`) || header.startsWith(`${kind} ${code}`)) return true;
  return false;
}

function extractSignalsFromStuk(stuk) {
  const role = classifyDocumentRole(stuk.filename, stuk.text);
  const units = extractUnitsWithSpans(stuk.text);
  const measurements = [];
  const counts = [];
  const conditions = [];
  const revisions = [];
  const docRefs = [];
  const approvals = [];
  const prices = [];

  for (const unit of units) {
    if (unit.isQuoted) continue; // NEVER promote quoted email history as fresh signal

    const lower = unit.text.toLowerCase();
    const subject = detectSubjectKey(unit.text);
    const variant = detectVariantTag(unit.text);

    // 1. Measurements (mm / cm / dm / m)
    const lenRegex = /\b(\d+(?:[.,]\d+)?)\s*(mm|cm|dm|m)\b/gi;
    let lm;
    while ((lm = lenRegex.exec(unit.text)) !== null) {
      const rawNum = lm[1].replace(',', '.');
      const interval = normalizeMeasurement(rawNum, lm[2]);
      if (interval) {
        measurements.push({
          sourceFile: stuk.filename,
          sourceSha256: stuk.sha256,
          role,
          subject,
          variant,
          raw: lm[0],
          interval,
          line: unit.line,
          spanStart: unit.spanStart,
          spanEnd: unit.spanEnd,
          literalQuote: unit.text,
        });
      }
    }

    // 2. Counts (ritten, stuks, dozen, panelen, uren)
    const cntRegex = /\b(\d+|een|één|twee|drie|vier|vijf|zes|zeven|acht|negen|tien)\s+(ritten|rit|stuks|dozen|panelen|uren)\b/gi;
    let cm;
    while ((cm = cntRegex.exec(unit.text)) !== null) {
      const nStr = cm[1].toLowerCase();
      const num = WORD_TO_NUM[nStr] ?? Number(nStr);
      const interval = normalizeMeasurement(num, cm[2]);
      if (interval) {
        counts.push({
          sourceFile: stuk.filename,
          sourceSha256: stuk.sha256,
          role,
          subject,
          raw: cm[0],
          interval,
          line: unit.line,
          spanStart: unit.spanStart,
          spanEnd: unit.spanEnd,
          literalQuote: unit.text,
        });
      }
    }

    // 3. Euros
    const eurRegex = /(?:€|eur)\s*(\d+(?:[.,]\d{1,2})?)/gi;
    let em;
    while ((em = eurRegex.exec(unit.text)) !== null) {
      const val = Number(em[1].replace(',', '.'));
      if (Number.isFinite(val)) {
        prices.push({
          sourceFile: stuk.filename,
          role,
          amount: val,
          raw: em[0],
          line: unit.line,
          spanStart: unit.spanStart,
          spanEnd: unit.spanEnd,
          literalQuote: unit.text,
        });
      }
    }

    // 4. Explicit conditions / exceptions / restrictions
    if (
      /\b(uitzondering|behalve|mits|tenzij|alleen voor|uitsluitend|onder voorbehoud|blijft liggen|niet afvoeren|niet gebruiken|alleen eigen)\b/i.test(
        lower
      )
    ) {
      conditions.push({
        sourceFile: stuk.filename,
        sourceSha256: stuk.sha256,
        role,
        subject,
        variant,
        line: unit.line,
        spanStart: unit.spanStart,
        spanEnd: unit.spanEnd,
        literalQuote: unit.text,
      });
    }

    // 5. Explicit revision replacements
    if (/\b(vervangt|vervalt|vrijgave|geeft\s+.+\s+vrij|nieuwe revisie|in plaats van)\b/i.test(lower)) {
      revisions.push({
        sourceFile: stuk.filename,
        sourceSha256: stuk.sha256,
        role,
        subject,
        line: unit.line,
        spanStart: unit.spanStart,
        spanEnd: unit.spanEnd,
        literalQuote: unit.text,
      });
    }

    // 6. Approvals / mandates
    if (/\b(akkoord|goedgekeurd|opdrachtbevestiging|bevestig|vrijgegeven|aanvaard)\b/i.test(lower) && role !== 'offerte') {
      approvals.push({
        sourceFile: stuk.filename,
        sourceSha256: stuk.sha256,
        role,
        subject,
        line: unit.line,
        spanStart: unit.spanStart,
        spanEnd: unit.spanEnd,
        literalQuote: unit.text,
      });
    }

    // 7. Referenced documents
    const refs = findReferencedDocs(unit.text);
    for (const ref of refs) {
      docRefs.push({
        ...ref,
        sourceFile: stuk.filename,
        sourceSha256: stuk.sha256,
        role,
        line: unit.line,
        spanStart: unit.spanStart,
        spanEnd: unit.spanEnd,
        literalQuote: unit.text,
      });
    }
  }

  return {
    filename: stuk.filename,
    role,
    measurements,
    counts,
    conditions,
    revisions,
    docRefs,
    approvals,
    prices,
  };
}

// ============================================================================
// 3. DUAL-TRACK ANALYSIS -> 5 UNIVERSAL WORKBENCH FINDINGS
// ============================================================================

export function analyzeDossier(rootDir, query = '') {
  const dossier = new DossierRoot(rootDir);
  dossier.init();
  const stukken = dossier.listStukken();
  const state = dossier.reconstruct();
  const extracted = stukken.map((s) => extractSignalsFromStuk(s));

  const allMeasurements = extracted.flatMap((e) => e.measurements);
  const allCounts = extracted.flatMap((e) => e.counts);
  const allConditions = extracted.flatMap((e) => e.conditions);
  const allRevisions = extracted.flatMap((e) => e.revisions);
  const allDocRefs = extracted.flatMap((e) => e.docRefs);

  const findings = [];
  const seenKeys = new Set();

  function pushFinding(finding) {
    if (seenKeys.has(finding.key)) return;
    seenKeys.add(finding.key);
    findings.push(finding);
  }

  // --- VONDST 1: Tegenstrijdige aanwijzingen (40 mm vs 42 mm; 4 cm === 40 mm is GEEN conflict!) ---
  const bySubject = new Map();
  for (const m of allMeasurements) {
    const list = bySubject.get(m.subject) || [];
    list.push(m);
    bySubject.set(m.subject, list);
  }

  for (const [subject, items] of bySubject.entries()) {
    // Check if there are two distinct explicit physical variants (e.g. oude as vs nieuwe as)
    const variants = new Set(items.map((x) => x.variant).filter(Boolean));
    if (variants.size >= 2) {
      const first = items.find((x) => x.variant === 'oude_as');
      const second = items.find((x) => x.variant === 'nieuwe_as');
      if (first && second) {
        pushFinding({
          key: `variant-${subject}`,
          kind: 'open_voorwaarde',
          severity: 'beslissing',
          title: `Twee uitvoeringen voor ${subject}: welke zit er fysiek in?`,
          explanation: `Er bestaan twee geldige maten voor verschillende uitvoeringen (${first.raw} voor oude as tegenover ${second.raw} voor nieuwe as). Controleer op locatie welke uitvoering aanwezig is.`,
          status: 'open',
          evidence: [first, second],
        });
      }
      continue;
    }

    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        if (a.sourceFile === b.sourceFile && a.line === b.line) continue;
        const meet = meetIntervals(a.interval, b.interval);
        if (!meet.compatible && meet.kind === 'disagreement') {
          pushFinding({
            key: `conflict-${subject}-${Math.min(a.interval.min, b.interval.min)}-${Math.max(a.interval.max, b.interval.max)}`,
            kind: 'conflict_aanwijzing',
            severity: 'hoog',
            title: `Tegenstrijdige maat voor ${subject}: ${a.raw} tegenover ${b.raw}`,
            explanation: `Twee bronnen geven een verschillende maat (${a.interval.min} ${a.interval.unit} in ${a.sourceFile} tegenover ${b.interval.min} ${b.interval.unit} in ${b.sourceFile}). Controleer welke maat geldt voordat je bestelt of zaagt.`,
            status: 'onenig',
            evidence: [a, b],
          });
        }
      }
    }
  }

  // --- VONDST 2: Open voorwaarde of uitzondering ---
  for (const cond of allConditions) {
    // Skip if already resolved by a completed Gevolg referencing the same subject
    const alreadyDone = state.gevolgen.some(
      (g) => g.action === 'uitgevoerd' && g.workPart.toLowerCase().includes(cond.subject)
    );
    if (alreadyDone) continue;

    pushFinding({
      key: `voorwaarde-${cond.sourceFile}-${cond.line}`,
      kind: 'open_voorwaarde',
      severity: 'beslissing',
      title: `Open voorwaarde of uitzondering (${cond.subject})`,
      explanation: `In ${cond.sourceFile} (regel ${cond.line}) staat een expliciete voorwaarde of beperking die meegenomen moet worden bij uitvoering of overdracht.`,
      status: 'open',
      evidence: [cond],
    });
  }

  // --- VONDST 3: Ontbrekend beslissend stuk (eerlijk 'onbekend') ---
  for (const ref of allDocRefs) {
    if (!ref.isDecisiveRef) continue;
    const present = stukken.some((s) => stukMatchesRef(s, ref));
    if (!present) {
      pushFinding({
        key: `ontbrekend-${ref.kind}-${ref.code.toLowerCase()}`,
        kind: 'ontbrekend_stuk',
        severity: 'hoog',
        title: `Beslissend stuk ontbreekt: ${ref.label} (status: onbekend)`,
        explanation: `${ref.sourceFile} (regel ${ref.line}) verwijst beslissend naar ${ref.label}, maar dat bestand zit niet in Stukken/. De waarde uit ${ref.label} blijft eerlijk onbekend; oudere stukken vullen dit gat niet stilzwijgend op.`,
        status: 'onbekend',
        missingDocument: ref.label,
        evidence: [ref],
      });
    }
  }

  // --- VONDST 4: Afwijking tussen afspraak/akkoord en factuur/uitvoering ---
  const invoiceCounts = allCounts.filter((c) => c.role === 'factuur');
  const agreedCounts = allCounts.filter((c) => c.role === 'mail' || c.role === 'offerte' || c.role === 'werkbon');
  for (const inv of invoiceCounts) {
    for (const agr of agreedCounts) {
      if (inv.interval.unit !== agr.interval.unit) continue;
      const meet = meetIntervals(inv.interval, agr.interval);
      if (!meet.compatible && meet.kind === 'disagreement') {
        pushFinding({
          key: `afwijking-${inv.interval.unit}-${agr.interval.min}-${inv.interval.min}`,
          kind: 'afwijking_uitvoering',
          severity: 'hoog',
          title: `Afwijking tussen afspraak en factuur: ${agr.raw} afgesproken tegenover ${inv.raw} gefactureerd`,
          explanation: `${inv.sourceFile} (regel ${inv.line}) rekent ${inv.raw}, terwijl ${agr.sourceFile} (regel ${agr.line}) ${agr.raw} dekt. Er is nog geen onafhankelijk akkoord of getekende bon voor het verschil.`,
          status: 'onenig',
          evidence: [agr, inv],
        });
      }
    }
  }

  // --- VONDST 5: Aantoonbare revisievervanging ---
  for (const rev of allRevisions) {
    pushFinding({
      key: `revisie-${rev.sourceFile}-${rev.line}`,
      kind: 'revisie_vervanging',
      severity: 'info',
      title: `Eerdere aanwijzing vervangen (${rev.sourceFile})`,
      explanation: `${rev.sourceFile} (regel ${rev.line}) vermeldt een nieuwe vrijgave of vervanging. Gebruik de nieuwe versie voor huidig werk; de oude blijft vindbaar voor eerder geleverd werk.`,
      status: 'vervangen',
      evidence: [rev],
    });
  }

  // --- VONDST (HEROPENING): Heropende mandaten vanuit Gevolg/ ---
  for (const m of state.openMandaten) {
    pushFinding({
      key: `heropend-${m.id}`,
      kind: 'heropend_mandaat',
      severity: 'hoog',
      title: `Heropend werkdeel: ${m.workPart} (revisie ${m.revision})`,
      explanation: `Nieuw bewijs raakt een dragende aanname (${m.brokenAssumptions.map((a) => `${a.assumption}: ${a.verdict}`).join('; ')}). Alleen dit werkdeel wacht op herbevestiging; onafhankelijk werk loopt door.`,
      status: 'heropend',
      mandaatId: m.id,
      evidence: m.brokenAssumptions,
    });
  }

  // --- DUAL-TRACK QUERY SEARCH (Vector + Exact reference matching) ---
  let queryHits = [];
  if (query && query.trim()) {
    const qText = query.trim();
    const qLower = qText.toLowerCase();
    const qTokens = qLower.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
    const qVec = embedText(qText);

    const candidates = [];
    for (const s of stukken) {
      for (const u of extractUnitsWithSpans(s.text)) {
        const uLower = u.text.toLowerCase();
        const exactHits = qTokens.filter((t) => uLower.includes(t)).length;
        const exactScore = qTokens.length ? exactHits / qTokens.length : 0;
        const vecScore = cosineSimilarity(qVec, embedText(u.text));
        const combined = exactScore * 0.65 + vecScore * 0.35;
        if (exactHits > 0 || vecScore > 0.28) {
          candidates.push({
            sourceFile: s.filename,
            line: u.line,
            spanStart: u.spanStart,
            spanEnd: u.spanEnd,
            literalQuote: u.text,
            isQuoted: u.isQuoted,
            exactScore: Number(exactScore.toFixed(3)),
            vecScore: Number(vecScore.toFixed(3)),
            score: Number(combined.toFixed(3)),
          });
        }
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    queryHits = candidates.slice(0, 6);
  }

  // --- OPEN START-HUMUS & ROSETTA COORDINATES (written ONLY to disposable .substrate-cache/) ---
  const combinedText = stukken.map((s) => s.text).join('\n');
  const startHumus = matchStartHumus(combinedText, 2);
  const rosetta = rosettaCoordinates(combinedText || dossier.dossierId);
  const rosettaCalibration = evaluateLocalRosettaCalibration();

  // Save disposable soft analysis cache strictly in .substrate-cache/
  const cacheDir = dossier.cacheDir();
  fs.writeFileSync(
    path.join(cacheDir, 'soft-index.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        disposable: true,
        rosetta,
        rosettaCalibration,
        findingsCount: findings.length,
        startHumusIds: startHumus.map((h) => h.id),
      },
      null,
      2
    ),
    'utf8'
  );

  // Calm screen check: empty findings + no open mandates = honestly calm!
  const calm = findings.length === 0;

  return {
    dossierId: dossier.dossierId,
    rootDir: dossier.rootDir,
    calm,
    calmMessage: calm
      ? 'Alles in dit dossier klopt en is gedekt. Het scherm blijft rustig leeg; je hoeft niets te doen.'
      : null,
    stukkenCount: stukken.length,
    findings,
    queryHits,
    startHumus,
    rosetta: {
      version: rosetta.version,
      cell: rosetta.cell,
      topAnchors: rosetta.topAnchors,
      calibrationPassed: rosettaCalibration.passedAll,
    },
    books: {
      bronnenCount: state.bronnen.length,
      mandatenCount: state.mandaten.length,
      gevolgenCount: state.gevolgen.length,
      openMandaten: state.openMandaten,
      activeMandaten: state.activeMandaten,
      completedMandaten: state.completedMandaten,
    },
  };
}

// ============================================================================
// 4. OPTIONAL LOCAL-ONLY OLLAMA SPAN VERIFIER (100% localhost, never fabricates)
// ============================================================================

export async function enrichWithLocalOllamaSpans(rootDir, question, overrideConfig = null) {
  const probe = await probeLocalOllama(overrideConfig);
  if (probe.mode !== 'ollama_local') {
    return { usedOllama: false, mode: probe.mode, verifiedProposals: [] };
  }

  const dossier = new DossierRoot(rootDir);
  const stukken = dossier.listStukken();
  if (stukken.length === 0) return { usedOllama: false, mode: 'empty', verifiedProposals: [] };

  const cfg = { ...getLocalLlmConfig(), ...(overrideConfig || {}) };
  const origin = assertLocalOnlyUrl(cfg.url, cfg.allowRemote);

  const numberedDocs = stukken
    .map((s) => `=== BESTAND: ${s.filename} ===\n${s.text.slice(0, 2500)}`)
    .join('\n\n');

  const schema = {
    type: 'object',
    properties: {
      proposals: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            book: { type: 'string', enum: ['Bron', 'Mandaat', 'Gevolg', 'Onbekend'] },
            sourceFile: { type: 'string' },
            exactQuote: { type: 'string' },
            summary: { type: 'string' },
          },
          required: ['book', 'sourceFile', 'exactQuote', 'summary'],
        },
      },
    },
    required: ['proposals'],
  };

  try {
    const res = await fetch(`${origin}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.chatModel,
        stream: false,
        format: schema,
        options: { temperature: 0.0 },
        messages: [
          {
            role: 'system',
            content:
              'Je bent een strikte Nederlandse werkbank-lezer. Citeer UITSLUITEND letterlijke zinnen uit de gegeven bestanden. Verzin nooit iets. Als een beslissend stuk ontbreekt, gebruik book="Onbekend".',
          },
          {
            role: 'user',
            content: `Vraag: ${question || 'Haal alle beslissende bronnen, mandaten, uitzonderingen en ontbrekende stukken op.'}\n\n${numberedDocs}`,
          },
        ],
      }),
    });
    if (!res.ok) return { usedOllama: false, mode: 'ollama_error', verifiedProposals: [] };
    const data = await res.json();
    const parsed = JSON.parse(data?.message?.content || '{"proposals":[]}');

    // Mechanically verify EVERY quote against the exact source bytes; reject anything ungrounded!
    const verifiedProposals = [];
    const rejectedCount = { count: 0 };
    for (const p of parsed.proposals || []) {
      const stuk = dossier.readStuk(p.sourceFile);
      if (!stuk) {
        rejectedCount.count += 1;
        continue;
      }
      const idx = stuk.text.indexOf(p.exactQuote);
      if (idx === -1) {
        rejectedCount.count += 1;
        continue;
      }
      const check = verifySourceSpan(stuk.text, idx, idx + p.exactQuote.length, p.exactQuote);
      if (check.valid) {
        verifiedProposals.push({
          book: p.book,
          sourceFile: stuk.filename,
          spanStart: check.start,
          spanEnd: check.end,
          line: check.line,
          literalQuote: check.literal,
          summary: p.summary,
        });
      } else {
        rejectedCount.count += 1;
      }
    }

    return {
      usedOllama: true,
      mode: 'ollama_local',
      model: cfg.chatModel,
      verifiedProposals,
      rejectedHallucinations: rejectedCount.count,
    };
  } catch {
    return { usedOllama: false, mode: 'ollama_unavailable', verifiedProposals: [] };
  }
}

// ============================================================================
// 5. MEMBRAAN-EXPORT: ZELFSTANDIG OVERDRACHTSBLAD & TWEEDE-KEER-STROOK
//    Stript altijd interne prijzen, marges en niet-vrijgegeven stukken!
// ============================================================================

function stripInternalPricing(text) {
  return String(text || '')
    .replace(/(?:€|eur)\s*\d+(?:[.,]\d{1,2})?/gi, '[prijs intern]')
    .replace(/\bmarge\s*:?\s*\d+(?:[.,]\d+)?%?/gi, '[marge intern]')
    .replace(/\binkoopprijs\s*:?\s*[^\n.;]+/gi, '[intern]');
}

export function generateOverdrachtsblad(rootDir, options = {}) {
  const dossier = new DossierRoot(rootDir);
  const state = dossier.reconstruct();
  const analysis = analyzeDossier(rootDir);

  const workPart = options.workPart || state.mandaten[0]?.workPart || dossier.dossierId;
  const revision = options.revision || state.mandaten[0]?.revision || 1;
  const contactLine = options.contact || 'Bel of mail de opdrachtgever met werkdeel en revisienummer.';
  const backupCircle = options.backupCircle || null;

  // Membrane gate: ONLY include bronnen explicitly marked 'gedeeld', and strip any stray prices/margins
  const sharedBronnen = state.bronnen.filter((b) => b.membrane === 'gedeeld');
  const sharedMandaten = state.mandaten.filter((m) => m.membrane === 'gedeeld' && m.status !== 'vervangen');

  const afspraakLines = sharedMandaten.length
    ? sharedMandaten.map(
        (m) =>
          `- ${stripInternalPricing(m.title)} (status: ${m.status}, revisie ${m.revision})` +
          (m.exceptions?.length ? ` | Uitzondering: ${m.exceptions.map(stripInternalPricing).join('; ')}` : '') +
          (m.conditions?.length ? ` | Voorwaarde: ${m.conditions.map(stripInternalPricing).join('; ')}` : '')
      )
    : ['- Geen vrijgegeven afspraak geselecteerd.'];

  const aanwijzingLines = sharedBronnen.length
    ? sharedBronnen.map(
        (b) =>
          `- "${stripInternalPricing(b.literalQuote)}" (${b.author}, ${b.sourceFile ? `${b.sourceFile} regel ${b.line}` : 'eigen aanwijzing'})`
      )
    : ['- Geen vrijgegeven bronpassage geselecteerd.'];

  const openPoints = analysis.findings
    .filter((f) => f.kind === 'open_voorwaarde' || f.kind === 'ontbrekend_stuk' || f.kind === 'heropend_mandaat')
    .map((f) => `- ${stripInternalPricing(f.title)}`);

  const code = `${dossier.dossierId.toUpperCase()}/${String(workPart).toUpperCase()}-R${revision}`;
  const sheetLines = [
    `====================================================================`,
    `ZELFSTANDIG OVERDRACHTSBLAD (MEMBRAAN: ALLEEN VRIJGEGEVEN INHOUD)`,
    `Werkdeel: ${workPart} | Revisie: ${revision} | Kenmerk: ${code}`,
    `====================================================================`,
    ``,
    `1. WAT IS AFGESPROKEN?`,
    ...afspraakLines,
    ``,
    `2. WAAR OF HOE? (VRIJGEGEVEN AANWIJZINGEN EN HERKOMST)`,
    ...aanwijzingLines,
    ``,
    `3. WAT DOE IK BIJ TWIJFEL OF AFWIJKING?`,
    `   Houd het geraakte werkdeel aan zodra iets op locatie anders blijkt.`,
    `   Onafhankelijk werk mag gewoon door. ${contactLine}`,
    `   Noem bij navraag altijd kenmerk: ${code}`,
    ...(openPoints.length ? ['', '   Aandachtspunten op dit blad:', ...openPoints.map((p) => `   ${p}`)] : []),
    ``,
    `4. WAT GEEF IK TERUG? (EN TERUGWEG VOOR DE TWEEDE KEER)`,
    `   Geef een korte zin terug (uitgevoerd of afwijking waargenomen), met naam en datum.`,
    `   Antwoorden kan per gewone mail, telefoon of geschreven op deze afdruk.`,
    `   Nieuwe foto of meting later? Meld plek, datum en ${code} via hetzelfde adres.`,
    ...(backupCircle ? [`   Tweede onafhankelijke kring bij uitblijven reactie: ${backupCircle}`] : []),
    ``,
    `--------------------------------------------------------------------`,
    `Interne offertes, prijzen, marges en overige klantbestanden bleven`,
    `binnen het membraan van de afzender. Werkt zonder account of software.`,
    `====================================================================`,
    ``,
  ];

  const text = sheetLines.join('\n');
  dossier.writeWerkblad(text);

  return {
    code,
    workPart,
    revision,
    membraneVerified: !/\bmarge\b|€\s*\d+/i.test(text),
    text,
    sharedBronCount: sharedBronnen.length,
    sharedMandaatCount: sharedMandaten.length,
  };
}

export function generateTweedeKeerStrook({
  senderName,
  iban,
  amountEur,
  reference,
  secondTimeNote,
  replyEmail,
}) {
  const token = reference || `SUB-${shortHash(`${senderName}:${iban}:${amountEur}:${Date.now()}`).toUpperCase()}`;
  const lines = [
    `--- TWEEDE-KEER-STROOK (${token}) ---`,
    `1. BETALEN: Maak EUR ${Number(amountEur || 0).toFixed(2)} over naar ${iban} o.v.v. ${token}. Uw bank toont bij betalen de naam "${senderName}". Ziet u een andere naam, betaal dan niet en bel via het bekende nummer.`,
    `2. LEZEN: Dit stuk bevat de kerngegevens in open leesbaar formaat, zodat uw boekhouder niets hoeft over te typen.`,
    `3. VRAGEN OF HEROPENEN: Antwoord naar ${replyEmail || 'het bekende adres'} met kenmerk ${token}, dan komt uw bericht of latere waarneming direct bij precies dit werkstuk uit.`,
    `4. DE TWEEDE KEER: ${secondTimeNote || 'Maten, materialen, garantie en gebruikte onderdelen zijn onder dit kenmerk vastgelegd en blijven van u voor herstel of vervolg.'}`,
    `Getekend en leesbaar in een open formaat (werkt zonder account of software).`,
  ];
  return {
    reference: token,
    text: lines.join('\n'),
  };
}
