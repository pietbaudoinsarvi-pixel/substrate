// Substrate Sport 1: Open Start-Humus (publieke contrastkaarten voor directe solo-waarde)
// Verschijnen ALLEEN wanneer een dossier daadwerkelijk aan de betreffende open aanname raakt.

export const START_HUMUS_CARDS = [
  {
    id: 'humus-stowa-zand-klei',
    title: 'Infiltratie: zand tegenover klei op korte afstand',
    triggers: ['waterberging', 'wadi', 'infiltratie', 'zand', 'klei', 'afwatering', 'regenwater'],
    publicSource: 'STOWA praktijkmetingen infiltratievoorzieningen Arnhem en Nijmegen (2023)',
    contrastPair: {
      caseA: 'Zandige ondergrond: hoge doorlatendheid, voorgestelde berging loopt binnen etmaal leeg.',
      caseB: 'Kleiige of leemhoudende laag: lage doorlatendheid, water blijft staan en veroorzaakt pieken stroomafwaarts.',
    },
    localTestQuestion:
      'Welke lokale doorlatendheidsmeting op precies het beoogde graafpunt draagt deze ontwerpkeuze (in plaats van een algemene bodemkaart)?',
    transferCondition: 'Alleen overdraagbaar als de ondergrondlaag op de exacte graafdiepte ter plekke is getoetst.',
  },
  {
    id: 'humus-grens-ter-plekke',
    title: 'Grensproef ter plekke (één aanwijzing, twee mogelijke plekken)',
    triggers: ['appelboom', 'achtervak', 'grens', 'perceel', 'hek', 'leiding', 'schuur', 'afgraven'],
    publicSource: 'Open Werkbank contrastkaart: eenduidige grensaanduiding bij uitvoering op locatie',
    contrastPair: {
      caseA: 'Eén herkenningspunt op het erf: aanwijzer en machinist wijzen vanaf de poort dezelfde grens aan.',
      caseB: 'Twee vergelijkbare kenmerken (bijv. twee appelbomen): het woord "voorbij" heeft twee mogelijke grenzen.',
    },
    localTestQuestion:
      'Kunnen aanwijzer en uitvoerder met alleen deze woorden ter plekke zonder twijfel dezelfde fysieke grens (of piketten) aanwijzen?',
    transferCondition: 'Zodra een tweede kenmerk bestaat, moet een fysieke markering (piketten of maat vanaf vast punt) worden vastgelegd.',
  },
  {
    id: 'humus-eindstand-belasting',
    title: 'Belasting bij overgang van bewegen naar vasthouden',
    triggers: ['lus', 'treklus', 'rail', 'gordijn', 'hijsband', 'band', 'oog', 'zeil', 'sluiting', 'rafel'],
    publicSource: 'Open Atlas contrastkaart: vlak band in draaiend oog bij eindstand of aanslag',
    contrastPair: {
      caseA: 'Vrije beweging halverwege: het oog richt zich naar de trekkracht en het band blijft vlak dragen.',
      caseB: 'Eindstand of zijdelingse druk: het oog kantelt en de volledige trek komt op één rand of zelfkant.',
    },
    localTestQuestion:
      'Is de verbinding ook beproefd in de uiterste stand (tegen de aanslag of tijdens vastzetten) vanuit de houding waarin een mens echt trekt?',
    transferCondition: 'Geldt in elke sector waar een vlak band of flexibele verbinding onder hoekbelasting vastloopt.',
  },
  {
    id: 'humus-iban-continuiteit',
    title: 'Rekeningcontinuiteit bij IBAN-wijziging (factuurfraude)',
    triggers: ['iban', 'rekeningnummer', 'gewijzigd', 'nieuwe bank', 'overmaken', 'factuur'],
    publicSource: 'EU Verification of Payee (okt 2025) + rekeningcontinuiteitsregel',
    contrastPair: {
      caseA: 'Bekend IBAN uit eerdere onbetwiste betalingen én naamcheck van de bank komt overeen.',
      caseB: 'Ander IBAN dan vorige facturen zonder bevestiging via de oude vertrouwde sleutel of een bekend oud telefoonnummer.',
    },
    localTestQuestion:
      'Komt dit IBAN overeen met eerdere betalingen aan deze partij, en bevestigt de banknaamcheck dezelfde wettelijke tenaamstelling?',
    transferCondition: 'Een mail alleen is nooit een onafhankelijke getuige voor een nieuw IBAN.',
  },
  {
    id: 'humus-revisie-oude-as',
    title: 'Revisiesprong op bestaand onderdeel (oude vs. nieuwe uitvoering)',
    triggers: ['revisie', 'tekening', 'afdichting', 'keerring', 'oude as', 'nieuwe as', 'pomp', 'maat'],
    publicSource: 'Open Werkbank contrastkaart: tekeningrevisie tegenover aangetroffen uitvoering op locatie',
    contrastPair: {
      caseA: 'Nieuwe revisie vervangt oude tekening voor nieuw gebouwd materieel.',
      caseB: 'In het veld draait nog een oudere as of behuizing waarvoor de oude maat nog steeds nodig is.',
    },
    localTestQuestion:
      'Welke fysieke uitvoering zit er aantoonbaar in deze specifieke machine of op deze locatie, voordat het onderdeel wordt besteld?',
    transferCondition: 'Een nieuwe tekeningrevisie vervangt een oude pas als de fysieke aansluiting ook is meegegaan.',
  },
];

export function matchStartHumus(dossierText, maxCards = 2) {
  const lower = String(dossierText || '').toLowerCase();
  const scored = [];
  for (const card of START_HUMUS_CARDS) {
    const matched = card.triggers.filter((t) => lower.includes(t));
    if (matched.length >= 2) {
      scored.push({ card, hits: matched });
    }
  }
  scored.sort((a, b) => b.hits.length - a.hits.length);
  return scored.slice(0, maxCards).map(({ card, hits }) => ({
    id: card.id,
    title: card.title,
    matchedTriggers: hits,
    publicSource: card.publicSource,
    contrastPair: card.contrastPair,
    localTestQuestion: card.localTestQuestion,
    transferCondition: card.transferCondition,
  }));
}
