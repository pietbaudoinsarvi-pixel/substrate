// Substrate Sport 1: Binaire Goedheidsproeven voor De Stille Werkbank & Drie Boeken
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DossierRoot, meetIntervals, normalizeMeasurement, verifySourceSpan } from '../src/werkbank/books.js';
import { analyzeDossier, generateOverdrachtsblad, generateTweedeKeerStrook } from '../src/werkbank/analyzer.js';
import { materializeDemoDossier } from '../src/werkbank/demos.js';
import { evaluateLocalRosettaCalibration, rosettaCoordinates } from '../src/werkbank/rosetta.js';
import { createSubstrateServer } from '../src/server.js';

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Tralie-intervallen: 4 cm === 40 mm is exact gelijk, 40 mm vs 42 mm is lege doorsnede', () => {
  const a = normalizeMeasurement(4, 'cm');
  const b = normalizeMeasurement(40, 'mm');
  const c = normalizeMeasurement(42, 'mm');

  const same = meetIntervals(a, b);
  assert.equal(same.compatible, true);
  assert.equal(same.kind, 'exact_match');
  assert.equal(same.interval.min, 40);

  const conflict = meetIntervals(b, c);
  assert.equal(conflict.compatible, false);
  assert.equal(conflict.kind, 'disagreement');
  assert.equal(conflict.interval, null);
});

