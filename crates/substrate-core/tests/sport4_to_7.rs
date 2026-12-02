#![forbid(unsafe_code)]

use std::collections::BTreeMap;
use substrate_core::atlas::{AnchorCellDelta, AtlasError, SelectionDiagram, TidalAtlas};
use substrate_core::bodem::{
    AxisDirection, BodemError, CriterionCone, InvestigationVerdict, PartialOrder, PlatonischKompas,
    ReopenLedger, ReopenPetition,
};
use substrate_core::keten::{
    BoundaryPort, CapacityKey, CapacityRegistry, ChainError, ChainStep, Obligation, OpenPetriNet,
    PortKind, clear_debt_cycles,
};
use substrate_core::lattice::{Cent, EpochDay, Interval};
use substrate_core::stofwisseling::{
    CandidatePath, MetabolismError, OriginErasedHumus, RawPracticeCase, RecoveryReserve,
    compost_to_humus, conduct_free_energy,
};

#[test]
fn sport4_open_petri_net_zero_waste_atomic_options_recovery_and_cycle_clearing() {
    let win = Interval::try_new(EpochDay(20260401), EpochDay(20260405)).unwrap();

    // 1. Nul afval aan de rand: zowel onbestemde Reststroom-poort ALS ongedeclareerde step.residual_place geweigerd!
    let bad_net = OpenPetriNet {
        chain_id: "keten-bad".into(),
        ports: vec![BoundaryPort {
            place: "snijrest-doek".into(),
            kind: PortKind::Reststroom,
            material_type: "theaterdoek".into(),
            window: win,
            residual_destination: None,
        }],
        steps: vec![],
    };
    assert!(matches!(
        bad_net.validate_zero_boundary_waste(),
        Err(ChainError::UnroutedBoundaryWaste(_))
    ));

    let bad_step_net = OpenPetriNet {
        chain_id: "keten-bad-step".into(),
        ports: vec![],
        steps: vec![ChainStep {
            id: "s-leak".into(),
            actor: "Atelier B".into(),
            input_place: "in".into(),
            output_place: "uit".into(),
            residual_place: Some("stiekem-afval".into()),
            capacity: CapacityKey {
                provider: "Atelier B".into(),
                resource: "naaibank".into(),
                window: win,
            },
        }],
    };
    assert!(matches!(
        bad_step_net.validate_zero_boundary_waste(),
        Err(ChainError::UnroutedBoundaryWaste(p)) if p == "stiekem-afval"
    ));

    // 2. Geldig Open Petri Net (A -> B -> C met bestemde reststroom)
    let cap_a = CapacityKey {
        provider: "Theater A".into(),
        resource: "40m-doek".into(),
        window: win,
    };
    let cap_b = CapacityKey {
        provider: "Atelier B".into(),
        resource: "naaibank".into(),
        window: win,
    };
    let cap_c = CapacityKey {
        provider: "Monteur D".into(),
        resource: "montage-eetzaal".into(),
        window: win,
    };

    let net = OpenPetriNet {
        chain_id: "keten-eetzaal".into(),
        ports: vec![
            BoundaryPort {
                place: "doek-op-rol".into(),
                kind: PortKind::Invoer,
                material_type: "theaterdoek".into(),
                window: win,
                residual_destination: None,
            },
            BoundaryPort {
                place: "stille-eetzaal".into(),
                kind: PortKind::Uitvoer,
                material_type: "akoestische-panelen".into(),
                window: win,
                residual_destination: None,
            },
            BoundaryPort {
                place: "snijstroken".into(),
                kind: PortKind::Reststroom,
                material_type: "doekstrook".into(),
                window: win,
                residual_destination: Some("bewaar-op-school-voor-tweede-keer".into()),
            },
        ],
        steps: vec![
            ChainStep {
                id: "stap-1-uitgifte".into(),
                actor: "Theater A".into(),
                input_place: "doek-op-rol".into(),
                output_place: "doek-bij-atelier".into(),
                residual_place: None,
                capacity: cap_a.clone(),
            },
            ChainStep {
                id: "stap-2-naaien".into(),
                actor: "Atelier B".into(),
                input_place: "doek-bij-atelier".into(),
                output_place: "panelen-gereed".into(),
                residual_place: Some("snijstroken".into()),
                capacity: cap_b.clone(),
            },
            ChainStep {
                id: "stap-3-montage".into(),
                actor: "Monteur D".into(),
                input_place: "panelen-gereed".into(),
                output_place: "stille-eetzaal".into(),
                residual_place: None,
                capacity: cap_c.clone(),
            },
        ],
    };
    assert!(net.validate_zero_boundary_waste().is_ok());

    // 3. Trek één schakel VÓÓR binding terug -> NUL halve verplichtingen!
    let mut reg = CapacityRegistry::new();
    reg.reserve("tx-abort", cap_a.clone(), "Theater A").unwrap();
    reg.reserve("tx-abort", cap_b.clone(), "Atelier B").unwrap();
    assert!(matches!(
        reg.commit_atomic("tx-abort", &net),
        Err(ChainError::CommitMismatch(_))
    ));
    let released = reg.abort_before_commit("tx-abort");
    assert_eq!(released, 2);
    assert_eq!(reg.active_obligations_for_tx("tx-abort"), 0);
    // Afgebroken transactie mag nooit meer worden heropend door een vertraagde reservering!
    assert!(matches!(
        reg.reserve("tx-abort", cap_a.clone(), "Theater A"),
        Err(ChainError::TransactionAlreadyCommitted(_))
    ));

    // 4. Overlappend tijdvenster op dezelfde (provider, resource) wordt geblokkeerd (ook binnen dezelfde tx!)
    reg.reserve("tx-live", cap_a.clone(), "Theater A").unwrap();
    let overlapping_b = CapacityKey {
        provider: "Atelier B".into(),
        resource: "naaibank".into(),
        window: Interval::try_new(EpochDay(20260404), EpochDay(20260409)).unwrap(),
    };
    reg.reserve("tx-live", cap_b.clone(), "Atelier B").unwrap();
    assert!(matches!(
        reg.reserve("tx-rival", overlapping_b.clone(), "Atelier B"),
        Err(ChainError::CapacityAlreadyReserved(_, _))
    ));
    assert!(matches!(
        reg.reserve("tx-live", overlapping_b, "Atelier B"),
        Err(ChainError::CapacityAlreadyReserved(_, _))
    ));
    reg.reserve("tx-live", cap_c.clone(), "Monteur D").unwrap();

    // Idempotente binding voor exact hetzelfde net; extra reservering ná binding geweigerd!
    let cert1 = reg.commit_atomic("tx-live", &net).unwrap();
    let cert2 = reg.commit_atomic("tx-live", &net).unwrap();
    assert_eq!(cert1, cert2);
    assert!(matches!(
        reg.reserve("tx-live", cap_a, "Theater A"),
        Err(ChainError::TransactionAlreadyCommitted(_))
    ));

    // Enkelvoudige uitvoering per CommitCert via het register (tweede start geweigerd!)
    let mut exec = reg
        .start_execution(&cert1, &net, "doek-op-rol", 1)
        .unwrap();
    assert!(matches!(
        reg.start_execution(&cert1, &net, "doek-op-rol", 1),
        Err(ChainError::ExecutionAlreadyStarted(_))
    ));

    // Geldig vuren + uitval NA fysieke deellevering -> herstel bevriest verder vuren!
    exec.fire_step(&cert1, &net, "stap-1-uitgifte").unwrap();
    exec.fire_step(&cert1, &net, "stap-2-naaien").unwrap();
    let recovery = exec.fail_and_plan_recovery(&net, "stap-3-montage").unwrap();
    assert_eq!(recovery.material_locations.get("panelen-gereed"), Some(&1));
    assert_eq!(recovery.material_locations.get("snijstroken"), Some(&1));
    assert_eq!(recovery.responsible_actor, "Monteur D");
    assert_eq!(recovery.remaining_steps, vec!["stap-3-montage"]);
    assert!(matches!(
        exec.fire_step(&cert1, &net, "stap-3-montage"),
        Err(ChainError::StepNotEnabled(_))
    ));

    // 5. 3-partijen cyclusverrekening + negatieve/nul/zelf-verplichtingen geweigerd!
    assert!(matches!(
        clear_debt_cycles(&[Obligation {
            from: "A".into(),
            to: "B".into(),
            amount: Cent(-100),
        }]),
        Err(ChainError::InvalidObligation)
    ));
    assert!(matches!(
        clear_debt_cycles(&[Obligation {
            from: "A".into(),
            to: "A".into(),
            amount: Cent(100),
        }]),
        Err(ChainError::InvalidObligation)
    ));

    let obs = vec![
        Obligation {
            from: "Theater A".into(),
            to: "Atelier B".into(),
            amount: Cent(125_050),
        },
        Obligation {
            from: "Atelier B".into(),
            to: "School C".into(),
            amount: Cent(80_025),
        },
        Obligation {
            from: "School C".into(),
            to: "Theater A".into(),
            amount: Cent(95_000),
        },
    ];
    let cleared = clear_debt_cycles(&obs).unwrap();
    assert_eq!(cleared.total_cleared, Cent(80_025));
    assert_eq!(cleared.net_balances_before, cleared.net_balances_after);
    assert_eq!(cleared.residual_obligations.len(), 2);

    // 6. Dichte acyclische 25-knopen graaf voltooit in milliseconden (geen exponentiële DFS-DoS!)
    let mut dag_obs = Vec::new();
    for i in 0..25 {
        for j in (i + 1)..25 {
            dag_obs.push(Obligation {
                from: format!("N{i:02}"),
                to: format!("N{j:02}"),
                amount: Cent(100),
            });
        }
    }
    let dag_res = clear_debt_cycles(&dag_obs).unwrap();
    assert_eq!(dag_res.total_cleared, Cent::ZERO);
    assert_eq!(dag_res.net_balances_before, dag_res.net_balances_after);
}

