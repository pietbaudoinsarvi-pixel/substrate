#![forbid(unsafe_code)]

use crate::books::{BookError, DossierRoot};
use crate::deed::{DeedKind, DeedPayload, EvidenceRelation, MembraneClass, WitnessRole};
use crate::lattice::{Presence, normalize_measurement};
use crate::werkbank::{WorkbenchAnalysis, analyze_dossier};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DemoSummary {
    pub id: String,
    pub title: String,
    pub sector: String,
    pub description: String,
}

pub fn list_demos() -> Vec<DemoSummary> {
    vec![
        DemoSummary {
            id: "hovenier-achtertuin".into(),
            title: "Hovenier: Achtertuin & Waterberging (uitzondering + twee appelbomen)".into(),
            sector: "Hovenier / Groen".into(),
            description: "Offerte noemt grond afvoeren, klant geeft akkoord met uitzondering voor het achtervak, en op locatie blijken twee appelbomen te staan.".into(),
        },
        DemoSummary {
            id: "pomp-p17-revisie".into(),
            title: "Machinebouw: Pomp P17 (40 mm vs. 42 mm + ontbrekende Tekening C)".into(),
            sector: "Techniek / Onderhoud".into(),
            description: "Tekening B noemt 40 mm, vrijgavemail noemt 42 mm volgens Tekening C, maar Tekening C zelf zit niet in de map.".into(),
        },
        DemoSummary {
            id: "groothandel-ritten".into(),
            title: "Groothandel: Tweede rit op factuur (2 ritten vs. 1 akkoord)".into(),
            sector: "Groothandel / Logistiek".into(),
            description: "Klant gaf akkoord voor 1 rit, op de factuur staan 2 ritten zonder getekende tweede bon.".into(),
        },
        DemoSummary {
            id: "sluitend-dossier-rustig".into(),
            title: "Sluitend Dossier: 4 cm === 40 mm (eerlijk leeg, rustig scherm)".into(),
            sector: "Verificatie / Rust-proef".into(),
            description: "Tekening noemt 40 mm, bestelmail noemt 4 cm voor hetzelfde onderdeel. Het scherm blijft eerlijk leeg.".into(),
        },
    ]
}

fn is_known_demo(demo_id: &str) -> bool {
    matches!(
        demo_id,
        "hovenier-achtertuin"
            | "pomp-p17-revisie"
            | "groothandel-ritten"
            | "sluitend-dossier-rustig"
    )
}

