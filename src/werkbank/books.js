// Substrate Sport 1: De Drie Onverwoestbare Boeken op Eigen Schijf
// Stukken/ (origineel + SHA-256), Bron/, Mandaat/, Gevolg/, Werkblad.txt, Lees mij.txt, manifest.sha256
// De zachte laag (LLM + vectoren) leeft strikt gescheiden in .substrate-cache/ en mag altijd worden gewist.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

export function shortHash(content) {
  return sha256(content).slice(0, 12);
}

// ============================================================================
// 1. TRALIE-INTERVALLEN (Opus R3: verfijning vs. onenigheid als lege doorsnede)
// ============================================================================

const LENGTH_TO_MM = {
  mm: 1,
  cm: 10,
  dm: 100,
  m: 1000,
};

export function normalizeMeasurement(value, unit) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const u = String(unit || '').trim().toLowerCase();
  if (LENGTH_TO_MM[u]) {
    return { dimension: 'length', unit: 'mm', min: num * LENGTH_TO_MM[u], max: num * LENGTH_TO_MM[u] };
  }
  if (u === 'eur' || u === '€' || u === 'euro') {
    return { dimension: 'currency', unit: 'EUR', min: Math.round(num * 100) / 100, max: Math.round(num * 100) / 100 };
  }
  if (u === 'stuks' || u === 'ritten' || u === 'rit' || u === 'dozen' || u === 'm2' || u === 'm3' || u === 'uur') {
    const canon = u === 'rit' ? 'ritten' : u;
    return { dimension: 'count', unit: canon, min: num, max: num };
  }
  return { dimension: 'raw', unit: u || 'unit', min: num, max: num };
}

export function makeInterval(min, max, dimension = 'raw', unit = 'unit') {
  const lo = Math.min(Number(min), Number(max));
  const hi = Math.max(Number(min), Number(max));
  return { dimension, unit, min: lo, max: hi };
}

// Lattice meet (intersection): non-empty = refinement/agreement, empty = exact disagreement
export function meetIntervals(a, b) {
  if (!a || !b) return { compatible: true, kind: 'open', interval: a || b || null };
  if (a.dimension !== b.dimension || a.unit !== b.unit) {
    return { compatible: false, kind: 'incompatible_unit', interval: null };
  }
  const lo = Math.max(a.min, b.min);
  const hi = Math.min(a.max, b.max);
  // Allow tiny floating point tolerance (1e-6)
  if (lo <= hi + 1e-6) {
    const exactSame = Math.abs(a.min - b.min) < 1e-6 && Math.abs(a.max - b.max) < 1e-6;
    return {
      compatible: true,
      kind: exactSame ? 'exact_match' : 'refinement',
      interval: { dimension: a.dimension, unit: a.unit, min: Math.min(lo, hi), max: Math.max(lo, hi) },
    };
  }
  return { compatible: false, kind: 'disagreement', interval: null };
}

// ============================================================================
// 2. MECHANISCHE BRONSPANNE-CONTROLE (hallucineren structureel onmogelijk)
// ============================================================================

export function verifySourceSpan(sourceText, spanStart, spanEnd, expectedQuote = null) {
  const text = String(sourceText || '');
  const start = Number(spanStart);
  const end = Number(spanEnd);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > text.length) {
    return { valid: false, reason: 'Ongeldige bronspanne buiten tekstbereik.' };
  }
  const literal = text.slice(start, end);
  if (!literal.trim()) {
    return { valid: false, reason: 'Bronspanne wijst naar lege tekst.' };
  }
  if (expectedQuote !== null && expectedQuote !== undefined && literal !== String(expectedQuote)) {
    return {
      valid: false,
      reason: 'Opgegeven citaat komt niet letterlijk overeen met de bronspanne.',
      literal,
    };
  }
  // Compute 1-based line number for human readability
  const line = text.slice(0, start).split('\n').length;
  return { valid: true, literal, start, end, line };
}

// ============================================================================
// 3. OPEN DOSSIERMAP OP SCHIJF (Stukken / Bron / Mandaat / Gevolg)
// ============================================================================

const BOOK_DIRS = ['Stukken', 'Bron', 'Mandaat', 'Gevolg'];
const CACHE_DIR = '.substrate-cache';

function safeSlug(str) {
  return String(str || 'stuk')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'stuk';
}