#[test]
fn sport5_atlas_selection_diagram_mirror_test_k_anonymity_and_serde_guard() {
    // Overdrachtsclaim zonder lokale toets wordt zowel via Rust als via JSON geweigerd!
    assert!(matches!(
        SelectionDiagram::try_new("p1", "zand", "klei", vec!["bodem".into()], "   "),
        Err(AtlasError::MissingRequiredLocalTest)
    ));
    let forged_json = r#"{"pattern_id":"p","source_context":"a","target_context":"b","selection_nodes":[],"required_local_test":""}"#;
    assert!(serde_json::from_str::<SelectionDiagram>(forged_json).is_err());

    let diag_ab = SelectionDiagram::try_new(
        "infiltratie-wadi",
        "zandgrond",
        "kleigrond",
        vec!["doorlatendheid".into()],
        "Voer infiltratieproef op exacte graafdiepte uit.",
    )
    .unwrap();
    let diag_x = SelectionDiagram::try_new(
        "zeil-oog",
        "gordijnrail",
        "stormzeil",
        vec!["hoekbelasting".into()],
        "Test scheve trek op de uiterste aanslag.",
    )
    .unwrap();

    // Spiegel-proefsteen: Wereld 1 (A, B, X -> X trekt zich terug) vs Wereld 2 (X deed nooit mee)
    let mut world_with_withdrawal = TidalAtlas::new();
    world_with_withdrawal.submit_contribution(
        "Bedrijf A",
        AnchorCellDelta {
            rosetta_anchor_id: "r-meting".into(),
            positive_cases: 3,
            counterexamples: 1,
            diagram: Some(diag_ab.clone()),
        },
    );
    world_with_withdrawal.submit_contribution(
        "Bedrijf X",
        AnchorCellDelta {
            rosetta_anchor_id: "r-meting".into(),
            positive_cases: 7,
            counterexamples: 2,
            diagram: Some(diag_x),
        },
    );
    world_with_withdrawal.submit_contribution(
        "Bedrijf B",
        AnchorCellDelta {
            rosetta_anchor_id: "r-uitzondering".into(),
            positive_cases: 2,
            counterexamples: 0,
            diagram: None,
        },
    );
    assert!(world_with_withdrawal.withdraw_participant("Bedrijf X"));
    let s1 = world_with_withdrawal.publish_tide_snapshot().unwrap();

    let mut world_never_joined = TidalAtlas::new();
    world_never_joined.submit_contribution(
        "Bedrijf B",
        AnchorCellDelta {
            rosetta_anchor_id: "r-uitzondering".into(),
            positive_cases: 2,
            counterexamples: 0,
            diagram: None,
        },
    );
    world_never_joined.submit_contribution(
        "Bedrijf A",
        AnchorCellDelta {
            rosetta_anchor_id: "r-meting".into(),
            positive_cases: 3,
            counterexamples: 1,
            diagram: Some(diag_ab.clone()),
        },
    );
    let s2 = world_never_joined.publish_tide_snapshot().unwrap();
    assert_eq!(s1.canonical_bytes().unwrap(), s2.canonical_bytes().unwrap());
    assert_eq!(s1.snapshot_hash().unwrap(), s2.snapshot_hash().unwrap());

    // k-anonimiteitsdrempel (Grok Gate 2 #4): cel met maar 1 bijdrager wordt bij k=2 onderdrukt!
    let mut k_atlas = TidalAtlas::with_min_k_contributors(2);
    k_atlas.submit_contribution(
        "Bedrijf A",
        AnchorCellDelta {
            rosetta_anchor_id: "r-meting".into(),
            positive_cases: 4,
            counterexamples: 1,
            diagram: Some(diag_ab),
        },
    );
    assert!(k_atlas.publish_tide_snapshot().unwrap().cells.is_empty());
    k_atlas.submit_contribution(
        "Bedrijf B",
        AnchorCellDelta {
            rosetta_anchor_id: "r-meting".into(),
            positive_cases: 2,
            counterexamples: 0,
            diagram: None,
        },
    );
    let snap = k_atlas.advance_tide().unwrap();
    assert_eq!(snap.tide_epoch, 1);
    assert_eq!(snap.cells["r-meting"].positive_cases, 6);

    // Overflow geeft harde fout i.p.v. stille clamping!
    let mut ov = TidalAtlas::new();
    ov.submit_contribution(
        "A",
        AnchorCellDelta {
            rosetta_anchor_id: "r".into(),
            positive_cases: u64::MAX,
            counterexamples: 0,
            diagram: None,
        },
    );
    ov.submit_contribution(
        "B",
        AnchorCellDelta {
            rosetta_anchor_id: "r".into(),
            positive_cases: 1,
            counterexamples: 0,
            diagram: None,
        },
    );
    assert!(matches!(ov.publish_tide_snapshot(), Err(AtlasError::Overflow)));
}

