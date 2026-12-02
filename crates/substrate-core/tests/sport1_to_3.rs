#![forbid(unsafe_code)]

use std::collections::BTreeSet;
use std::path::PathBuf;
use substrate_core::books::{BookError, DossierRoot};
use substrate_core::deed::{
    Authorities, Deed, DeedKind, DeedPayload, MembraneClass, WitnessRole,
    WorkPartStatus, fold_deeds,
};
use substrate_core::demos::materialize_demo;
use substrate_core::grensrij::{
    BankBookingProof, BankNotary, BoundaryDag, BoundaryError, IndependentPair,
    TrustedChannelSwapAuth, VopAttestation, VopStatus, Witness,
};
use substrate_core::hash::{ContentHash, SaltedCommitment, reject_duplicate_json_keys};
use substrate_core::lattice::{
    Cent, EpochDay, EuroSpan, Interval, LatticeError, Meet, Micrometer, Presence, QuantityInterval,
    normalize_measurement, parse_decimal_scaled,
};
use substrate_core::membraan::{
    Klasse1Blad, MembraneError, apply_offline_reopen_reply, export_klasse1_bytes, is_valid_iban,
    render_tweede_keer_strook,
};
use substrate_core::rosetta::{evaluate_local_rosetta_calibration, rosetta_coordinates};
use substrate_core::span::{SourceSpan, SpanError};
use substrate_core::werkbank::{FindingKind, FindingStatus, analyze_dossier};