function serializeRecord(record) {
  // Human-readable plain UTF-8 text format with embedded canonical JSON block
  // Readable in any text editor without Substrate, AND 100% deterministic to parse back.
  const lines = [
    `SUBSTRATE-KORREL v1`,
    `ID: ${record.id}`,
    `BOEK: ${record.book}`,
    `DOSSIER: ${record.dossierId}`,
    `TIJD: ${record.recordedAt}`,
    `VASTLEGGER: ${record.author}`,
    `MEMBRAAN: ${record.membrane || 'intern'}`,
  ];
  if (record.title) lines.push(`ONDERWERP: ${record.title}`);
  if (record.sourceFile) lines.push(`BRONBESTAND: ${record.sourceFile} (sha256:${record.sourceSha256 || 'nvt'})`);
  if (Number.isInteger(record.spanStart) && Number.isInteger(record.spanEnd)) {
    lines.push(`BEWIJSPLAATS: regel ${record.line || 1}, tekens ${record.spanStart}..${record.spanEnd}`);
  }
  if (record.literalQuote) {
    lines.push(`CITAAT: "${record.literalQuote.replace(/\r?\n/g, ' ')}"`);
  }
  if (record.summary) lines.push(`TOELICHTING: ${record.summary}`);
  lines.push('');
  lines.push('--- DATA (JSON) ---');
  lines.push(JSON.stringify(record, null, 2));
  lines.push('');
  return lines.join('\n');
}

function parseRecord(rawText) {
  const marker = '--- DATA (JSON) ---';
  const idx = rawText.indexOf(marker);
  if (idx === -1) throw new Error('Ongeldig Substrate-korrelbestand: JSON-blok ontbreekt');
  const jsonStr = rawText.slice(idx + marker.length).trim();
  return JSON.parse(jsonStr);
}

const LEES_MIJ_CONTENT = `SUBSTRATE DOSSIERMAP (SPORT 1: DE DRIE BOEKEN)
=============================================

Deze map is volledig zelfstandig en werkt zonder Substrate, zonder internet en zonder AI-model.
Je kunt deze hele map gewoon kopieren, archiveren of meenemen.

Structuur:
- Stukken/          Originele, ongewijzigde bestanden (mails, PDF-tekst, tekeningen, bonnen).
- Bron/             Waarnemingen en citaten met exacte bronspanne (regel en tekenbereik).
- Mandaat/          Bekrachtigde afspraken, voorwaarden, uitzonderingen en aannames.
- Gevolg/           Aantoonbare uitvoering, metingen, betalingen, correcties en heropeningen.
- Werkblad.txt      Actuele leesbare stand, open vragen en overdrachtsblad.
- manifest.sha256   Controlesommen voor integriteit van alle gepubliceerde bestanden.

De map .substrate-cache/ (indien aanwezig) bevat alleen wegwerpbare hulplagen
(zoals zoekindex en vectoren). Als je .substrate-cache/ volledig verwijdert,
blijft alles in Bron/, Mandaat/ en Gevolg/ onveranderd en volledig reconstrueerbaar.
`;

export class DossierRoot {
  constructor(rootDir, dossierId = null) {
    this.rootDir = path.resolve(rootDir);
    this.dossierId = dossierId || safeSlug(path.basename(this.rootDir));
  }

  init() {
    fs.mkdirSync(this.rootDir, { recursive: true });
    for (const dir of BOOK_DIRS) {
      fs.mkdirSync(path.join(this.rootDir, dir), { recursive: true });
    }
    const readmePath = path.join(this.rootDir, 'Lees mij.txt');
    if (!fs.existsSync(readmePath)) {
      fs.writeFileSync(readmePath, LEES_MIJ_CONTENT, 'utf8');
    }
    return this;
  }

