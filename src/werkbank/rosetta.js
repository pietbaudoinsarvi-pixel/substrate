// Substrate Sport 1/5: Lokale Rosetta-Korrels & Relatieve Representaties
// 100% openbare ankers (taal, UBL/RGS/SBI-vakankers, minimale contrastparen).
// Elke knoop ijkt lokaal tegen deze ankers en meet zijn eigen ijkkwaliteit op achtergehouden toetsankers.
// Er verlaat geen enkele byte bedrijfsdata de machine.

import { cosineSimilarity, embedText, l2Normalize } from '../vector.js';

export const ROSETTA_VERSION = 'rosetta/0.1';

export const ROSETTA_ANCHORS = [
  // Vakankers (UBL / RGS / zakelijk Nederlands & Engels)
  { id: 'r-offerte', kind: 'vak', label: 'offerte_voorstel', text: 'Vrijblijvende offerte prijsopgave voorstel geldig 30 dagen nog niet akkoord' },
  { id: 'r-mandaat', kind: 'vak', label: 'opdracht_akkoord', text: 'Opdrachtbevestiging definitief akkoord goedgekeurd vrijgegeven voor uitvoering' },
  { id: 'r-uitzondering', kind: 'vak', label: 'voorwaarde_uitzondering', text: 'Akkoord mits voorbehoud uitzondering behalve alleen voor blijft liggen niet uitvoeren' },
  { id: 'r-levering', kind: 'vak', label: 'levering_pakbon', text: 'Afgeleverd ontvangen getekende pakbon werkbon uitgevoerd gemonteerd op locatie' },
  { id: 'r-factuur', kind: 'vak', label: 'factuur_claim', text: 'Factuur te betalen bedrag btw 21 procent IBAN vervaldatum factuurnummer' },
  { id: 'r-creditnota', kind: 'vak', label: 'creditnota_correctie', text: 'Creditnota terugbetaling correctie vervalt geannuleerd foutieve factuurregel' },
  { id: 'r-btw-verlegd', kind: 'vak', label: 'btw_verlegd', text: 'BTW verlegd verleggingsregeling onderaanneming 0 procent intracommunautair' },
  { id: 'r-herinnering', kind: 'vak', label: 'herinnering_aanmaning', text: 'Betalingsherinnering openstaande post vervallen ingebrekestelling aanmaning' },
  { id: 'r-revisie', kind: 'vak', label: 'tekening_revisie', text: 'Tekening revisie maatvoering millimeter diameter tolerantie vervangt oude tekening' },
  { id: 'r-meting', kind: 'vak', label: 'meting_proef', text: 'Meetrapport proefstuk controle waarneming op locatie nagalm doorlatendheid zand klei' },
  { id: 'r-ontbrekend', kind: 'vak', label: 'ontbrekende_bijlage', text: 'Zie bijlage volgens tekening ontbreekt nog te ontvangen onbekend niet bijgevoegd' },
  { id: 'r-herstel', kind: 'vak', label: 'herstel_heropening', text: 'Heropening schade herstel garantie vervanging reparatie tweede keer onderhoud' },
];

// Achtergehouden contrastparen (toetsankers) waarmee elke knoop lokaal zijn eigen ijkkwaliteit meet
export const ROSETTA_HELD_OUT_CONTRASTS = [
  {
    id: 'c-offerte-vs-akkoord',
    text: 'Hierbij onze vrijblijvende offerte voor de tuinaanleg, laat weten of u akkoord gaat.',
    expectedAnchor: 'r-offerte',
    contrastAnchor: 'r-mandaat',
  },
  {
    id: 'c-factuur-vs-credit',
    text: 'Creditnota ter correctie van factuur 2026-014 wegens te veel berekende tweede rit.',
    expectedAnchor: 'r-creditnota',
    contrastAnchor: 'r-factuur',
  },
  {
    id: 'c-akkoord-vs-uitzondering',
    text: 'Akkoord met de uitvoering behalve het achtervak bij de appelboom, dat blijft liggen.',
    expectedAnchor: 'r-uitzondering',
    contrastAnchor: 'r-mandaat',
  },
  {
    id: 'c-levering-vs-offerte',
    text: 'Pakbon getekend voor ontvangst op locatie, alle twaalf elementen zijn gemonteerd.',
    expectedAnchor: 'r-levering',
    contrastAnchor: 'r-offerte',
  },
];

// Hybrid local lexical+semantic similarity against public Rosetta anchors
// Works deterministically with zero dependencies AND upgrades cleanly when a local Ollama embedder is passed.
function tokenizeClean(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
}

function lexicalOverlap(aText, bText) {
  const aTokens = tokenizeClean(aText);
  const bSet = new Set(tokenizeClean(bText));
  if (!aTokens.length || !bSet.size) return 0;
  let hits = 0;
  for (const t of aTokens) {
    if (bSet.has(t)) hits += 1;
    else {
      for (const b of bSet) {
        if (t.length >= 5 && b.length >= 5 && (t.startsWith(b.slice(0, 5)) || b.startsWith(t.slice(0, 5)))) {
          hits += 0.65;
          break;
        }
      }
    }
  }
  return hits / Math.sqrt(aTokens.length * bSet.size);
}

function scoreAgainstAnchor(text, textVec, anchor, anchorVec) {
  const vecSim = cosineSimilarity(textVec, anchorVec);
  const lexSim = lexicalOverlap(text, anchor.text);
  return 0.45 * vecSim + 0.55 * lexSim;
}

// Compute relative representation of any text in Rosetta anchor coordinates
export function rosettaCoordinates(text, embedFn = embedText) {
  const vec = embedFn(text);
  const coords = ROSETTA_ANCHORS.map((anchor) => {
    const aVec = embedFn(anchor.text);
    return scoreAgainstAnchor(text, vec, anchor, aVec);
  });
  const normalized = l2Normalize(coords);
  const topAnchors = ROSETTA_ANCHORS.map((a, idx) => ({
    id: a.id,
    label: a.label,
    score: Number(coords[idx].toFixed(4)),
  }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  return {
    version: ROSETTA_VERSION,
    cell: topAnchors[0]?.id || 'r-unknown',
    topAnchors,
    coordinates: normalized,
  };
}

// Local self-honesty check: how cleanly does this local embedder separate the held-out contrast pairs?
export function evaluateLocalRosettaCalibration(embedFn = embedText) {
  const anchorMap = new Map(ROSETTA_ANCHORS.map((a) => [a.id, { anchor: a, vec: embedFn(a.text) }]));
  const checks = ROSETTA_HELD_OUT_CONTRASTS.map((item) => {
    const v = embedFn(item.text);
    const exp = anchorMap.get(item.expectedAnchor);
    const con = anchorMap.get(item.contrastAnchor);
    const expectedSim = scoreAgainstAnchor(item.text, v, exp.anchor, exp.vec);
    const contrastSim = scoreAgainstAnchor(item.text, v, con.anchor, con.vec);
    const margin = Number((expectedSim - contrastSim).toFixed(4));
    return {
      id: item.id,
      expectedAnchor: item.expectedAnchor,
      contrastAnchor: item.contrastAnchor,
      expectedSim: Number(expectedSim.toFixed(4)),
      contrastSim: Number(contrastSim.toFixed(4)),
      margin,
      passed: margin > 0,
    };
  });
  return {
    version: ROSETTA_VERSION,
    anchorsCount: ROSETTA_ANCHORS.length,
    passedAll: checks.every((c) => c.passed),
    failedIds: checks.filter((c) => !c.passed).map((c) => c.id),
    checks,
  };
}