/// Materialiseert een proefdossier in een NIEUWE map:
/// valideert `demo_id` VÓÓR enige I/O en weigert een reeds bestaande map te overschrijven/wissen (Codex P0!).
pub fn materialize_demo(
    base_dir: &Path,
    demo_id: &str,
) -> Result<(DossierRoot, WorkbenchAnalysis), BookError> {
    if !is_known_demo(demo_id) {
        return Err(BookError::MissingSource(format!(
            "onbekend proefdossier: {demo_id}"
        )));
    }
    let dir = base_dir.join(demo_id);
    if dir.exists() {
        return Err(BookError::TargetDirExists(dir.display().to_string()));
    }
    let root = DossierRoot::new(&dir, demo_id);
    root.init()?;

    match demo_id {
        "hovenier-achtertuin" => {
            root.add_stuk(
                "01-offerte-achtertuin.txt",
                "Offerte #2026-18 - Tuinrenovatie en waterberging Elzenhof\n\
                 Klant: Familie Bakker\n\
                 Werkzaamheden: graven waterberging op zandgrond, grond afvoeren en beukenhaag planten.\n\
                 Interne calculatie: inkoopprijs afvoer EUR 640,00, marge 28%.\n\
                 Totaalprijs offerte: € 4.850,00 excl. btw.\n",
            )?;
            let mail = root.add_stuk(
                "02-akkoordmail-klant.txt",
                "Van: Fam. Bakker <bakker@voorbeeld.nl>\n\
                 Aan: Piet Hoveniers\n\
                 Datum: 1 december 2026\n\
                 Onderwerp: Re: Offerte #2026-18 Achtertuin\n\
                 \n\
                 Akkoord met de offerte, met een uitzondering: de grond uit het achtervak blijft liggen.\n\
                 Verder mogen jullie de 40 m beukenhaag gewoon planten zoals besproken.\n\
                 \n\
                 Op 28 nov schreef Piet Hoveniers:\n\
                 > Hierbij de offerte voor het afvoeren van alle grond en de waterberging.\n",
            )?;
            let pakbon = root.add_stuk(
                "03-pakbon-beukenhaag.txt",
                "PAKBON #2026-901 - Kwekerij De Veluwe\n\
                 Afgeleverd op de oprit Elzenhof: 40 m beukenhaag, getekend voor ontvangst door Fam. Bakker.\n",
            )?;

            let q_achtervak = "Akkoord met de offerte, met een uitzondering: de grond uit het achtervak blijft liggen.";
            let s_a = mail.text.find(q_achtervak).expect("q_achtervak");
            let b_achtervak = root.append_verified_span(
                "Fam. Bakker",
                1,
                MembraneClass::Gedeeld,
                "02-akkoordmail-klant.txt",
                s_a,
                s_a + q_achtervak.len(),
                Some(q_achtervak),
                DeedKind::Span {
                    subject: "achtervak".into(),
                    quantity: Presence::Empty,
                    condition: Some("De grond uit het achtervak blijft liggen".into()),
                    revision: None,
                },
                vec![],
                None,
            )?;

            // Eigen, nauwkeurig bewijs voor beukenhaag (wijst naar ZIJN EIGEN zin, niet naar achtervak!)
            let q_haag = "Verder mogen jullie de 40 m beukenhaag gewoon planten zoals besproken.";
            let s_h = mail.text.find(q_haag).expect("q_haag");
            let b_haag = root.append_verified_span(
                "Fam. Bakker",
                2,
                MembraneClass::Gedeeld,
                "02-akkoordmail-klant.txt",
                s_h,
                s_h + q_haag.len(),
                Some(q_haag),
                DeedKind::Span {
                    subject: "beukenhaag".into(),
                    quantity: Presence::Value(normalize_measurement("40", "m").expect("40m")),
                    condition: None,
                    revision: None,
                },
                vec![],
                None,
            )?;

            // Interne calculatie blijft strikt MembraneClass::Intern
            let _intern = root.append_deed(DeedPayload {
                dossier_id: demo_id.into(),
                author: "Piet Hoveniers (intern)".into(),
                author_seq: 1,
                membrane: MembraneClass::Intern,
                kind: DeedKind::Span {
                    subject: "calculatie".into(),
                    quantity: Presence::Absent,
                    condition: Some("inkoopprijs afvoer EUR 640,00, marge 28%".into()),
                    revision: None,
                },
                span: None,
                relations: vec![],
                euro_span: None,
                parents: Default::default(),
            })?;

            let _m1 = root.append_deed(DeedPayload {
                dossier_id: demo_id.into(),
                author: "Fam. Bakker".into(),
                author_seq: 3,
                membrane: MembraneClass::Gedeeld,
                kind: DeedKind::Open {
                    work_part: "achtervak-grondwerk".into(),
                    scope: "Grond afvoeren behalve het achtervak (voorbij de appelboom)".into(),
                    exceptions: vec!["De grond uit het achtervak blijft liggen".into()],
                    assumptions: vec![
                        "achterste grens voorbij de appelboom is eenduidig".into(),
                        "ondergrond is zandgrond".into(),
                    ],
                },
                span: b_achtervak.payload.span.clone(),
                relations: vec![EvidenceRelation::SteuntOp {
                    target: b_achtervak.id,
                    assumption: "achterste grens voorbij de appelboom is eenduidig".into(),
                }],
                euro_span: None,
                parents: [b_achtervak.id].into_iter().collect(),
            })?;

            let m2 = root.append_deed(DeedPayload {
                dossier_id: demo_id.into(),
                author: "Fam. Bakker".into(),
                author_seq: 4,
                membrane: MembraneClass::Gedeeld,
                kind: DeedKind::Open {
                    work_part: "beukenhaag-levering".into(),
                    scope: "Levering 40 m beukenhaag op de oprit".into(),
                    exceptions: vec![],
                    assumptions: vec!["oprit vrij op donderdagochtend".into()],
                },
                span: b_haag.payload.span.clone(),
                relations: vec![EvidenceRelation::BlijktUit { target: b_haag.id }],
                euro_span: None,
                parents: [b_haag.id].into_iter().collect(),
            })?;

            let q_pak = "Afgeleverd op de oprit Elzenhof: 40 m beukenhaag, getekend voor ontvangst door Fam. Bakker.";
            let s_p = pakbon.text.find(q_pak).expect("q_pak");
            let g2 = root.append_verified_span(
                "Kwekerij De Veluwe",
                1,
                MembraneClass::Gedeeld,
                "03-pakbon-beukenhaag.txt",
                s_p,
                s_p + q_pak.len(),
                Some(q_pak),
                DeedKind::Getuig {
                    work_part: "beukenhaag-levering".into(),
                    witness_role: WitnessRole::Uitvoering,
                    summary: "40 m beukenhaag afgeleverd en getekend voor ontvangst.".into(),
                },
                vec![EvidenceRelation::BlijktUit { target: m2.id }],
                None,
            )?;

            let _s2 = root.append_deed(DeedPayload {
                dossier_id: demo_id.into(),
                author: "Fam. Bakker".into(),
                author_seq: 5,
                membrane: MembraneClass::Gedeeld,
                kind: DeedKind::Sluit {
                    work_part: "beukenhaag-levering".into(),
                    summary: "Levering ontvangen op de oprit.".into(),
                },
                span: g2.payload.span.clone(),
                relations: vec![EvidenceRelation::SteuntOp {
                    target: g2.id,
                    assumption: "pakbon getekend".into(),
                }],
                euro_span: None,
                parents: [m2.id, g2.id].into_iter().collect(),
            })?;
        }
        "pomp-p17-revisie" => {
            let tek = root.add_stuk(
                "tekening-B-pomp-P17.txt",
                "Tekening B - Pomp P17 revisie B\n\
                 Onderdeel: primaire as-afdichting\n\
                 Binnendiameter afdichting: 40 mm\n\
                 Status: vrijgegeven in 2023\n",
            )?;
            let mail = root.add_stuk(
                "vrijgavemail-revisie-C.txt",
                "Van: Engineering <eng@fabriek.nl>\n\
                 Datum: 14 november 2026\n\
                 Onderwerp: Vrijgave Pomp P17 revisie C\n\
                 \n\
                 Deze vrijgave vervangt Tekening B voor nieuwe bestellingen.\n\
                 Volgens Tekening C is de nieuwe keerring voor Pomp P17 aangepast naar 42 mm.\n\
                 Let op: alleen voor de aangepaste behuizing, onder voorbehoud van controle op locatie.\n",
            )?;
            let qb = "Binnendiameter afdichting: 40 mm";
            let ib = tek.text.find(qb).expect("qb");
            root.append_verified_span(
                "Tekening B",
                1,
                MembraneClass::Gedeeld,
                "tekening-B-pomp-P17.txt",
                ib,
                ib + qb.len(),
                Some(qb),
                DeedKind::Span {
                    subject: "afdichting".into(),
                    quantity: Presence::Value(normalize_measurement("40", "mm").expect("40mm")),
                    condition: None,
                    revision: Some("B".into()),
                },
                vec![],
                None,
            )?;
            let qc = "Volgens Tekening C is de nieuwe keerring voor Pomp P17 aangepast naar 42 mm.";
            let ic = mail.text.find(qc).expect("qc");
            root.append_verified_span(
                "Engineering",
                1,
                MembraneClass::Gedeeld,
                "vrijgavemail-revisie-C.txt",
                ic,
                ic + qc.len(),
                Some(qc),
                DeedKind::Span {
                    subject: "afdichting".into(),
                    quantity: Presence::Value(normalize_measurement("42", "mm").expect("42mm")),
                    condition: None,
                    revision: Some("C".into()),
                },
                vec![],
                None,
            )?;
        }
        "groothandel-ritten" => {
            root.add_stuk(
                "akkoord-bestelling.txt",
                "Van: Inkoop School <inkoop@school.nl>\n\
                 Onderwerp: Akkoord levering akoestische panelen\n\
                 Akkoord met levering van de panelen inclusief 1 rit transport voor € 85,00.\n",
            )?;
            root.add_stuk(
                "factuur-2026-412.txt",
                "FACTUUR 2026-412\n\
                 Leverancier: Groothandel Oost BV\n\
                 IBAN: NL91ABNA0417164300\n\
                 Regel 1: Akoestische panelen volgens opdracht - € 1.420,00\n\
                 Regel 2: Transportkosten 2 ritten a € 85,00 - € 170,00\n\
                 Totaal te betalen: € 1.590,00\n",
            )?;
        }
        "sluitend-dossier-rustig" => {
            root.add_stuk(
                "tekening-A-asring.txt",
                "Tekening A - Asring standaard\nBinnendiameter afdichting: 40 mm\n",
            )?;
            root.add_stuk(
                "bestelling-asring.txt",
                "Van: Werkplaats\nBestelling volgens Tekening A: afdichting binnendiameter 4 cm.\n",
            )?;
        }
        _ => unreachable!(),
    }

    let analysis = analyze_dossier(&root, "")?;
    Ok((root, analysis))
}