test('Mechanische bronspanne weigert elk verzonnen citaat structureel', () => {
  const dir = tmpDir('sub-span-');
  const root = new DossierRoot(dir, 'span-test');
  root.addStuk('mail.txt', 'De maat voor pomp P17 is 42 mm.');

  const ok = verifySourceSpan('De maat voor pomp P17 is 42 mm.', 25, 30, '42 mm');
  assert.equal(ok.valid, true);
  assert.equal(ok.literal, '42 mm');

  assert.throws(
    () =>
      root.appendBron({
        title: 'Verzonnen maat',
        sourceFile: 'mail.txt',
        spanStart: 25,
        spanEnd: 30,
        literalQuote: '99 mm',
      }),
    /Bronspanne geweigerd/
  );

  assert.throws(
    () =>
      root.appendBron({
        title: 'Buiten bereik',
        sourceFile: 'mail.txt',
        spanStart: 0,
        spanEnd: 999,
      }),
    /Bronspanne geweigerd/
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Pomp P17: vangt 40 mm vs 42 mm conflict, ontbrekende Tekening C (onbekend) en revisievervanging', () => {
  const base = tmpDir('sub-p17-');
  const { root, analysis } = materializeDemoDossier(base, 'pomp-p17-revisie');

  assert.equal(analysis.calm, false);
  const kinds = new Set(analysis.findings.map((f) => f.kind));
  assert.ok(kinds.has('conflict_aanwijzing'), 'Moet 40 mm vs 42 mm conflict vinden');
  assert.ok(kinds.has('ontbrekend_stuk'), 'Moet ontbrekende Tekening C als onbekend melden');
  assert.ok(kinds.has('revisie_vervanging'), 'Moet revisievervanging vinden');

  const missing = analysis.findings.find((f) => f.kind === 'ontbrekend_stuk');
  assert.equal(missing.status, 'onbekend');
  assert.match(missing.missingDocument, /tekening c/i);

  // Tweesporige query: "keerring" vindt zowel 42 mm als relevante stukken met exacte bronspanne
  const queried = analyzeDossier(root.rootDir, 'keerring 42 mm');
  assert.ok(queried.queryHits.length > 0);
  assert.ok(queried.queryHits[0].spanEnd > queried.queryHits[0].spanStart);

  fs.rmSync(base, { recursive: true, force: true });
});

test('Sluitend dossier (4 cm === 40 mm): eerlijk leeg, rustig scherm zonder valse alarmen', () => {
  const base = tmpDir('sub-calm-');
  const { analysis } = materializeDemoDossier(base, 'sluitend-dossier-rustig');

  assert.equal(analysis.calm, true);
  assert.equal(analysis.findings.length, 0);
  assert.match(analysis.calmMessage, /rustig leeg/i);

  fs.rmSync(base, { recursive: true, force: true });
});

test('Geciteerde oude mailregels (> of Op ... schreef) worden nooit als nieuwe maat of akkoord gelezen', () => {
  const dir = tmpDir('sub-quote-');
  const root = new DossierRoot(dir, 'quote-test');
  root.addStuk(
    'tekening-A.txt',
    'Tekening A\nBinnendiameter afdichting: 40 mm\n'
  );
  root.addStuk(
    'mail-antwoord.txt',
    [
      'Van: Klant',
      'Akkoord op Tekening A met 40 mm afdichting.',
      '',
      'Op 1 nov schreef Oud:',
      '> Oude versie had 95 mm afdichting en volgens bijlage Z.',
    ].join('\n')
  );

  const analysis = analyzeDossier(dir);
  assert.equal(analysis.calm, true, 'Geciteerde 95 mm en bijlage Z mogen geen vals conflict of onbekend opwekken');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Groothandel: vangt 2 ritten op factuur tegenover 1 rit akkoord met beide bronspannes', () => {
  const base = tmpDir('sub-ritten-');
  const { analysis } = materializeDemoDossier(base, 'groothandel-ritten');

  const dev = analysis.findings.find((f) => f.kind === 'afwijking_uitvoering');
  assert.ok(dev, 'Moet afwijking tussen 1 rit akkoord en 2 ritten factuur vinden');
  assert.equal(dev.evidence.length, 2);
  assert.ok(dev.evidence.every((e) => e.literalQuote && e.spanEnd > e.spanStart));

  fs.rmSync(base, { recursive: true, force: true });
});

test('Hovenier Achtertuin: gerichte heropening (twee appelbomen), membraan zonder prijzen, en letterlijke verwijderproef', () => {
  const base = tmpDir('sub-hov-');
  const { root } = materializeDemoDossier(base, 'hovenier-achtertuin');

  // 1. Membraan: Overdrachtsblad mag NOOIT interne prijzen (€ 4.850 / EUR 640 / marge 28%) lekken
  const blad = generateOverdrachtsblad(root.rootDir, {
    workPart: 'achtervak-grondwerk',
    revision: 1,
    contact: 'Bel Piet op 06-12345678.',
    backupCircle: 'Waterschap Rivierenland, melding@voorbeeld.nl',
  });
  assert.equal(blad.membraneVerified, true);
  assert.doesNotMatch(blad.text, /4\.850|640|28%|inkoopprijs|€\s*\d/i);
  assert.match(blad.text, /achtervak blijft liggen/i);
  assert.match(blad.text, /voorbij de appelboom/i);

  // Tweede-Keer-Strook check
  const strook = generateTweedeKeerStrook({
    senderName: 'Piet Hoveniers BV',
    iban: 'NL91ABNA0417164300',
    amountEur: 4850,
    reference: blad.code,
    secondTimeNote: 'Beplantingslijst en maten van uw tuin blijven van u.',
  });
  assert.match(strook.text, /Piet Hoveniers BV/);
  assert.match(strook.text, /Ziet u een andere naam, betaal dan niet/);

  // 2. Gerichte heropening: "Er staan twee appelbomen!"
  const bObs = root.appendBron({
    title: 'Twee appelbomen op locatie',
    literalQuote: 'Er staan twee appelbomen: een halverwege en een bij de schuur.',
    author: 'Machinist op locatie',
    membrane: 'gedeeld',
    subject: 'achtervak',
  });
  root.appendGevolg({
    title: 'Plaatsbepaling achtervak heropend',
    action: 'heropend',
    workPart: 'achtervak-grondwerk',
    affectsAssumption: 'achterste grens voorbij de appelboom is eenduidig',
    assumptionVerdict: 'weerlegd',
    supportingBronIds: [bObs.id],
    author: 'Machinist op locatie',
    summary: 'Twee appelbomen aanwezig; graafgrens wacht op piketten.',
  });

  const afterReopen = root.reconstruct();
  const grond = afterReopen.mandaten.find((m) => m.workPart === 'achtervak-grondwerk');
  const haag = afterReopen.mandaten.find((m) => m.workPart === 'beukenhaag-levering');
  assert.equal(grond.status, 'heropend', 'Plaatsgebonden grondwerk moet heropenen');
  assert.equal(haag.status, 'afgerond', 'Onafhankelijke beukenhaag-levering moet afgerond blijven');

  // 3. Letterlijke verwijderproef: wis .substrate-cache/ volledig en reconstrueer 100% offline
  assert.equal(afterReopen.hasCache, true);
  root.clearCache();
  const offline = root.reconstruct();
  const manifest = root.verifyManifest();
  assert.equal(offline.hasCache, false);
  assert.equal(manifest.valid, true, `manifest.sha256 moet geldig zijn: ${JSON.stringify(manifest.mismatches)}`);
  assert.ok(offline.bronnen.length >= 3);
  assert.equal(offline.openMandaten.length, 1);
  assert.equal(offline.completedMandaten.length, 1);

  // Start-humus raakt zand/klei en appelboom/grensproef
  const reAnalyzed = analyzeDossier(root.rootDir);
  assert.ok(reAnalyzed.startHumus.some((h) => h.id === 'humus-stowa-zand-klei' || h.id === 'humus-grens-ter-plekke'));

  fs.rmSync(base, { recursive: true, force: true });
});

test('Rosetta-korrels: lokale ijkkwaliteit slaagt op achtergehouden contrastparen zonder dat data vertrekt', () => {
  const cal = evaluateLocalRosettaCalibration();
  assert.equal(cal.passedAll, true, `Rosetta contrastparen gefaald: ${JSON.stringify(cal.failedIds)}`);

  const coords = rosettaCoordinates('Creditnota wegens foutieve factuurregel 2 ritten.');
  assert.equal(coords.cell, 'r-creditnota');
});

test('HTTP Werkbank API: demo laden, heropenen, overdrachtsblad en verwijderproef werken end-to-end', async () => {
  const base = tmpDir('sub-http-wb-');
  const dataPath = path.join(base, 'state.json');
  const server = createSubstrateServer({ dataPath });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = (p) => `http://127.0.0.1:${port}${p}`;

  try {
    const demoRes = await fetch(url('/api/werkbank/demos/hovenier-achtertuin'), { method: 'POST' }).then((r) => r.json());
    assert.equal(demoRes.dossierId, 'hovenier-achtertuin');
    assert.equal(demoRes.manifest.valid, true);

    const reopenRes = await fetch(url('/api/werkbank/dossiers/hovenier-achtertuin/reopen'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assumption: 'achterste grens voorbij de appelboom is eenduidig',
        observation: 'Er staan twee appelbomen!',
        workPart: 'achtervak-grondwerk',
        verdict: 'weerlegd',
      }),
    }).then((r) => r.json());
    assert.equal(reopenRes.reconstruct.openMandaten.length, 1);
    assert.equal(reopenRes.reconstruct.completedMandaten.length, 1);

    const bladRes = await fetch(url('/api/werkbank/dossiers/hovenier-achtertuin/overdrachtsblad'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ includeStrook: true }),
    }).then((r) => r.json());
    assert.equal(bladRes.blad.membraneVerified, true);
    assert.ok(bladRes.strook.text.includes('TWEEDE-KEER-STROOK'));

    const delRes = await fetch(url('/api/werkbank/dossiers/hovenier-achtertuin/verwijderproef'), {
      method: 'POST',
    }).then((r) => r.json());
    assert.equal(delRes.passed, true);
    assert.equal(delRes.cacheDeleted, true);
    assert.equal(delRes.manifest.valid, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(base, { recursive: true, force: true });
  }
});