#[test]
fn sport6_free_energy_lila_hard_bounds_reserve_and_origin_erased_humus() {
    let paths = vec![
        CandidatePath {
            id: "illegaal-goedkoop".into(),
            hard_admissible: false,
            energy_cost: 1,
            novelty_entropy: 999,
        },
        CandidatePath {
            id: "standaard-leverancier".into(),
            hard_admissible: true,
            energy_cost: 10,
            novelty_entropy: 2,
        },
        CandidatePath {
            id: "lila-theaterdoek-eetzaal".into(),
            hard_admissible: true,
            energy_cost: 12,
            novelty_entropy: 25,
        },
    ];

    let cold = conduct_free_energy(&paths, 0).unwrap();
    assert_eq!(cold.len(), 2);
    assert_eq!(cold[0].path_id, "standaard-leverancier");

    let warm = conduct_free_energy(&paths, 25).unwrap();
    assert_eq!(warm[0].path_id, "lila-theaterdoek-eetzaal");

    // Herstelreserve weigert negatieve bedragen en te hoge basispunten (Gate 2 P0 #4!)
    let mut reserve = RecoveryReserve::new("kring-rivierenland");
    assert!(matches!(
        reserve.contribute_on_surplus(Cent(-500), 500),
        Err(MetabolismError::InvalidAmount)
    ));
    assert!(matches!(
        reserve.contribute_on_surplus(Cent(1_000), 10_001),
        Err(MetabolismError::InvalidAmount)
    ));
    let c = reserve.contribute_on_surplus(Cent(1_000_000), 500).unwrap();
    assert_eq!(c, Cent(50_000));
    assert!(matches!(
        reserve.absorb_failure(Cent(-100)),
        Err(MetabolismError::InvalidAmount)
    ));
    assert_eq!(reserve.absorb_failure(Cent(35_000)).unwrap(), Cent(35_000));
    assert_eq!(reserve.balance(), Cent(15_000));
    assert!(reserve.absorb_failure(Cent(20_000)).is_err());

    // Koolstofpomp: composteren levert identieke humus, maar weigert bedrijfsnaam/datum-lek!
    let raw_a = RawPracticeCase {
        company_name: "Zeilmakerij Noord BV".into(),
        internal_price_cents: Cent(123_456),
        date_iso: "2026-11-01".into(),
        physical_mechanism: "Vlak band in kantelend oog bij aanslag".into(),
        failure_mode: "Scheve trek scheurt zelfkant uit".into(),
        local_verification_test: "Test scheve trek op de uiterste stand".into(),
    };
    let raw_b = RawPracticeCase {
        company_name: "School De Linden".into(),
        internal_price_cents: Cent(0),
        date_iso: "2027-01-19".into(),
        physical_mechanism: "Vlak band in kantelend oog bij aanslag".into(),
        failure_mode: "Scheve trek scheurt zelfkant uit".into(),
        local_verification_test: "Test scheve trek op de uiterste stand".into(),
    };
    let ha = compost_to_humus(&raw_a).unwrap();
    let hb = compost_to_humus(&raw_b).unwrap();
    assert_eq!(ha, hb);

    let leaky = RawPracticeCase {
        company_name: "Zeilmakerij Noord".into(),
        internal_price_cents: Cent(100),
        date_iso: "2026-11-01".into(),
        physical_mechanism: "Gemeten bij Zeilmakerij Noord".into(),
        failure_mode: "Scheurt".into(),
        local_verification_test: "Trek".into(),
    };
    assert!(matches!(
        compost_to_humus(&leaky),
        Err(MetabolismError::OriginLeakInHumus)
    ));
    // Vervalste humus-JSON met verkeerde hash wordt door try_from geweigerd!
    let forged_humus = r#"{"physical_mechanism":"x","failure_mode":"y","local_verification_test":"z","humus_hash":"0000000000000000000000000000000000000000000000000000000000000000"}"#;
    assert!(serde_json::from_str::<OriginErasedHumus>(forged_humus).is_err());
}

