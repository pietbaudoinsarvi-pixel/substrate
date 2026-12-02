#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};

/// Open Start-Humus contrastkaart (100% open source, zonder patenten of pacht).
/// Verschijnt uitsluitend wanneer een dossier aantoonbaar aan deze open aanname raakt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HumusCard {
    pub id: String,
    pub title: String,
    pub triggers: Vec<String>,
    pub public_source: String,
    pub case_a: String,
    pub case_b: String,
    pub local_test_question: String,
    pub transfer_condition: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MatchedHumusCard {
    pub id: String,
    pub title: String,
    pub matched_triggers: Vec<String>,
    pub public_source: String,
    pub case_a: String,
    pub case_b: String,
    pub local_test_question: String,
    pub transfer_condition: String,
}

pub fn start_humus_cards() -> Vec<HumusCard> {
    vec![
        HumusCard {
            id: "humus-stowa-zand-klei".into(),
            title: "Infiltratie: zand tegenover klei op korte afstand".into(),
            triggers: vec![
                "waterberging",
                "wadi",
                "infiltratie",
                "zand",
                "klei",
                "afwatering",
                "regenwater",
            ]
            .into_iter()
            .map(String::from)
            .collect(),
            public_source: "STOWA praktijkmetingen infiltratievoorzieningen Arnhem en Nijmegen (2023)"
                .into(),
            case_a: "Zandige ondergrond: hoge doorlatendheid, voorgestelde berging loopt binnen etmaal leeg."
                .into(),
            case_b: "Kleiige of leemhoudende laag: lage doorlatendheid, water blijft staan en veroorzaakt pieken stroomafwaarts."
                .into(),
            local_test_question:
                "Welke lokale doorlatendheidsmeting op precies het beoogde graafpunt draagt deze ontwerpkeuze (in plaats van een algemene bodemkaart)?"
                    .into(),
            transfer_condition:
                "Alleen overdraagbaar als de ondergrondlaag op de exacte graafdiepte ter plekke is getoetst."
                    .into(),
        },
        HumusCard {
            id: "humus-grens-ter-plekke".into(),
            title: "Grensproef ter plekke (één aanwijzing, twee mogelijke plekken)".into(),
            triggers: vec![
                "appelboom",
                "achtervak",
                "grens",
                "perceel",
                "hek",
                "leiding",
                "schuur",
                "afgraven",
            ]
            .into_iter()
            .map(String::from)
            .collect(),
            public_source: "Open Werkbank contrastkaart: eenduidige grensaanduiding bij uitvoering op locatie"
                .into(),
            case_a: "Eén herkenningspunt op het erf: aanwijzer en machinist wijzen vanaf de poort dezelfde grens aan."
                .into(),
            case_b: "Twee vergelijkbare kenmerken (bijv. twee appelbomen): het woord voorbij heeft twee mogelijke grenzen."
                .into(),
            local_test_question:
                "Kunnen aanwijzer en uitvoerder met alleen deze woorden ter plekke zonder twijfel dezelfde fysieke grens (of piketten) aanwijzen?"
                    .into(),
            transfer_condition:
                "Zodra een tweede kenmerk bestaat, moet een fysieke markering (piketten of maat vanaf vast punt) worden vastgelegd."
                    .into(),
        },
        HumusCard {
            id: "humus-eindstand-belasting".into(),
            title: "Belasting bij overgang van bewegen naar vasthouden".into(),
            triggers: vec![
                "lus", "treklus", "rail", "gordijn", "hijsband", "band", "oog", "zeil", "sluiting",
                "rafel",
            ]
            .into_iter()
            .map(String::from)
            .collect(),
            public_source: "Open Atlas contrastkaart: vlak band in draaiend oog bij eindstand of aanslag"
                .into(),
            case_a: "Vrije beweging halverwege: het oog richt zich naar de trekkracht en het band blijft vlak dragen."
                .into(),
            case_b: "Eindstand of zijdelingse druk: het oog kantelt en de volledige trek komt op één rand of zelfkant."
                .into(),
            local_test_question:
                "Is de verbinding ook beproefd in de uiterste stand (tegen de aanslag of tijdens vastzetten) vanuit de houding waarin een mens echt trekt?"
                    .into(),
            transfer_condition:
                "Geldt in elke sector waar een vlak band of flexibele verbinding onder hoekbelasting vastloopt."
                    .into(),
        },
        HumusCard {
            id: "humus-iban-continuiteit".into(),
            title: "Rekeningcontinuiteit bij IBAN-wijziging (factuurfraude)".into(),
            triggers: vec![
                "iban",
                "rekeningnummer",
                "gewijzigd",
                "nieuwe bank",
                "overmaken",
                "factuur",
            ]
            .into_iter()
            .map(String::from)
            .collect(),
            public_source: "EU Verification of Payee (okt 2025) + rekeningcontinuiteitsregel".into(),
            case_a: "Bekend IBAN uit eerdere onbetwiste betalingen én naamcheck van de bank komt overeen."
                .into(),
            case_b: "Ander IBAN dan vorige facturen zonder bevestiging via de oude vertrouwde sleutel of een bekend oud telefoonnummer."
                .into(),
            local_test_question:
                "Komt dit IBAN overeen met eerdere betalingen aan deze partij, en bevestigt de banknaamcheck dezelfde wettelijke tenaamstelling?"
                    .into(),
            transfer_condition:
                "Een mail alleen is nooit een onafhankelijke getuige voor een nieuw IBAN.".into(),
        },
        HumusCard {
            id: "humus-revisie-oude-as".into(),
            title: "Revisiesprong op bestaand onderdeel (oude vs. nieuwe uitvoering)".into(),
            triggers: vec![
                "revisie",
                "tekening",
                "afdichting",
                "keerring",
                "oude as",
                "nieuwe as",
                "pomp",
                "maat",
            ]
            .into_iter()
            .map(String::from)
            .collect(),
            public_source: "Open Werkbank contrastkaart: tekeningrevisie tegenover aangetroffen uitvoering op locatie"
                .into(),
            case_a: "Nieuwe revisie vervangt oude tekening voor nieuw gebouwd materieel.".into(),
            case_b: "In het veld draait nog een oudere as of behuizing waarvoor de oude maat nog steeds nodig is."
                .into(),
            local_test_question:
                "Welke fysieke uitvoering zit er aantoonbaar in deze specifieke machine of op deze locatie, voordat het onderdeel wordt besteld?"
                    .into(),
            transfer_condition:
                "Een nieuwe tekeningrevisie vervangt een oude pas als de fysieke aansluiting ook is meegegaan."
                    .into(),
        },
    ]
}

pub fn match_start_humus(dossier_text: &str, max_cards: usize) -> Vec<MatchedHumusCard> {
    let lower = dossier_text.to_lowercase();
    let mut scored: Vec<(usize, HumusCard, Vec<String>)> = Vec::new();
    for card in start_humus_cards() {
        let hits: Vec<String> = card
            .triggers
            .iter()
            .filter(|t| lower.contains(t.as_str()))
            .cloned()
            .collect();
        if hits.len() >= 2 {
            scored.push((hits.len(), card, hits));
        }
    }
    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.id.cmp(&b.1.id)));
    scored
        .into_iter()
        .take(max_cards)
        .map(|(_, c, hits)| MatchedHumusCard {
            id: c.id,
            title: c.title,
            matched_triggers: hits,
            public_source: c.public_source,
            case_a: c.case_a,
            case_b: c.case_b,
            local_test_question: c.local_test_question,
            transfer_condition: c.transfer_condition,
        })
        .collect()
}
