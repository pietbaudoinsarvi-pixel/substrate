// Substrate Sport 1: Vier realistische Nederlandse proefdossiers
// Gebaseerd op de 4-modellen sparring: Hovenier Achtertuin (2 appelbomen),
// Pomp P17 (40 vs 42 mm + ontbrekende bijlage C), Groothandel (2 ritten vs 1 akkoord),
// en het Sluitende Dossier (4 cm === 40 mm -> eerlijk leeg scherm!).

import path from 'node:path';
import { DossierRoot, normalizeMeasurement } from './books.js';
import { analyzeDossier, generateOverdrachtsblad } from './analyzer.js';

export const DEMO_DOSSIERS = [
  {
    id: 'hovenier-achtertuin',
    title: 'Hovenier: Achtertuin & Waterberging (uitzondering + twee appelbomen)',
    sector: 'Hovenier / Groen',
    description:
      'Offerte noemt afvoer van grond, klant geeft akkoord met uitzondering voor het achtervak, en op locatie blijken twee appelbomen te staan.',
    files: [
      {
        filename: '01-offerte-achtertuin.txt',
        content: [
          'Offerte #2026-18 - Tuinrenovatie en waterberging Elzenhof',
          'Klant: Familie Bakker',
          'Werkzaamheden: graven waterberging op zandgrond, grond afvoeren en beukenhaag planten.',
          'Interne calculatie: inkoopprijs afvoer EUR 640,00, marge 28%.',
          'Totaalprijs offerte: € 4.850,00 excl. btw.',
        ].join('\n'),
      },
      {
        filename: '02-akkoordmail-klant.txt',
        content: [
          'Van: Fam. Bakker <bakker@voorbeeld.nl>',
          'Aan: Piet Hoveniers',
          'Datum: 1 december 2026',
          'Onderwerp: Re: Offerte #2026-18 Achtertuin',
          '',
          'Akkoord met de offerte, met een uitzondering: de grond uit het achtervak blijft liggen.',
          'Verder mogen jullie de 40 m beukenhaag gewoon planten zoals besproken.',
          '',
          'Op 28 nov schreef Piet Hoveniers:',
          '> Hierbij de offerte voor het afvoeren van alle grond en de waterberging.',
        ].join('\n'),
      },
    ],
    seedBooks(root) {
      const mail = root.readStuk('02-akkoordmail-klant.txt');
      const quote = 'Akkoord met de offerte, met een uitzondering: de grond uit het achtervak blijft liggen.';
      const idx = mail.text.indexOf(quote);
      const b1 = root.appendBron({
        title: 'Klantuitzondering achtervak',
        sourceFile: '02-akkoordmail-klant.txt',
        spanStart: idx,
        spanEnd: idx + quote.length,
        literalQuote: quote,
        author: 'Fam. Bakker (akkoordmail 1 dec)',
        membrane: 'gedeeld',
        subject: 'achtervak',
        condition: 'De grond uit het achtervak blijft liggen',
      });

      const b2 = root.appendBron({
        title: 'Plaatsaanwijzing achtervak',
        literalQuote: 'Vanaf de poort gezien is het achtervak het stuk voorbij de appelboom.',
        author: 'Hovenier (werkbon 18, 2 dec)',
        membrane: 'gedeeld',
        subject: 'achtervak',
      });

      const m1 = root.appendMandaat({
        title: 'Grondwerk en afvoer met uitzondering achtervak',
        workPart: 'achtervak-grondwerk',
        revision: 1,
        parties: ['Fam. Bakker', 'Piet Hoveniers'],
        scope: 'Grond afvoeren behalve het achtervak',
        exceptions: ['De grond uit het achtervak blijft liggen'],
        assumptions: ['achterste grens voorbij de appelboom is eenduidig', 'ondergrond is zandgrond'],
        supportingBronIds: [b1.id, b2.id],
        author: 'Fam. Bakker + Hovenier',
        membrane: 'gedeeld',
      });

      const m2 = root.appendMandaat({
        title: 'Levering en planten 40 m beukenhaag',
        workPart: 'beukenhaag-levering',
        revision: 1,
        parties: ['Fam. Bakker', 'Piet Hoveniers'],
        scope: 'Levering 40 m beukenhaag op de oprit',
        assumptions: ['oprit vrij op donderdagochtend'],
        supportingBronIds: [b1.id],
        author: 'Fam. Bakker',
        membrane: 'gedeeld',
      });

      root.appendGevolg({
        title: 'Beukenhaag afgeleverd op de oprit',
        action: 'uitgevoerd',
        workPart: 'beukenhaag-levering',
        mandaatId: m2.id,
        author: 'Kwekerij De Veluwe',
        summary: '40 m beukenhaag netjes geleverd op de oprit.',
      });

      return { b1, b2, m1, m2 };
    },
  },
  {
    id: 'pomp-p17-revisie',
    title: 'Machinebouw: Pomp P17 (40 mm vs. 42 mm + ontbrekende bijlage C)',
    sector: 'Techniek / Onderhoud',
    description:
      'Tekening B noemt 40 mm, de vrijgavemail noemt 42 mm volgens Tekening C, maar Tekening C zelf zit niet in de map.',
    files: [
      {
        filename: 'tekening-B-pomp-P17.txt',
        content: [
          'Tekening B - Pomp P17 revisie B',
          'Onderdeel: primaire as-afdichting',
          'Binnendiameter afdichting: 40 mm',
          'Status: vrijgegeven in 2023',
        ].join('\n'),
      },
      {
        filename: 'vrijgavemail-revisie-C.txt',
        content: [
          'Van: Engineering <eng@fabriek.nl>',
          'Datum: 14 november 2026',
          'Onderwerp: Vrijgave Pomp P17 revisie C',
          '',
          'Deze vrijgave vervangt Tekening B voor nieuwe bestellingen.',
          'Volgens Tekening C is de nieuwe keerring voor Pomp P17 aangepast naar 42 mm.',
          'Let op: alleen voor de aangepaste behuizing, onder voorbehoud van controle op locatie.',
        ].join('\n'),
      },
    ],
    seedBooks(root) {
      const tekB = root.readStuk('tekening-B-pomp-P17.txt');
      const qB = 'Binnendiameter afdichting: 40 mm';
      const idxB = tekB.text.indexOf(qB);
      const b1 = root.appendBron({
        title: 'Maat op Tekening B',
        sourceFile: 'tekening-B-pomp-P17.txt',
        spanStart: idxB,
        spanEnd: idxB + qB.length,
        literalQuote: qB,
        author: 'Tekening B',
        membrane: 'gedeeld',
        subject: 'afdichting',
        interval: normalizeMeasurement(40, 'mm'),
        revision: 'B',
      });

      const mailC = root.readStuk('vrijgavemail-revisie-C.txt');
      const qC = 'Volgens Tekening C is de nieuwe keerring voor Pomp P17 aangepast naar 42 mm.';
      const idxC = mailC.text.indexOf(qC);
      const b2 = root.appendBron({
        title: 'Maat in vrijgavemail revisie C',
        sourceFile: 'vrijgavemail-revisie-C.txt',
        spanStart: idxC,
        spanEnd: idxC + qC.length,
        literalQuote: qC,
        author: 'Engineering (14 nov)',
        membrane: 'gedeeld',
        subject: 'afdichting',
        interval: normalizeMeasurement(42, 'mm'),
        revision: 'C',
      });

      return { b1, b2 };
    },
  },
  {
    id: 'groothandel-ritten',
    title: 'Groothandel: Tweede rit op factuur (2 ritten vs. 1 akkoord)',
    sector: 'Groothandel / Logistiek',
    description:
      'Klant gaf akkoord voor 1 rit, maar op de factuur staan 2 ritten van € 85 zonder getekende tweede bon.',
    files: [
      {
        filename: 'akkoord-bestelling.txt',
        content: [
          'Van: Inkoop School <inkoop@school.nl>',
          'Onderwerp: Akkoord levering akoestische panelen',
          'Akkoord met levering van de panelen inclusief 1 rit transport voor € 85,00.',
        ].join('\n'),
      },
      {
        filename: 'factuur-2026-412.txt',
        content: [
          'FACTUUR 2026-412',
          'Leverancier: Groothandel Oost BV',
          'IBAN: NL91ABNA0417164300',
          'Regel 1: Akoestische panelen volgens opdracht - € 1.420,00',
          'Regel 2: Transportkosten 2 ritten a € 85,00 - € 170,00',
          'Totaal te betalen: € 1.590,00',
        ].join('\n'),
      },
    ],
    seedBooks(root) {
      const akk = root.readStuk('akkoord-bestelling.txt');
      const qA = 'Akkoord met levering van de panelen inclusief 1 rit transport voor € 85,00.';
      const iA = akk.text.indexOf(qA);
      const b1 = root.appendBron({
        title: 'Akkoord voor 1 rit',
        sourceFile: 'akkoord-bestelling.txt',
        spanStart: iA,
        spanEnd: iA + qA.length,
        literalQuote: qA,
        author: 'Inkoop School',
        membrane: 'gedeeld',
        subject: 'ritten',
        interval: normalizeMeasurement(1, 'rit'),
      });
      return { b1 };
    },
  },
  {
    id: 'sluitend-dossier-rustig',
    title: 'Sluitend Dossier: 4 cm === 40 mm (eerlijk leeg, rustig scherm)',
    sector: 'Verificatie / Rust-proef',
    description:
      'Tekening noemt 40 mm, bestelmail noemt 4 cm voor exact hetzelfde onderdeel. Geen ontbrekende stukken, geen open voorwaarden: het scherm blijft eerlijk leeg.',
    files: [
      {
        filename: 'tekening-A-asring.txt',
        content: [
          'Tekening A - Asring standaard',
          'Binnendiameter afdichting: 40 mm',
        ].join('\n'),
      },
      {
        filename: 'bestelling-asring.txt',
        content: [
          'Van: Werkplaats',
          'Bestelling volgens Tekening A: afdichting binnendiameter 4 cm.',
        ].join('\n'),
      },
    ],
    seedBooks(root) {
      const tA = root.readStuk('tekening-A-asring.txt');
      const qA = 'Binnendiameter afdichting: 40 mm';
      const iA = tA.text.indexOf(qA);
      const b1 = root.appendBron({
        title: 'Tekening A asring',
        sourceFile: 'tekening-A-asring.txt',
        spanStart: iA,
        spanEnd: iA + qA.length,
        literalQuote: qA,
        author: 'Tekening A',
        membrane: 'gedeeld',
        subject: 'afdichting',
        interval: normalizeMeasurement(40, 'mm'),
      });
      return { b1 };
    },
  },
];

export function materializeDemoDossier(baseDir, demoId) {
  const spec = DEMO_DOSSIERS.find((d) => d.id === demoId);
  if (!spec) throw new Error(`Onbekend proefdossier: ${demoId}`);

  const dir = path.join(baseDir, spec.id);
  const root = new DossierRoot(dir, spec.id);
  root.init();
  for (const f of spec.files) {
    root.addStuk(f.filename, f.content);
  }
  if (spec.seedBooks) spec.seedBooks(root);
  const analysis = analyzeDossier(dir);
  generateOverdrachtsblad(dir);
  return { spec, root, analysis };
}