fn temp_dir(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "substrate-rust-{label}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn sport1_lattice_precision_negative_format_and_serde_roundtrip() {
    let cm4 = normalize_measurement("4", "cm").unwrap();
    let mm40 = normalize_measurement("40", "mm").unwrap();
    let mm42 = normalize_measurement("42", "mm").unwrap();
    assert_eq!(cm4.meet(&mm40), substrate_core::lattice::QuantityMeet::Exact);
    assert_eq!(
        mm40.meet(&mm42),
        substrate_core::lattice::QuantityMeet::Disagreement
    );

    // Negatieve micrometer-opmaak (Gate 1 Opus #8)
    assert_eq!(Micrometer(-500).format_mm(), "-0.500 mm");

    // Dubbelzinnige invoer en precisieverlies worden geweigerd (Gate 1 Opus #8 / Codex)
    assert!(matches!(
        parse_decimal_scaled("1.420", 100),
        Err(LatticeError::InvalidNumber(_))
    ));
    assert!(matches!(
        parse_decimal_scaled("12,345", 100),
        Err(LatticeError::PrecisionLoss(_))
    ));
    assert_eq!(parse_decimal_scaled("1.420,50", 100).unwrap(), 142_050);

    // Cent(i64) roundtrip binnen intern getagde enums (Gate 1 Opus #7!)
    let cur_deed = Deed::seal(DeedPayload {
        dossier_id: "rt".into(),
        author: "A".into(),
        author_seq: 1,
        membrane: MembraneClass::Gedeeld,
        kind: DeedKind::Span {
            subject: "prijs".into(),
            quantity: Presence::Value(QuantityInterval::Currency(Interval::point(Cent(142_050)))),
            condition: None,
            revision: None,
        },
        span: None,
        relations: vec![],
        euro_span: Some(EuroSpan {
            amount: Cent(142_050),
            vat_basis_points: 2100,
        }),
        parents: BTreeSet::new(),
    })
    .unwrap();
    let serialized = serde_json::to_string(&cur_deed).unwrap();
    let roundtripped: Deed = serde_json::from_str(&serialized).unwrap();
    assert_eq!(cur_deed, roundtripped);

    // Kalender-tralie + gedeeltelijke overlap + ongeldige JSON-grenzen
    let eind_maart = Interval::try_new(EpochDay(20260321), EpochDay(20260331)).unwrap();
    let dag_31 = Interval::point(EpochDay(20260331));
    assert_eq!(eind_maart.meet(&dag_31), Meet::Refinement(dag_31));

    let a = Interval::try_new(Micrometer(1_000), Micrometer(4_000)).unwrap();
    let b = Interval::try_new(Micrometer(3_000), Micrometer(6_000)).unwrap();
    assert!(matches!(a.meet(&b), Meet::PartialOverlap { .. }));

    assert!(serde_json::from_str::<Interval<EpochDay>>(r#"{"lo": 10, "hi": 5}"#).is_err());

    // JSON-dieptelimiet en trailing tekst weigering (Gate 1 Opus #7 / Codex)
    let deep = "[".repeat(80) + &"]".repeat(80);
    assert!(reject_duplicate_json_keys(&deep).is_err());
    assert!(reject_duplicate_json_keys(r#"{"a": 1} rommel"#).is_err());
    assert!(reject_duplicate_json_keys(r#"{"a": 1, "a": 2}"#).is_err());
}

#[test]
fn sport1_utf8_python_spans_outlook_quotes_and_reverify_anti_whitewash() {
    let text = "Café 🍎: De maat voor pomp P17 is 42 mm.\n\nVan: Oud\nVerzonden: gisteren\nDe oude maat was 95 mm.\n";
    let start_byte = text.find("42 mm").unwrap();
    let end_byte = start_byte + "42 mm".len();
    let span_byte =
        SourceSpan::verify("mail.txt", text, None, start_byte, end_byte, Some("42 mm")).unwrap();
    assert!(!span_byte.is_quoted_reply());

    let start_char = text[..start_byte].chars().count();
    let end_char = start_char + "42 mm".chars().count();
    let span_char =
        SourceSpan::from_char_offsets("mail.txt", text, start_char, end_char, Some("42 mm"))
            .unwrap();
    assert_eq!(span_byte, span_char);

    // Outlook-geciteerde regel ("95 mm") wordt mechanisch als quoted gemarkeerd!
    let q_start = text.find("95 mm").unwrap();
    let q_end = q_start + "95 mm".len();
    let q_span =
        SourceSpan::verify("mail.txt", text, None, q_start, q_end, Some("95 mm")).unwrap();
    assert!(q_span.is_quoted_reply());

    // Probeer geciteerde mail wit te wassen via gesmokkelde JSON (`is_quoted_reply: false`) -> reverify WEIGERT!
    let mut val = serde_json::to_value(&q_span).unwrap();
    val["is_quoted_reply"] = serde_json::Value::Bool(false);
    let smuggled: SourceSpan = serde_json::from_value(val).unwrap();
    assert_eq!(smuggled.reverify(text), Err(SpanError::QuotedReplyMismatch));

    // Probeer regelnummer te vervalsen -> reverify WEIGERT!
    let mut val2 = serde_json::to_value(&span_byte).unwrap();
    val2["line"] = serde_json::Value::Number(99.into());
    let bad_line: SourceSpan = serde_json::from_value(val2).unwrap();
    assert!(matches!(
        bad_line.reverify(text),
        Err(SpanError::LineMismatch { .. })
    ));

    // Midden in multi-byte teken (é = bytes 3..5, 🍎 = bytes 6..10) geweigerd
    assert!(SourceSpan::verify("mail.txt", text, None, 4, 6, None).is_err());
    assert!(SourceSpan::verify("mail.txt", text, None, 7, 10, None).is_err());
}

#[test]
fn sport1_pomp_p17_missing_doc_negation_exact_query_and_immutable_storage() {
    let base = temp_dir("p17");
    let (root, analysis) = materialize_demo(&base, "pomp-p17-revisie").unwrap();
    assert!(!analysis.calm);
    assert!(
        analysis
            .findings
            .iter()
            .any(|f| f.kind == FindingKind::ConflictAanwijzing)
    );
    let missing = analysis
        .findings
        .iter()
        .find(|f| f.kind == FindingKind::OntbrekendStuk)
        .expect("ontbrekende Tekening C");
    assert_eq!(missing.status, FindingStatus::Onbekend);

    // Offline Werkblad.txt bevat de open leemte (blijft leesbaar na cacheverwijdering!)
    root.clear_cache().unwrap();
    let wb = std::fs::read_to_string(root.root_dir().join("Werkblad.txt")).unwrap();
    assert!(wb.contains("Ontbrekend beslissend stuk"));

    // Korte exacte zoekterm ("42 mm") scoort direct als exact_match!
    let queried = analyze_dossier(&root, "42 mm").unwrap();
    assert!(!queried.query_hits.is_empty());
    assert!(queried.query_hits[0].exact_match);

    // Onveranderlijke bron: overschrijven met andere bytes wordt geweigerd (Codex P0!)
    assert!(matches!(
        root.add_stuk("tekening-B-pomp-P17.txt", "vervalste inhoud"),
        Err(BookError::ImmutableSourceExists(_))
    ));

    // Demo materialiseren over bestaande map wordt geweigerd (Codex P0!)
    assert!(matches!(
        materialize_demo(&base, "pomp-p17-revisie"),
        Err(BookError::TargetDirExists(_))
    ));

    // Negatie-test: "vrijgave ontbreekt" mag NOOIT als bevestigde revisievervanging tellen!
    let ndir = temp_dir("neg");
    let nroot = DossierRoot::new(&ndir, "neg");
    nroot
        .add_stuk("notitie.txt", "Let op: vrijgave ontbreekt nog.\n")
        .unwrap();
    let na = analyze_dossier(&nroot, "").unwrap();
    assert!(
        !na.findings
            .iter()
            .any(|f| f.kind == FindingKind::RevisieVervanging)
    );

    // Tweezijdige manifest-verificatie weigert leeg of onvolledig manifest (Codex Gate 1!)
    std::fs::write(root.root_dir().join("manifest.sha256"), "").unwrap();
    assert!(!root.verify_manifest().unwrap().valid);

    let _ = std::fs::remove_dir_all(&base);
    let _ = std::fs::remove_dir_all(&ndir);
}

#[test]
fn sport1_sluitend_dossier_groothandel_and_rosetta() {
    let base = temp_dir("calm");
    let (_, analysis) = materialize_demo(&base, "sluitend-dossier-rustig").unwrap();
    assert!(analysis.calm);
    assert!(analysis.findings.is_empty());

    let gbase = temp_dir("groot");
    let (_, g_analysis) = materialize_demo(&gbase, "groothandel-ritten").unwrap();
    assert!(
        g_analysis
            .findings
            .iter()
            .any(|f| f.kind == FindingKind::AfwijkingUitvoering)
    );

    let cal = evaluate_local_rosetta_calibration();
    assert!(cal.passed_all, "Rosetta gefaald: {:?}", cal.failed_ids);
    assert_eq!(
        rosetta_coordinates("Creditnota wegens foutieve factuurregel 2 ritten.").cell,
        "r-creditnota"
    );

    let _ = std::fs::remove_dir_all(&base);
    let _ = std::fs::remove_dir_all(&gbase);
}

#[test]
fn sport2_membrane_internal_revocation_blocks_export_ubl_xml_and_offline_reopen() {
    let base1 = temp_dir("mem1");
    let base2 = temp_dir("mem2");
    let (root1, _) = materialize_demo(&base1, "hovenier-achtertuin").unwrap();
    let (root2, _) = materialize_demo(&base2, "hovenier-achtertuin").unwrap();

    // Voeg in root2 een extra INTERNE calculatie-daad toe (marge gewijzigd) -> Membraan-bytes blijven BIT-IDENTIEK!
    root2
        .append_deed(DeedPayload {
            dossier_id: "hovenier-achtertuin".into(),
            author: "Piet Hoveniers (intern)".into(),
            author_seq: 9,
            membrane: MembraneClass::Intern,
            kind: DeedKind::Span {
                subject: "calculatie-v2".into(),
                quantity: Presence::Empty,
                condition: Some("inkoopprijs EUR 199,00, marge 79%".into()),
                revision: None,
            },
            span: None,
            relations: vec![],
            euro_span: None,
            parents: BTreeSet::new(),
        })
        .unwrap();

    // Verkrijg een echte VerifiedPayee via BankNotary (pub(crate) constructor + IBAN mod-97!)
    assert!(is_valid_iban("NL91ABNA0417164300"));
    assert!(!is_valid_iban("NL00ABNA0417164300"));
    let mut notary = BankNotary::new();
    notary
        .register_established_iban("piet-hoveniers", "NL91ABNA0417164300")
        .unwrap();
    let vop = VopAttestation::issue("Piet Hoveniers BV", "NL91ABNA0417164300", VopStatus::ExactMatch);
    let booking = BankBookingProof {
        bank_tx_id: "TX-2026-001".into(),
        payee_iban: "NL91ABNA0417164300".into(),
        amount: Cent::from_eur(4850).unwrap(),
        reference_token: "REF-HOV-001".into(),
    };
    let (payee, _) = notary
        .verify_and_settle("piet-hoveniers", "Piet Hoveniers BV", &vop, &booking)
        .unwrap();
    let euro = EuroSpan {
        amount: Cent::from_eur(4850).unwrap(),
        vat_basis_points: 2100,
    };

    let bytes1 = export_klasse1_bytes(
        &root1,
        "achtervak-grondwerk",
        1,
        "Bel Piet op 06-12345678.",
        "Waterschap Rivierenland",
        "Beplantingslijst en maten blijven van u.",
        Some(&payee),
        Some(&euro),
    )
    .unwrap();
    let bytes2 = export_klasse1_bytes(
        &root2,
        "achtervak-grondwerk",
        1,
        "Bel Piet op 06-12345678.",
        "Waterschap Rivierenland",
        "Beplantingslijst en maten blijven van u.",
        Some(&payee),
        Some(&euro),
    )
    .unwrap();
    assert_eq!(bytes1, bytes2);
    let txt = String::from_utf8(bytes1).unwrap();
    assert!(txt.contains("<Invoice xmlns=\"urn:oasis:names:specification:ubl:schema:xsd:Invoice-2\""));
    assert!(txt.contains("Ziet u een andere naam, betaal dan niet"));
    assert!(!txt.contains("640"));
    assert!(!txt.contains("79%"));

    // Optionele eurospan (None) werkt wettig zonder eurobedrag!
    let blad = Klasse1Blad::build_from_dossier(
        &root1,
        "achtervak-grondwerk",
        1,
        "Bel Piet",
        "Waterschap",
        "Open kennis blijft van iedereen.",
    )
    .unwrap();
    assert!(
        render_tweede_keer_strook(&blad, None, None)
            .unwrap()
            .contains("eurospan wettig leeg")
    );

    // Offline reactie met onbekende aanname of verkeerd dossier wordt GEWEIGERD (Gate 1 Opus #9 / Codex P1!)
    assert!(
        apply_offline_reopen_reply(
            &root1,
            &blad,
            blad.return_code(),
            "verzonnen aanname",
            "test"
        )
        .is_err()
    );
    let wrong_base = temp_dir("wrongdos");
    let (wrong_root, _) = materialize_demo(&wrong_base, "sluitend-dossier-rustig").unwrap();
    assert!(
        apply_offline_reopen_reply(
            &wrong_root,
            &blad,
            blad.return_code(),
            "achterste grens voorbij de appelboom is eenduidig",
            "cross-dossier aanval"
        )
        .is_err()
    );

    // Echte offline reactie: "Er staan twee appelbomen!" -> heropent UITSLUITEND achtervak-grondwerk!
    apply_offline_reopen_reply(
        &root1,
        &blad,
        blad.return_code(),
        "achterste grens voorbij de appelboom is eenduidig",
        "Er staan twee appelbomen: graafgrens wacht op piketten.",
    )
    .unwrap();
    let after = root1.reconstruct().unwrap();
    assert_eq!(
        after.work_parts["achtervak-grondwerk"].status,
        WorkPartStatus::Heropend
    );
    assert_eq!(
        after.work_parts["beukenhaag-levering"].status,
        WorkPartStatus::Afgerond
    );
    assert!(after.span_verification_errors.is_empty());

    // Gate 1 P0 fix: een INTERNE Herroep op het gedeelde mandaat blokkeert direct export van het blad!
    let open_id = blad.open_head_ids()[0];
    root2
        .append_deed(DeedPayload {
            dossier_id: "hovenier-achtertuin".into(),
            author: "Fam. Bakker".into(),
            author_seq: 99,
            membrane: MembraneClass::Intern,
            kind: DeedKind::Herroep {
                target_id: open_id,
                reason: "intern ingetrokken wegens ontbrekende vergunning".into(),
            },
            span: None,
            relations: vec![],
            euro_span: None,
            parents: [open_id].into_iter().collect(),
        })
        .unwrap();
    let revoked_export = Klasse1Blad::build_from_dossier(
        &root2,
        "achtervak-grondwerk",
        2,
        "Bel Piet",
        "Waterschap",
        "Open kennis",
    );
    assert!(revoked_export.is_err());

    let _ = std::fs::remove_dir_all(&base1);
    let _ = std::fs::remove_dir_all(&base2);
    let _ = std::fs::remove_dir_all(&wrong_base);
}

#[test]
fn sport3_causal_reclose_two_way_merge_triangulation_and_persisted_notary_restart() {
    let auth = Authorities::strict(["Bedrijf A", "Bedrijf B"]);

    // 1. Causale heropening gevolgd door geldige hersluiting (Gate 1 Opus #6 / Codex P1!)
    let open = Deed::seal(DeedPayload {
        dossier_id: "grens-1".into(),
        author: "Bedrijf A".into(),
        author_seq: 1,
        membrane: MembraneClass::Gedeeld,
        kind: DeedKind::Open {
            work_part: "montage".into(),
            scope: "Montage panelen".into(),
            exceptions: vec![],
            assumptions: vec!["plafond vrij".into()],
        },
        span: None,
        relations: vec![],
        euro_span: None,
        parents: BTreeSet::new(),
    })
    .unwrap();
    let reopen = Deed::seal(DeedPayload {
        dossier_id: "grens-1".into(),
        author: "Bedrijf B".into(),
        author_seq: 1,
        membrane: MembraneClass::Gedeeld,
        kind: DeedKind::Heropen {
            work_part: "montage".into(),
            affected_assumption: "plafond vrij".into(),
            verdict: substrate_core::deed::AssumptionVerdict::Weerlegd,
            summary: "Leiding in de weg".into(),
        },
        span: None,
        relations: vec![],
        euro_span: None,
        parents: [open.id].into_iter().collect(),
    })
    .unwrap();
    let wit = Deed::seal(DeedPayload {
        dossier_id: "grens-1".into(),
        author: "Bedrijf B".into(),
        author_seq: 2,
        membrane: MembraneClass::Gedeeld,
        kind: DeedKind::Getuig {
            work_part: "montage".into(),
            witness_role: WitnessRole::Uitvoering,
            summary: "Leiding omgelegd en panelen gemonteerd".into(),
        },
        span: None,
        relations: vec![],
        euro_span: None,
        parents: [reopen.id].into_iter().collect(),
    })
    .unwrap();
    let reclose = Deed::seal(DeedPayload {
        dossier_id: "grens-1".into(),
        author: "Bedrijf A".into(),
        author_seq: 2,
        membrane: MembraneClass::Gedeeld,
        kind: DeedKind::Sluit {
            work_part: "montage".into(),
            summary: "Heropend punt opgelost en afgerond".into(),
        },
        span: None,
        relations: vec![],
        euro_span: None,
        parents: [reopen.id, wit.id].into_iter().collect(),
    })
    .unwrap();

    // Onbevoegde derde mag Open NIET maken en mag open.id NIET herroepen!
    let unauthorized_revoke = Deed::seal(DeedPayload {
        dossier_id: "grens-1".into(),
        author: "Indringer X".into(),
        author_seq: 1,
        membrane: MembraneClass::Gedeeld,
        kind: DeedKind::Herroep {
            target_id: open.id,
            reason: "poging tot sabotage".into(),
        },
        span: None,
        relations: vec![],
        euro_span: None,
        parents: [open.id].into_iter().collect(),
    })
    .unwrap();

    let folded = fold_deeds(
        "grens-1",
        &[
            reclose.clone(),
            unauthorized_revoke,
            reopen.clone(),
            wit.clone(),
            open.clone(),
        ],
        &auth,
    );
    assert_eq!(folded["montage"].status, WorkPartStatus::Afgerond);

    // 2. Echte tweerichtings-`merge()` tussen twee onafhankelijk opgebouwde BoundaryDags (31 mrt vs 7 apr)
    let d_m31 = Deed::seal(DeedPayload {
        dossier_id: "grens-1".into(),
        author: "Bedrijf A".into(),
        author_seq: 10,
        membrane: MembraneClass::Gedeeld,
        kind: DeedKind::Span {
            subject: "leverdatum".into(),
            quantity: Presence::Value(QuantityInterval::Days(Interval::point(EpochDay(20260331)))),
            condition: None,
            revision: None,
        },
        span: None,
        relations: vec![],
        euro_span: None,
        parents: BTreeSet::new(),
    })
    .unwrap();
    let d_a7 = Deed::seal(DeedPayload {
        dossier_id: "grens-1".into(),
        author: "Bedrijf B".into(),
        author_seq: 10,
        membrane: MembraneClass::Gedeeld,
        kind: DeedKind::Span {
            subject: "leverdatum".into(),
            quantity: Presence::Value(QuantityInterval::Days(Interval::point(EpochDay(20260407)))),
            condition: None,
            revision: None,
        },
        span: None,
        relations: vec![],
        euro_span: None,
        parents: BTreeSet::new(),
    })
    .unwrap();

    let mut dag_a = BoundaryDag::new("grens-1");
    dag_a.insert(open.clone()).unwrap();
    dag_a.insert(d_m31.clone()).unwrap();

    let mut dag_b = BoundaryDag::new("grens-1");
    dag_b.insert(reopen).unwrap();
    dag_b.insert(d_a7).unwrap();

    // Interne daad en vreemd dossier worden op de grens geweigerd!
    let internal = Deed::seal(DeedPayload {
        dossier_id: "grens-1".into(),
        author: "Bedrijf A".into(),
        author_seq: 99,
        membrane: MembraneClass::Intern,
        kind: DeedKind::Span {
            subject: "marge".into(),
            quantity: Presence::Empty,
            condition: None,
            revision: None,
        },
        span: None,
        relations: vec![],
        euro_span: None,
        parents: BTreeSet::new(),
    })
    .unwrap();
    assert_eq!(dag_a.insert(internal), Err(BoundaryError::InternalDeedRefused));

    // Merge in beide richtingen -> identieke root, identieke fold, identieke gespiegelde onenigheid!
    let mut ab = dag_a.clone();
    ab.merge(&dag_b).unwrap();
    let mut ba = dag_b.clone();
    ba.merge(&dag_a).unwrap();
    assert_eq!(ab.root_hash(), ba.root_hash());
    assert_eq!(ab.fold(&auth), ba.fold(&auth));
    assert_eq!(ab.mirrored_disagreements(), ba.mirrored_disagreements());
    assert_eq!(ab.mirrored_disagreements().len(), 1);

    // Serde roundtrip van BoundaryDag via try_from
    let dag_json = serde_json::to_string(&ab).unwrap();
    let dag_rt: BoundaryDag = serde_json::from_str(&dag_json).unwrap();
    assert_eq!(dag_rt.root_hash(), ab.root_hash());

    // 3. Onafhankelijke triangulatie verhardt d_m31 in de grensrij (zelfde pen/doel wordt geweigerd!)
    let w1 = Witness {
        claim_target: d_m31.id,
        author: "Atelier B".into(),
        pen_origin: "key:atelier-b".into(),
        source_hash: ContentHash::of_bytes(b"pakbon-1"),
        is_quoted_copy: false,
    };
    let w_same_pen = Witness {
        claim_target: d_m31.id,
        author: "Collega B".into(),
        pen_origin: "key:atelier-b".into(),
        source_hash: ContentHash::of_bytes(b"pakbon-2"),
        is_quoted_copy: false,
    };
    let w_indep = Witness {
        claim_target: d_m31.id,
        author: "School C".into(),
        pen_origin: "key:school-c".into(),
        source_hash: ContentHash::of_bytes(b"ontvangst-school-c"),
        is_quoted_copy: false,
    };
    assert!(IndependentPair::try_new(w1.clone(), w_same_pen).is_err());
    let pair = IndependentPair::try_new(w1, w_indep).unwrap();
    ab.harden_with_triangulation(&pair).unwrap();
    assert!(ab.is_hardened(d_m31.id));

    // 4. BankNotary: onbekende partij geweigerd, duurzame opslag blokkeert replay NA HERSTART, echte IBAN-wissel!
    let ndir = temp_dir("notary");
    let state_path = ndir.join("notary.json");
    let mut notary = BankNotary::new();

    // Onbekende partij geweigerd!
    let vop_ok = VopAttestation::issue("Groothandel Oost BV", "NL91ABNA0417164300", VopStatus::ExactMatch);
    let booking_1 = BankBookingProof {
        bank_tx_id: "TX-100".into(),
        payee_iban: "NL91ABNA0417164300".into(),
        amount: Cent(159_000),
        reference_token: "REF-ONCE-001".into(),
    };
    assert!(notary.verify_and_settle("Groothandel Oost", "Groothandel Oost BV", &vop_ok, &booking_1).is_err());

    // Eenmalige registratie; tweede registratie overschrijft NIET
    notary
        .register_established_iban("Groothandel Oost", "NL91ABNA0417164300")
        .unwrap();
    assert!(
        notary
            .register_established_iban("Groothandel Oost", "NL20INGB0001234567")
            .is_err()
    );

    // Vervalste IBAN-wissel geblokkeerd
    let vop_evil = VopAttestation::issue("Groothandel Oost BV", "NL20INGB0001234567", VopStatus::ExactMatch);
    let booking_evil = BankBookingProof {
        bank_tx_id: "TX-EVIL".into(),
        payee_iban: "NL20INGB0001234567".into(),
        amount: Cent(159_000),
        reference_token: "REF-ONCE-001".into(),
    };
    assert!(notary.verify_and_settle("Groothandel Oost", "Groothandel Oost BV", &vop_evil, &booking_evil).is_err());

    // Echte betaling -> GROEN -> sla staat op -> herlaad na herstart -> replay GEBLOKKEERD!
    let (_, receipt) = notary
        .verify_and_settle("Groothandel Oost", "Groothandel Oost BV", &vop_ok, &booking_1)
        .unwrap();
    assert_eq!(receipt.amount, Cent(159_000));
    notary.save_state(&state_path).unwrap();

    let mut restarted = BankNotary::load_state(&state_path).unwrap();
    assert!(
        restarted
            .verify_and_settle("Groothandel Oost", "Groothandel Oost BV", &vop_ok, &booking_1)
            .is_err()
    );

    // Echte IBAN-wissel met geverifieerd vertrouwde-kanaal bewijs (fout geheim wordt geweigerd!)
    let secret = b"vertrouwd-kanaal-geheim-2026";
    let swap_auth = TrustedChannelSwapAuth::build(
        "Groothandel Oost",
        "NL91ABNA0417164300",
        "NL20INGB0001234567",
        secret,
    );
    assert!(restarted.authorize_iban_swap(&swap_auth, b"fout-geheim").is_err());
    restarted.authorize_iban_swap(&swap_auth, secret).unwrap();

    let booking_2 = BankBookingProof {
        bank_tx_id: "TX-101".into(),
        payee_iban: "NL20INGB0001234567".into(),
        amount: Cent(10_000),
        reference_token: "REF-ONCE-002".into(),
    };
    assert!(
        restarted
            .verify_and_settle("Groothandel Oost", "Groothandel Oost BV", &vop_evil, &booking_2)
            .is_ok()
    );

    // Salted commitment check
    let salt = [42u8; 32];
    let c = SaltedCommitment::commit("iban", b"NL91ABNA0417164300", &salt);
    assert!(c.verify("iban", b"NL91ABNA0417164300", &salt));
    assert!(!c.verify("iban", b"NL91ABNA0417164300", &[99u8; 32]));

    let _ = std::fs::remove_dir_all(&ndir);
}

#[allow(dead_code)]
fn _touch_membrane_err(_: MembraneError) {}