  cacheDir() {
    const dir = path.join(this.rootDir, CACHE_DIR);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  clearCache() {
    const dir = path.join(this.rootDir, CACHE_DIR);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // Add an immutable source document to Stukken/
  addStuk(filename, content, metadata = {}) {
    this.init();
    const text = typeof content === 'string' ? content : Buffer.from(content).toString('utf8');
    const hash = sha256(text);
    const cleanName = path.basename(filename);
    const targetPath = path.join(this.rootDir, 'Stukken', cleanName);
    fs.writeFileSync(targetPath, text, 'utf8');

    // Also record an immutable metadata sidecar in Stukken only if needed? Keep Stukken clean:
    // Record existence in Bron as a source registration korrel if metadata says so, or return descriptor.
    return {
      filename: cleanName,
      relPath: path.join('Stukken', cleanName),
      sha256: hash,
      bytes: Buffer.byteLength(text, 'utf8'),
      text,
      ...metadata,
    };
  }

  readStuk(filename) {
    const cleanName = path.basename(filename);
    const targetPath = path.join(this.rootDir, 'Stukken', cleanName);
    if (!fs.existsSync(targetPath)) return null;
    const text = fs.readFileSync(targetPath, 'utf8');
    return {
      filename: cleanName,
      relPath: path.join('Stukken', cleanName),
      sha256: sha256(text),
      text,
    };
  }

  listStukken() {
    const dir = path.join(this.rootDir, 'Stukken');
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => !f.startsWith('.'))
      .sort()
      .map((f) => this.readStuk(f))
      .filter(Boolean);
  }

  // Append-only Bron record with mandatory mechanical span verification when referencing a Stuk
  appendBron({
    title,
    sourceFile = null,
    spanStart = null,
    spanEnd = null,
    literalQuote = null,
    author = 'werkbank',
    membrane = 'intern',
    claimType = 'waarneming',
    subject = null,
    interval = null,
    condition = null,
    revision = null,
    summary = '',
    supersedes = null,
    recordedAt = new Date().toISOString(),
  }) {
    this.init();
    let verifiedQuote = literalQuote;
    let sourceSha256 = null;
    let line = 1;

    if (sourceFile) {
      const stuk = this.readStuk(sourceFile);
      if (!stuk) {
        throw new Error(`Bronbestand ontbreekt in Stukken/: ${sourceFile}`);
      }
      sourceSha256 = stuk.sha256;
      const check = verifySourceSpan(stuk.text, spanStart, spanEnd, literalQuote);
      if (!check.valid) {
        throw new Error(`Bronspanne geweigerd (${sourceFile}): ${check.reason}`);
      }
      verifiedQuote = check.literal;
      line = check.line;
    } else if (!verifiedQuote || !String(verifiedQuote).trim()) {
      throw new Error('Een mondelinge of eigen waarneming moet een letterlijke tekst bevatten.');
    }

    const core = {
      book: 'Bron',
      dossierId: this.dossierId,
      title: String(title || subject || 'Waarneming'),
      claimType,
      subject: subject || title || 'algemeen',
      sourceFile: sourceFile ? path.basename(sourceFile) : null,
      sourceSha256,
      spanStart: sourceFile ? Number(spanStart) : null,
      spanEnd: sourceFile ? Number(spanEnd) : null,
      line,
      literalQuote: verifiedQuote,
      interval: interval || null,
      condition: condition || null,
      revision: revision || null,
      author,
      membrane,
      summary,
      supersedes,
      recordedAt,
    };

    const id = `bron-${shortHash(JSON.stringify({ ...core, recordedAt: undefined }))}`;
    const record = { id, ...core };
    const filename = `${id}-${safeSlug(core.title)}.txt`;
    fs.writeFileSync(path.join(this.rootDir, 'Bron', filename), serializeRecord(record), 'utf8');
    this.writeManifest();
    return record;
  }

  // Append-only Mandaat record (commitment / approval / condition / assumption)
  appendMandaat({
    title,
    workPart = 'algemeen',
    revision = 1,
    parties = [],
    scope = '',
    fieldIntervals = {},
    conditions = [],
    exceptions = [],
    assumptions = [],
    supportingBronIds = [],
    author = 'eigenaar',
    membrane = 'gedeeld',
    summary = '',
    supersedes = null,
    recordedAt = new Date().toISOString(),
  }) {
    this.init();
    const core = {
      book: 'Mandaat',
      dossierId: this.dossierId,
      title: String(title || workPart),
      workPart,
      revision: Number(revision) || 1,
      parties,
      scope,
      fieldIntervals,
      conditions,
      exceptions,
      assumptions,
      supportingBronIds,
      author,
      membrane,
      summary,
      supersedes,
      recordedAt,
    };
    const id = `mandaat-${shortHash(JSON.stringify({ ...core, recordedAt: undefined }))}`;
    const record = { id, ...core };
    const filename = `${id}-${safeSlug(core.workPart)}-v${core.revision}.txt`;
    fs.writeFileSync(path.join(this.rootDir, 'Mandaat', filename), serializeRecord(record), 'utf8');
    this.writeManifest();
    return record;
  }

  // Append-only Gevolg record (execution, measurement, payment, reopening, repair)
  appendGevolg({
    title,
    action = 'uitgevoerd',
    workPart = 'algemeen',
    mandaatId = null,
    affectsAssumption = null,
    assumptionVerdict = null, // 'gedragen' | 'weerlegd' | 'open'
    supportingBronIds = [],
    author = 'uitvoerder',
    membrane = 'gedeeld',
    summary = '',
    recordedAt = new Date().toISOString(),
  }) {
    this.init();
    const core = {
      book: 'Gevolg',
      dossierId: this.dossierId,
      title: String(title || action),
      action,
      workPart,
      mandaatId,
      affectsAssumption,
      assumptionVerdict,
      supportingBronIds,
      author,
      membrane,
      summary,
      recordedAt,
    };
    const id = `gevolg-${shortHash(JSON.stringify({ ...core, recordedAt: undefined }))}`;
    const record = { id, ...core };
    const filename = `${id}-${safeSlug(core.workPart)}-${safeSlug(action)}.txt`;
    fs.writeFileSync(path.join(this.rootDir, 'Gevolg', filename), serializeRecord(record), 'utf8');
    this.writeManifest();
    return record;
  }

  readBook(bookName) {
    const dir = path.join(this.rootDir, bookName);
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.txt'))
      .sort()
      .map((f) => parseRecord(fs.readFileSync(path.join(dir, f), 'utf8')));
  }

  // Pure deterministic reconstruction from disk (works even after deleting .substrate-cache/)
  reconstruct() {
    const stukken = this.listStukken();
    const bronnen = this.readBook('Bron');
    const mandaten = this.readBook('Mandaat');
    const gevolgen = this.readBook('Gevolg');

    // Track superseded records
    const superseded = new Set();
    for (const r of [...bronnen, ...mandaten]) {
      if (r.supersedes) superseded.add(r.supersedes);
    }

    // Track assumption verdicts from Gevolg (latest verdict per assumption key)
    const assumptionStates = new Map();
    for (const g of gevolgen) {
      if (g.affectsAssumption && g.assumptionVerdict) {
        assumptionStates.set(g.affectsAssumption.toLowerCase(), {
          assumption: g.affectsAssumption,
          verdict: g.assumptionVerdict,
          byGevolgId: g.id,
          author: g.author,
          summary: g.summary,
          recordedAt: g.recordedAt,
        });
      }
    }

    // Derive status for every active mandate: ONLY mandates relying on a reopened/refuted assumption reopen!
    const mandateStates = mandaten.map((m) => {
      const isSuperseded = superseded.has(m.id);
      const linkedGevolgen = gevolgen.filter((g) => g.mandaatId === m.id);
      const brokenAssumptions = [];

      for (const a of m.assumptions || []) {
        const st = assumptionStates.get(String(a).toLowerCase());
        if (st && (st.verdict === 'weerlegd' || st.verdict === 'open')) {
          brokenAssumptions.push(st);
        }
      }

      let status = 'geldig';
      if (isSuperseded) {
        status = 'vervangen';
      } else if (brokenAssumptions.length > 0) {
        status = 'heropend';
      } else if (linkedGevolgen.some((g) => g.action === 'uitgevoerd' || g.action === 'betaald')) {
        status = 'afgerond';
      }

      return {
        ...m,
        status,
        brokenAssumptions,
        linkedGevolgen,
      };
    });

    return {
      dossierId: this.dossierId,
      rootDir: this.rootDir,
      stukken: stukken.map(({ text, ...meta }) => meta),
      bronnen,
      mandaten: mandateStates,
      gevolgen,
      openMandaten: mandateStates.filter((m) => m.status === 'heropend'),
      activeMandaten: mandateStates.filter((m) => m.status === 'geldig'),
      completedMandaten: mandateStates.filter((m) => m.status === 'afgerond'),
      hasCache: fs.existsSync(path.join(this.rootDir, CACHE_DIR)),
    };
  }

  writeWerkblad(content) {
    this.init();
    fs.writeFileSync(path.join(this.rootDir, 'Werkblad.txt'), content, 'utf8');
    this.writeManifest();
  }

  writeManifest() {
    this.init();
    const entries = [];
    const walk = (rel) => {
      const full = path.join(this.rootDir, rel);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        for (const name of fs.readdirSync(full).sort()) {
          if (name === CACHE_DIR || name === 'manifest.sha256') continue;
          walk(rel ? path.join(rel, name) : name);
        }
      } else {
        const hash = sha256(fs.readFileSync(full));
        entries.push(`${hash}  ${rel.replace(/\\/g, '/')}`);
      }
    };
    walk('');
    fs.writeFileSync(path.join(this.rootDir, 'manifest.sha256'), entries.join('\n') + '\n', 'utf8');
    return entries;
  }

  verifyManifest() {
    const manifestPath = path.join(this.rootDir, 'manifest.sha256');
    if (!fs.existsSync(manifestPath)) {
      return { valid: false, reason: 'manifest.sha256 ontbreekt', mismatches: [] };
    }
    const lines = fs
      .readFileSync(manifestPath, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const mismatches = [];
    for (const line of lines) {
      const [expectedHash, relPath] = line.split(/\s{2,}/);
      const full = path.join(this.rootDir, relPath);
      if (!fs.existsSync(full)) {
        mismatches.push({ relPath, reason: 'bestand ontbreekt' });
        continue;
      }
      const actualHash = sha256(fs.readFileSync(full));
      if (actualHash !== expectedHash) {
        mismatches.push({ relPath, reason: 'controlesom wijkt af', expectedHash, actualHash });
      }
    }
    return { valid: mismatches.length === 0, checked: lines.length, mismatches };
  }
}