#[test]
fn sport7_platonic_compass_anti_sybil_incomparability_and_right_to_reopen() {
    let mut kompas = PlatonischKompas::from_initial_cone(CriterionCone {
        genealogy_id: "bodem-ecologie".into(),
        axes: [
            ("bodemgezondheid".into(), AxisDirection::HigherIsBetter),
            ("schade_derden".into(), AxisDirection::LowerIsBetter),
        ]
        .into_iter()
        .collect(),
    })
    .unwrap();

    // 1. 100 Sybil-stemmen kunnen het kompas NIET draaien (ook niet via hoofdletters of advance_generation!)
    for _ in 0..100 {
        let attack = CriterionCone {
            genealogy_id: "sybil-fabriek".into(),
            axes: [("SCHADE_DERDEN".into(), AxisDirection::HigherIsBetter)]
                .into_iter()
                .collect(),
        };
        assert!(matches!(
            kompas.doorsnede(attack),
            Err(BodemError::ConflictingDirection { .. })
        ));
    }
    assert!(matches!(
        kompas.advance_generation(Some((
            "schade_derden".into(),
            AxisDirection::HigherIsBetter
        ))),
        Err(BodemError::ConflictingDirection { .. })
    ));
    assert_eq!(kompas.independent_count(), 1);

    // 2. Krimpen door nieuw onafhankelijk criterium werkt wel; Sybil-kopieën tellen maar 1x
    for _ in 0..50 {
        kompas
            .doorsnede(CriterionCone {
                genealogy_id: "vakmanschap-gilde".into(),
                axes: [("herstelbaarheid".into(), AxisDirection::HigherIsBetter)]
                    .into_iter()
                    .collect(),
            })
            .unwrap();
    }
    assert_eq!(kompas.independent_count(), 2);

    // 3. Ontbrekende as mag NOOIT winnen op LowerIsBetter (Gate 2 P0 #6!)
    let complete: BTreeMap<String, i64> = [
        ("bodemgezondheid".into(), 90),
        ("schade_derden".into(), 20),
        ("herstelbaarheid".into(), 50),
    ]
    .into_iter()
    .collect();
    let hiding_damage: BTreeMap<String, i64> = [
        ("bodemgezondheid".into(), 90),
        ("herstelbaarheid".into(), 50),
    ]
    .into_iter()
    .collect();
    assert_eq!(
        kompas.compare(&hiding_damage, &complete),
        PartialOrder::Incomparable
    );

    // 4. Braakveld blokkeert direct optimaliseren én wordt genegeerd in compare()
    kompas.mark_fallow("klanttevredenheid_enquete").unwrap();
    assert!(matches!(
        kompas.assert_not_fallow("KLANTTEVREDENHEID_ENQUETE"),
        Err(BodemError::FallowAxisBlocked(_))
    ));

    // 5. Recht op Heropening jaren later na vertrek van de maker
    let mut reserve = RecoveryReserve::new("waterbekken-oost");
    reserve.contribute_on_surplus(Cent(2_000_000), 1_000).unwrap();
    let mut atlas = TidalAtlas::new();
    let mut ledger = ReopenLedger::new();

    // Belangenconflict: maker mag niet financieren én indiener mag zichzelf niet bevestigen!
    let biased = ReopenPetition {
        petition_id: "PET-1".into(),
        old_return_code: "SUB-OLD2026-R1".into(),
        claimant_community: "Buurtschap Benedenstrooms".into(),
        maker_departed: true,
        imminent_harm_protection_cost: Cent(50_000),
        investigation_funder: "Oorspronkelijke Sluisbouwer BV".into(),
        original_maker: "Oorspronkelijke Sluisbouwer BV".into(),
    };
    let independent_verdict = InvestigationVerdict {
        investigator: "Onafhankelijke Waterraad".into(),
        causal_link_confirmed: true,
        new_atlas_pattern: None,
    };
    assert!(matches!(
        ledger.execute_right_to_reopen(
            &biased,
            &independent_verdict,
            &mut reserve,
            &mut atlas,
            &kompas,
            None,
        ),
        Err(BodemError::ConflictOfInterestFunding)
    ));

    let sluis_diag = SelectionDiagram::try_new(
        "sluis-piek-benedenstrooms",
        "bovenstrooms-ontwerp",
        "benedenstrooms-buurtschap",
        vec!["sluisstand".into()],
        "Meet waterpiek benedenstrooms bij gesloten sluis.",
    )
    .unwrap();
    let valid_petition = ReopenPetition {
        petition_id: "PET-2".into(),
        old_return_code: "SUB-OLD2026-R1".into(),
        claimant_community: "Buurtschap Benedenstrooms".into(),
        maker_departed: true,
        imminent_harm_protection_cost: Cent(50_000),
        investigation_funder: "Onafhankelijk Kringfonds Rivierenland".into(),
        original_maker: "Oorspronkelijke Sluisbouwer BV".into(),
    };
    let self_verdict = InvestigationVerdict {
        investigator: "Buurtschap Benedenstrooms".into(),
        causal_link_confirmed: true,
        new_atlas_pattern: Some(sluis_diag.clone()),
    };
    assert!(matches!(
        ledger.execute_right_to_reopen(
            &valid_petition,
            &self_verdict,
            &mut reserve,
            &mut atlas,
            &kompas,
            None,
        ),
        Err(BodemError::ConflictOfInterestFunding)
    ));

    let valid_verdict = InvestigationVerdict {
        investigator: "Onafhankelijke Waterraad".into(),
        causal_link_confirmed: true,
        new_atlas_pattern: Some(sluis_diag),
    };
    let (outcome, next_kompas) = ledger
        .execute_right_to_reopen(
            &valid_petition,
            &valid_verdict,
            &mut reserve,
            &mut atlas,
            &kompas,
            Some(("waterpiek_benedenstrooms".into(), AxisDirection::LowerIsBetter)),
        )
        .unwrap();

    assert_eq!(outcome.temporary_protection_granted, Cent(50_000));
    assert_eq!(outcome.reserve_shortfall, Cent::ZERO);
    assert!(outcome.independent_investigation_funded);
    assert!(outcome.atlas_updated);
    assert_eq!(outcome.compass_generation, 2);
    assert_eq!(kompas.generation(), 1);
    assert_eq!(next_kompas.generation(), 2);
    assert!(
        next_kompas
            .active_axes()
            .contains_key("waterpiek_benedenstrooms")
    );

    // Bevestigd heropenings-tegenvoorbeeld kan NOOIT via withdraw_participant worden gewist!
    atlas.withdraw_participant("reopen-verified");
    assert_eq!(
        atlas
            .publish_tide_snapshot()
            .unwrap()
            .selection_diagrams
            .len(),
        1
    );

    // Replay van dezelfde petitie wordt geweigerd!
    assert!(matches!(
        ledger.execute_right_to_reopen(
            &valid_petition,
            &valid_verdict,
            &mut reserve,
            &mut atlas,
            &kompas,
            None,
        ),
        Err(BodemError::DuplicatePetition)
    ));

    // Lage reserve mag het Recht op Heropening NOOIT blokkeren: keert saldo uit en meldt shortfall!
    let low_cash_pet = ReopenPetition {
        petition_id: "PET-LOW-CASH".into(),
        old_return_code: "SUB-OLD2026-R2".into(),
        claimant_community: "Polder Zuid".into(),
        maker_departed: true,
        imminent_harm_protection_cost: Cent(500_000),
        investigation_funder: "Onafhankelijk Kringfonds Rivierenland".into(),
        original_maker: "Oude Bouwer".into(),
    };
    let (low_out, _) = ledger
        .execute_right_to_reopen(
            &low_cash_pet,
            &valid_verdict,
            &mut reserve,
            &mut atlas,
            &next_kompas,
            None,
        )
        .unwrap();
    assert_eq!(low_out.temporary_protection_granted, Cent(150_000));
    assert_eq!(low_out.reserve_shortfall, Cent(350_000));
    assert_eq!(reserve.balance(), Cent::ZERO);
}

/// Bewijs van "Nul Wegwerpwerk" over de hele ladder + echte onvoorbereide klusmap:
/// 1. Plain user folder zonder `Stukken/` wordt gelezen (en lege map is NOOIT vals-rustig).
/// 2. Sport 1 -> Sport 2 Overdrachtsblad + retourcode -> offline heropening blokkeert stil herdrukken!
/// 3. Dezelfde retourcode opent Sport 7 (tweefasig: eerst bescherming, daarna onafhankelijk oordeel -> Atlas + Kompas gen 2).
/// 4. Sport 6 composteert het geleerde mechanisme tot herkomstloze humus -> Sport 1 werkbank vindt hem terug in een nieuw dossier!
#[test]
fn end_to_end_zero_throwaway_chain_and_plain_folder_honesty() {
    use substrate_core::books::DossierRoot;
    use substrate_core::demos::materialize_demo;
    use substrate_core::membraan::{Klasse1Blad, MembraneError, apply_offline_reopen_reply};
    use substrate_core::werkbank::{analyze_dossier, analyze_dossier_with_humus};

    let base = std::env::temp_dir().join(format!(
        "substrate-e2e-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let raw_empty = base.join("lege-map");
    std::fs::create_dir_all(&raw_empty).unwrap();
    let empty_res = analyze_dossier(&DossierRoot::new(&raw_empty, "leeg"), "").unwrap();
    assert!(!empty_res.calm);
    assert!(empty_res.scanned_files.is_empty());

    // Onvoorbereide klusmap met losse .txt-bestanden op het hoogste niveau (GEEN Stukken/-map!)
    let raw_klus = base.join("echte-klusmap");
    std::fs::create_dir_all(&raw_klus).unwrap();
    std::fs::write(
        raw_klus.join("mail_monteur.txt"),
        "De asdiameter voor pomp P17 is 42 mm volgens tekening A3.\n",
    )
    .unwrap();
    std::fs::write(
        raw_klus.join("order_kantoor.txt"),
        "Asdiameter pomp P17 staat op 40 mm. Revisie B vervalt niet.\n",
    )
    .unwrap();
    let raw_analysis = analyze_dossier(&DossierRoot::new(&raw_klus, "klus"), "42 mm").unwrap();
    assert_eq!(raw_analysis.scanned_files.len(), 2);
    assert!(!raw_analysis.calm);
    // "Revisie B vervalt niet" mag GEEN bevestigde revisievervanging opleveren!
    assert!(
        raw_analysis
            .findings
            .iter()
            .all(|f| f.kind != substrate_core::werkbank::FindingKind::RevisieVervanging)
    );
    // Geen ongewenste mutatie van een vreemde gebruikersmap!
    assert!(!raw_klus.join("Stukken").exists());

    // Volledige keten: Sport 1/2 hovenier-achtertuin -> Klasse1Blad -> heropening -> heruitgifte geblokkeerd!
    let demo_dir = base.join("demo-hov");
    let (root, _) = materialize_demo(&demo_dir, "hovenier-achtertuin").unwrap();
    let blad = Klasse1Blad::build_from_dossier(
        &root,
        "achtervak-grondwerk",
        1,
        "Bel Piet",
        "Waterschap",
        "Open kennis blijft van u.",
    )
    .unwrap();
    let return_code = blad.return_code().to_string();

    let first_assumption = blad.open_assumptions()[0].clone();
    apply_offline_reopen_reply(
        &root,
        &blad,
        &return_code,
        &first_assumption,
        "Er staan twee appelbomen in het graafvlak!",
    )
    .unwrap();
    // Heropend werkdeel mag NIET opnieuw als actieve afspraak worden afgedrukt (Codex Gate 2 P0!)
    let reprint_err = Klasse1Blad::build_from_dossier(
        &root,
        "achtervak-grondwerk",
        2,
        "Bel Piet",
        "Waterschap",
        "Open kennis blijft van u.",
    )
    .unwrap_err();
    assert!(reprint_err
        .downcast_ref::<MembraneError>()
        .is_some_and(|e| matches!(e, MembraneError::WorkPartNotExecutable(_))));

    // Sport 7: Tweefasige heropening met hetzelfde retourkenmerk -> bescherming vóór oordeel -> Atlas + Kompas
    let kompas = PlatonischKompas::from_initial_cone(CriterionCone {
        genealogy_id: "bodem-ecologie".into(),
        axes: [("bodem".into(), AxisDirection::HigherIsBetter)]
            .into_iter()
            .collect(),
    })
    .unwrap();
    let mut reserve = RecoveryReserve::new("rivierenland");
    reserve.contribute_on_surplus(Cent(1_000_000), 1_000).unwrap();
    let mut atlas = TidalAtlas::with_min_k_contributors(2);
    // Eén vrijwillige deelnemer onder k=2 op dezelfde ankercel mag NIET lekken door de heropening!
    atlas.submit_contribution(
        "Klein Bedrijf Z",
        AnchorCellDelta {
            rosetta_anchor_id: "r-herstel".into(),
            positive_cases: 99,
            counterexamples: 0,
            diagram: None,
        },
    );
    let mut ledger = ReopenLedger::new();
    let pet = ReopenPetition {
        petition_id: "PET-E2E-1".into(),
        old_return_code: return_code,
        claimant_community: "Buurtschap".into(),
        maker_departed: true,
        imminent_harm_protection_cost: Cent(25_000),
        investigation_funder: "Onafhankelijk Kringfonds".into(),
        original_maker: "Hovenier BV".into(),
    };
    let (granted, _) = ledger.grant_immediate_protection(&pet, &mut reserve).unwrap();
    assert_eq!(granted, Cent(25_000));
    let diag = SelectionDiagram::try_new(
        "wortelzone-appelboom",
        "open-graafvak",
        "bestaande-boomgaard",
        vec!["wortelzone".into()],
        "Loop graafvak fysiek rond op stam- en wortelgrenzen vóór de eerste schep.",
    )
    .unwrap();
    let verdict = InvestigationVerdict {
        investigator: "Onafhankelijke Groenraad".into(),
        causal_link_confirmed: true,
        new_atlas_pattern: Some(diag),
    };
    let (out, next_kompas) = ledger
        .finalize_investigation(
            &pet,
            &verdict,
            &mut atlas,
            &kompas,
            Some(("wortelschade".into(), AxisDirection::LowerIsBetter)),
        )
        .unwrap();
    assert!(out.atlas_updated);
    assert_eq!(next_kompas.generation(), 2);
    let snap = atlas.publish_tide_snapshot().unwrap();
    // De 99 vrijwillige cases van "Klein Bedrijf Z" (< k=2) blijven STRIKT onderdrukt; alleen het heropenings-tegenvoorbeeld (1) verschijnt!
    assert_eq!(snap.cells["r-herstel"].positive_cases, 0);
    assert_eq!(snap.cells["r-herstel"].counterexamples, 1);

    // Sport 6 -> Sport 1: Composteerde humus bereikt een nieuwe werkbank zonder herkomst!
    let humus = compost_to_humus(&RawPracticeCase {
        company_name: "Hovenier BV".into(),
        internal_price_cents: Cent(250_000),
        date_iso: "2026-12-02".into(),
        physical_mechanism: "Bestaande appelbomen en wortelzone in het graafvlak blokkeren machinaal afgraven".into(),
        failure_mode: "Wortelschade door ontbrekende voorronde op het terrein".into(),
        local_verification_test: "Controleer het graafvlak fysiek op bomen vóór graafwerk".into(),
    })
    .unwrap();
    let nieuw_dossier = base.join("nieuwe-tuin");
    std::fs::create_dir_all(&nieuw_dossier).unwrap();
    std::fs::write(
        nieuw_dossier.join("aanvraag.txt"),
        "Machinaal afgraven graafvlak bij bestaande appelbomen en wortelzone.\n",
    )
    .unwrap();
    let nieuw_res = analyze_dossier_with_humus(
        &DossierRoot::new(&nieuw_dossier, "nieuw"),
        "",
        std::slice::from_ref(&humus),
    )
    .unwrap();
    assert_eq!(nieuw_res.extra_humus_matches, vec![humus]);

    let _ = std::fs::remove_dir_all(&base);
}
