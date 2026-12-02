#![forbid(unsafe_code)]

use axum::extract::{Path as AxumPath, Query};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse};
use axum::routing::get;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use substrate_core::atlas::{AnchorCellDelta, SelectionDiagram, TidalAtlas};
use substrate_core::bodem::{
    AxisDirection, BodemError, CriterionCone, InvestigationVerdict, PartialOrder, PlatonischKompas,
    ReopenLedger, ReopenPetition,
};
use substrate_core::books::DossierRoot;
use substrate_core::deed::{Authorities, Deed, DeedKind, DeedPayload, MembraneClass};
use substrate_core::demos::{list_demos, materialize_demo};
use substrate_core::grensrij::{
    BankBookingProof, BankNotary, BoundaryDag, BoundaryError, VopAttestation, VopStatus,
};
use substrate_core::keten::{
    BoundaryPort, CapacityKey, CapacityRegistry, ChainError, ChainStep, Obligation, OpenPetriNet,
    PortKind, clear_debt_cycles,
};
use substrate_core::lattice::{Cent, EpochDay, Interval, Presence, QuantityInterval};
use substrate_core::membraan::Klasse1Blad;
use substrate_core::rosetta::evaluate_local_rosetta_calibration;
use substrate_core::stofwisseling::{
    CandidatePath, MetabolismError, RawPracticeCase, RecoveryReserve, compost_to_humus,
    conduct_free_energy,
};
use substrate_core::werkbank::analyze_dossier;

const EMBEDDED_UI_HTML: &str = include_str!("ui.html");

#[derive(Debug, Serialize)]
struct LadderCheck {
    sport: String,
    passed: bool,
    summary: String,
}

#[derive(Debug, Serialize)]
struct VerifyAllReport {
    all_passed: bool,
    checks: Vec<LadderCheck>,
}

/// RAII-bewaker voor tijdelijke mappen zodat foutpaden (`?`) nooit schijfruimte lekken (Gate 2 P1 #8).
struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn create(tag: &str) -> Result<Self, std::io::Error> {
        let dir = std::env::temp_dir().join(format!(
            "substrate-cli-{tag}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir)?;
        Ok(Self { path: dir })
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

/// Voert de volledige 7-sporten binaire bewijsbank live uit (inclusief negatieve tegentests).
fn run_verify_all() -> VerifyAllReport {
    let mut checks = Vec::new();

    // Sport 1: Werkbank + verwijderproef + Rosetta
    let s1 = (|| -> Result<String, String> {
        let tmp = TempDirGuard::create("v1").map_err(|e| e.to_string())?;
        let (root, analysis) =
            materialize_demo(tmp.path(), "pomp-p17-revisie").map_err(|e| e.to_string())?;
        root.clear_cache().map_err(|e| e.to_string())?;
        let manifest = root.verify_manifest().map_err(|e| e.to_string())?;
        let cal = evaluate_local_rosetta_calibration();
        if !manifest.valid || !cal.passed_all || analysis.findings.is_empty() {
            return Err("Sport 1 faalproef gezakt".into());
        }
        Ok(format!(
            "{} vondsten met bronspannes, manifest geldig ({} bestanden), Rosetta 4/4",
            analysis.findings.len(),
            manifest.checked_files
        ))
    })();
    checks.push(match s1 {
        Ok(msg) => LadderCheck {
            sport: "Sport 1: Stille Werkbank & Drie Boeken".into(),
            passed: true,
            summary: msg,
        },
        Err(msg) => LadderCheck {
            sport: "Sport 1: Stille Werkbank & Drie Boeken".into(),
            passed: false,
            summary: msg,
        },
    });

    // Sport 2: Membraan klasse 1 nul-lek + overdrachtsblad
    let s2 = (|| -> Result<String, String> {
        let tmp = TempDirGuard::create("v2").map_err(|e| e.to_string())?;
        let (root, _) =
            materialize_demo(tmp.path(), "hovenier-achtertuin").map_err(|e| e.to_string())?;
        let blad = Klasse1Blad::build_from_dossier(
            &root,
            "achtervak-grondwerk",
            1,
            "Bel Piet",
            "Waterschap",
            "Open kennis blijft van u.",
        )
        .map_err(|e| e.to_string())?;
        let txt = blad.render_overdrachtsblad_txt();
        if txt.contains("640") || txt.contains("28%") {
            return Err("interne marge gelekt op overdrachtsblad".into());
        }
        Ok(format!(
            "Overdrachtsblad {} gegenereerd met nul gelekte marges/prijzen",
            blad.return_code()
        ))
    })();
    checks.push(match s2 {
        Ok(msg) => LadderCheck {
            sport: "Sport 2: Zelfstandig Werkstuk & Membraan".into(),
            passed: true,
            summary: msg,
        },
        Err(msg) => LadderCheck {
            sport: "Sport 2: Zelfstandig Werkstuk & Membraan".into(),
            passed: false,
            summary: msg,
        },
    });

    // Sport 3: Merkle-DAG tweerichtings-merge + BankNotaris IBAN-blokkade (exacte foutvariant!)
    let s3 = (|| -> Result<String, String> {
        let mut dag_a = BoundaryDag::new("v3");
        let mut dag_b = BoundaryDag::new("v3");
        let d1 = Deed::seal(DeedPayload {
            dossier_id: "v3".into(),
            author: "A".into(),
            author_seq: 1,
            membrane: MembraneClass::Gedeeld,
            kind: DeedKind::Span {
                subject: "leverdatum".into(),
                quantity: Presence::Value(QuantityInterval::Days(Interval::point(EpochDay(
                    20260331,
                )))),
                condition: None,
                revision: None,
            },
            span: None,
            relations: vec![],
            euro_span: None,
            parents: Default::default(),
        })
        .map_err(|e| e.to_string())?;
        let d2 = Deed::seal(DeedPayload {
            dossier_id: "v3".into(),
            author: "B".into(),
            author_seq: 1,
            membrane: MembraneClass::Gedeeld,
            kind: DeedKind::Span {
                subject: "leverdatum".into(),
                quantity: Presence::Value(QuantityInterval::Days(Interval::point(EpochDay(
                    20260407,
                )))),
                condition: None,
                revision: None,
            },
            span: None,
            relations: vec![],
            euro_span: None,
            parents: Default::default(),
        })
        .map_err(|e| e.to_string())?;
        dag_a.insert(d1).map_err(|e| e.to_string())?;
        dag_b.insert(d2).map_err(|e| e.to_string())?;
        let mut ab = dag_a.clone();
        ab.merge(&dag_b).map_err(|e| e.to_string())?;
        let mut ba = dag_b;
        ba.merge(&dag_a).map_err(|e| e.to_string())?;
        let mut notary = BankNotary::new();
        notary
            .register_established_iban("leverancier", "NL91ABNA0417164300")
            .map_err(|e| e.to_string())?;
        let vop_bad = VopAttestation::issue(
            "Leverancier BV",
            "NL20INGB0001234567",
            VopStatus::ExactMatch,
        );
        let bk_bad = BankBookingProof {
            bank_tx_id: "TX-1".into(),
            payee_iban: "NL20INGB0001234567".into(),
            amount: Cent(10_000),
            reference_token: "TOK-1".into(),
        };
        let fraud_blocked = matches!(
            notary.verify_and_settle("leverancier", "Leverancier BV", &vop_bad, &bk_bad),
            Err(BoundaryError::NotaryBlocked(_))
        );
        if ab.root_hash() != ba.root_hash() || ab.mirrored_disagreements().len() != 1 || !fraud_blocked
        {
            return Err("Merkle-merge of IBAN-blokkade gezakt".into());
        }
        let _ = ab.fold(&Authorities::local_permissive());
        Ok("Commutatieve merge identiek, gespiegelde onenigheid gelijk, vervalste IBAN-wissel geblokkeerd".into())
    })();
    checks.push(match s3 {
        Ok(msg) => LadderCheck {
            sport: "Sport 3: Grensrij & Bank-Notaris".into(),
            passed: true,
            summary: msg,
        },
        Err(msg) => LadderCheck {
            sport: "Sport 3: Grensrij & Bank-Notaris".into(),
            passed: false,
            summary: msg,
        },
    });

    // Sport 4: Open Petri Net (reserve/abort/overlap/commit/fire) + 3-partijen cyclusverrekening
    let s4 = (|| -> Result<String, String> {
        let w1 = Interval::try_new(EpochDay(20260401), EpochDay(20260405))
            .map_err(|e| e.to_string())?;
        let w_overlap = Interval::try_new(EpochDay(20260404), EpochDay(20260408))
            .map_err(|e| e.to_string())?;
        let cap_a = CapacityKey {
            provider: "Theater A".into(),
            resource: "doek".into(),
            window: w1,
        };
        let cap_b = CapacityKey {
            provider: "Atelier B".into(),
            resource: "naaibank".into(),
            window: w1,
        };
        let net = OpenPetriNet {
            chain_id: "keten-v4".into(),
            ports: vec![
                BoundaryPort {
                    place: "rol".into(),
                    kind: PortKind::Invoer,
                    material_type: "doek".into(),
                    window: w1,
                    residual_destination: None,
                },
                BoundaryPort {
                    place: "zaal".into(),
                    kind: PortKind::Uitvoer,
                    material_type: "paneel".into(),
                    window: w1,
                    residual_destination: None,
                },
                BoundaryPort {
                    place: "rest".into(),
                    kind: PortKind::Reststroom,
                    material_type: "strook".into(),
                    window: w1,
                    residual_destination: Some("school-depot".into()),
                },
            ],
            steps: vec![
                ChainStep {
                    id: "s1".into(),
                    actor: "Theater A".into(),
                    input_place: "rol".into(),
                    output_place: "atelier".into(),
                    residual_place: None,
                    capacity: cap_a.clone(),
                },
                ChainStep {
                    id: "s2".into(),
                    actor: "Atelier B".into(),
                    input_place: "atelier".into(),
                    output_place: "zaal".into(),
                    residual_place: Some("rest".into()),
                    capacity: cap_b.clone(),
                },
            ],
        };
        let mut reg = CapacityRegistry::new();
        reg.reserve("tx-1", cap_a.clone(), "Theater A")
            .map_err(|e| e.to_string())?;
        let overlap_blocked = matches!(
            reg.reserve(
                "tx-rival",
                CapacityKey {
                    provider: "Theater A".into(),
                    resource: "doek".into(),
                    window: w_overlap,
                },
                "Theater A",
            ),
            Err(ChainError::CapacityAlreadyReserved(_, _))
        );
        let partial_blocked = matches!(
            reg.commit_atomic("tx-1", &net),
            Err(ChainError::CommitMismatch(_))
        );
        reg.reserve("tx-1", cap_b, "Atelier B")
            .map_err(|e| e.to_string())?;
        let cert = reg.commit_atomic("tx-1", &net).map_err(|e| e.to_string())?;
        let mut exec = reg
            .start_execution(&cert, &net, "rol", 1)
            .map_err(|e| e.to_string())?;
        exec.fire_step(&cert, &net, "s1")
            .map_err(|e| e.to_string())?;
        exec.fire_step(&cert, &net, "s2")
            .map_err(|e| e.to_string())?;

        let res = clear_debt_cycles(&[
            Obligation {
                from: "A".into(),
                to: "B".into(),
                amount: Cent(100_000),
            },
            Obligation {
                from: "B".into(),
                to: "C".into(),
                amount: Cent(75_000),
            },
            Obligation {
                from: "C".into(),
                to: "A".into(),
                amount: Cent(90_000),
            },
        ])
        .map_err(|e| e.to_string())?;
        if !overlap_blocked
            || !partial_blocked
            || res.total_cleared != Cent(75_000)
            || res.net_balances_before != res.net_balances_after
        {
            return Err("Petri-net of cyclusverrekening geschonden".into());
        }
        Ok(format!(
            "Open Petri Net (overlap + deel-commit geblokkeerd) & {} verrekend zonder krediet",
            res.total_cleared.format_eur()
        ))
    })();
    checks.push(match s4 {
        Ok(msg) => LadderCheck {
            sport: "Sport 4: Draagbare Keten & Cyclusverrekening".into(),
            passed: true,
            summary: msg,
        },
        Err(msg) => LadderCheck {
            sport: "Sport 4: Draagbare Keten & Cyclusverrekening".into(),
            passed: false,
            summary: msg,
        },
    });

    // Sport 5: Begrensde Open Atlas Spiegel-proefsteen
    let s5 = (|| -> Result<String, String> {
        let d = SelectionDiagram::try_new(
            "p",
            "zand",
            "klei",
            vec!["bodem".into()],
            "Infiltratieproef ter plekke",
        )
        .map_err(|e| e.to_string())?;
        let mut w1 = TidalAtlas::new();
        w1.submit_contribution(
            "A",
            AnchorCellDelta {
                rosetta_anchor_id: "r-meting".into(),
                positive_cases: 2,
                counterexamples: 1,
                diagram: Some(d.clone()),
            },
        );
        w1.submit_contribution(
            "X",
            AnchorCellDelta {
                rosetta_anchor_id: "r-meting".into(),
                positive_cases: 9,
                counterexamples: 3,
                diagram: None,
            },
        );
        w1.withdraw_participant("X");
        let mut w2 = TidalAtlas::new();
        w2.submit_contribution(
            "A",
            AnchorCellDelta {
                rosetta_anchor_id: "r-meting".into(),
                positive_cases: 2,
                counterexamples: 1,
                diagram: Some(d),
            },
        );
        let b1 = w1
            .publish_tide_snapshot()
            .and_then(|s| s.canonical_bytes())
            .map_err(|e| e.to_string())?;
        let b2 = w2
            .publish_tide_snapshot()
            .and_then(|s| s.canonical_bytes())
            .map_err(|e| e.to_string())?;
        if b1 != b2 {
            return Err("Spiegel-proefsteen toonde residu na terugtrekking".into());
        }
        Ok("Spiegel-proefsteen: alle gepubliceerde getij-bytes bit-voor-bit identiek na terugtrekking".into())
    })();
    checks.push(match s5 {
        Ok(msg) => LadderCheck {
            sport: "Sport 5: Begrensde Open Atlas".into(),
            passed: true,
            summary: msg,
        },
        Err(msg) => LadderCheck {
            sport: "Sport 5: Begrensde Open Atlas".into(),
            passed: false,
            summary: msg,
        },
    });

    // Sport 6: Vrije-energie geleiding + negatieve opname geweigerd + herkomstloze humus
    let s6 = (|| -> Result<String, String> {
        let ranked = conduct_free_energy(
            &[
                CandidatePath {
                    id: "onveilig".into(),
                    hard_admissible: false,
                    energy_cost: 1,
                    novelty_entropy: 999,
                },
                CandidatePath {
                    id: "standaard".into(),
                    hard_admissible: true,
                    energy_cost: 10,
                    novelty_entropy: 2,
                },
                CandidatePath {
                    id: "lila-doek".into(),
                    hard_admissible: true,
                    energy_cost: 12,
                    novelty_entropy: 25,
                },
            ],
            25,
        )
        .map_err(|e| e.to_string())?;
        let mut reserve = RecoveryReserve::new("v6-kring");
        reserve
            .contribute_on_surplus(Cent(100_000), 1_000)
            .map_err(|e| e.to_string())?;
        let neg_blocked = matches!(
            reserve.absorb_failure(Cent(-500)),
            Err(MetabolismError::InvalidAmount)
        );
        let h1 = compost_to_humus(&RawPracticeCase {
            company_name: "Bedrijf A".into(),
            internal_price_cents: Cent(50_000),
            date_iso: "2026-12-01".into(),
            physical_mechanism: "Kantelend oog".into(),
            failure_mode: "Scheve trek".into(),
            local_verification_test: "Test aanslag".into(),
        })
        .map_err(|e| e.to_string())?;
        let h2 = compost_to_humus(&RawPracticeCase {
            company_name: "School B".into(),
            internal_price_cents: Cent(0),
            date_iso: "2027-02-01".into(),
            physical_mechanism: "Kantelend oog".into(),
            failure_mode: "Scheve trek".into(),
            local_verification_test: "Test aanslag".into(),
        })
        .map_err(|e| e.to_string())?;
        if ranked[0].path_id != "lila-doek" || !neg_blocked || h1 != h2 {
            return Err("Vrije-energie, reserve of humus-anonimisering gezakt".into());
        }
        Ok("Vrije energie (F_T) vindt lila-pad, negatieve reserve-opname geblokkeerd, humus herkomstloos".into())
    })();
    checks.push(match s6 {
        Ok(msg) => LadderCheck {
            sport: "Sport 6: Tensor-Stofwisseling".into(),
            passed: true,
            summary: msg,
        },
        Err(msg) => LadderCheck {
            sport: "Sport 6: Tensor-Stofwisseling".into(),
            passed: false,
            summary: msg,
        },
    });

    // Sport 7: Platonisch Kompas (anti-rotatie) + Recht op Heropening (onafhankelijk oordeel + replay-guard)
    let s7 = (|| -> Result<String, String> {
        let mut kompas = PlatonischKompas::from_initial_cone(CriterionCone {
            genealogy_id: "ecologie".into(),
            axes: [
                ("bodem".into(), AxisDirection::HigherIsBetter),
                ("schade".into(), AxisDirection::LowerIsBetter),
            ]
            .into_iter()
            .collect(),
        })
        .map_err(|e| e.to_string())?;
        let rotated = matches!(
            kompas.doorsnede(CriterionCone {
                genealogy_id: "sybil".into(),
                axes: [("schade".into(), AxisDirection::HigherIsBetter)]
                    .into_iter()
                    .collect(),
            }),
            Err(BodemError::ConflictingDirection { .. })
        );
        let a: BTreeMap<String, i64> = [("bodem".into(), 9), ("schade".into(), 3)]
            .into_iter()
            .collect();
        let b: BTreeMap<String, i64> = [("bodem".into(), 6), ("schade".into(), 1)]
            .into_iter()
            .collect();
        let incomp = kompas.compare(&a, &b) == PartialOrder::Incomparable;
        let mut res = RecoveryReserve::new("rivier");
        res.contribute_on_surplus(Cent(500_000), 1_000)
            .map_err(|e| e.to_string())?;
        let mut atlas = TidalAtlas::new();
        let mut ledger = ReopenLedger::new();
        let pet = ReopenPetition {
            petition_id: "PET-V7-1".into(),
            old_return_code: "SUB-OLD".into(),
            claimant_community: "Buurtschap".into(),
            maker_departed: true,
            imminent_harm_protection_cost: Cent(20_000),
            investigation_funder: "Onafhankelijk Kringfonds".into(),
            original_maker: "Bouwer BV".into(),
        };
        let verdict = InvestigationVerdict {
            investigator: "Onafhankelijke Waterraad".into(),
            causal_link_confirmed: true,
            new_atlas_pattern: None,
        };
        let (out, next) = ledger
            .execute_right_to_reopen(&pet, &verdict, &mut res, &mut atlas, &kompas, None)
            .map_err(|e| e.to_string())?;
        let replay_blocked = matches!(
            ledger.execute_right_to_reopen(&pet, &verdict, &mut res, &mut atlas, &kompas, None),
            Err(BodemError::DuplicatePetition)
        );
        if !rotated
            || !incomp
            || !replay_blocked
            || next.generation() != 2
            || out.temporary_protection_granted != Cent(20_000)
        {
            return Err("Kompas of Recht op Heropening gezakt".into());
        }
        Ok("Kompas niet te draaien, onvergelijkbaarheid behouden, heropening + replay-guard actief (gen 2)".into())
    })();
    checks.push(match s7 {
        Ok(msg) => LadderCheck {
            sport: "Sport 7: Levende, Heropenbare Bodem".into(),
            passed: true,
            summary: msg,
        },
        Err(msg) => LadderCheck {
            sport: "Sport 7: Levende, Heropenbare Bodem".into(),
            passed: false,
            summary: msg,
        },
    });

    let all_passed = checks.iter().all(|c| c.passed);
    VerifyAllReport { all_passed, checks }
}

/// Strikte DNS-rebinding & Origin-controle voor lokale HTTP-server (Gate 2 P1 #8!).
/// - `Host` is verplicht en moet exact `127.0.0.1` of `localhost` zijn (optioneel `:port`).
/// - Als `Origin` aanwezig is, moet hij exact `http://{host}` zijn (voorkomt `http://localhost.evil.com`).
fn check_local_host(headers: &HeaderMap) -> Result<(), StatusCode> {
    let host = headers
        .get("host")
        .and_then(|h| h.to_str().ok())
        .ok_or(StatusCode::FORBIDDEN)?;
    let (host_only, port_ok) = match host.split_once(':') {
        Some((h, p)) => (h, !p.is_empty() && p.chars().all(|c| c.is_ascii_digit())),
        None => (host, true),
    };
    if !port_ok || (host_only != "127.0.0.1" && host_only != "localhost") {
        return Err(StatusCode::FORBIDDEN);
    }
    if let Some(origin_val) = headers.get("origin") {
        let origin = origin_val.to_str().map_err(|_| StatusCode::FORBIDDEN)?;
        let expected = format!("http://{host}");
        if origin != expected {
            return Err(StatusCode::FORBIDDEN);
        }
    }
    Ok(())
}

#[derive(Deserialize)]
struct SearchQuery {
    q: Option<String>,
}

async fn ui_handler(headers: HeaderMap) -> Result<Html<&'static str>, StatusCode> {
    check_local_host(&headers)?;
    Ok(Html(EMBEDDED_UI_HTML))
}

async fn api_demos(headers: HeaderMap) -> Result<impl IntoResponse, StatusCode> {
    check_local_host(&headers)?;
    Ok(Json(list_demos()))
}

async fn api_run_demo(
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Query(params): Query<SearchQuery>,
) -> Result<impl IntoResponse, (StatusCode, String)> {
    check_local_host(&headers).map_err(|s| (s, "Verboden host/origin".into()))?;
    let query_str = params.q.unwrap_or_default();
    let payload = tokio::task::spawn_blocking(move || -> Result<serde_json::Value, (StatusCode, String)> {
        let tmp = TempDirGuard::create("http-demo")
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        let (root, _) = materialize_demo(tmp.path(), &id)
            .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
        let analysis = analyze_dossier(&root, &query_str)
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        let state = root
            .reconstruct()
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        let manifest = root
            .verify_manifest()
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        let overdrachtsblad = if id == "hovenier-achtertuin" {
            Klasse1Blad::build_from_dossier(
                &root,
                "achtervak-grondwerk",
                1,
                "Bel Piet",
                "Waterschap Rivierenland",
                "Beplantingslijst en maten blijven van u.",
            )
            .ok()
            .map(|b| b.render_overdrachtsblad_txt())
        } else {
            None
        };
        Ok(serde_json::json!({
            "dossier_id": id,
            "analysis": analysis,
            "state": state,
            "manifest": manifest,
            "overdrachtsblad": overdrachtsblad,
        }))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))??;

    Ok(Json(payload))
}

async fn api_verify_all(headers: HeaderMap) -> Result<impl IntoResponse, StatusCode> {
    check_local_host(&headers)?;
    let report = tokio::task::spawn_blocking(run_verify_all)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(report))
}

async fn api_rosetta(headers: HeaderMap) -> Result<impl IntoResponse, StatusCode> {
    check_local_host(&headers)?;
    let cal = tokio::task::spawn_blocking(evaluate_local_rosetta_calibration)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(cal))
}

fn parse_port_arg(args: &[String]) -> Result<u16, String> {
    let mut i = 1;
    while i < args.len() {
        if args[i] == "--port" {
            let val = args
                .get(i + 1)
                .ok_or_else(|| "Ontbrekende poortwaarde na --port".to_string())?;
            let port: u16 = val
                .parse()
                .map_err(|_| format!("Ongeldige poort '{val}': verwacht 1..65535"))?;
            if port == 0 {
                return Err("Poort 0 wordt geweigerd; kies een expliciete poort 1..65535".into());
            }
            return Ok(port);
        }
        i += 1;
    }
    Ok(4173)
}

fn print_usage() {
    println!(
        "Substrate (Rust, 100% open source)\n\n\
         Gebruik:\n  \
         substrate verify-all                 Draai binaire bewijsbank voor Sport 1 t/m 7\n  \
         substrate demo <id> [--query <q>]    Draai proefdossier (hovenier-achtertuin, pomp-p17-revisie, groothandel-ritten, sluitend-dossier-rustig)\n  \
         substrate analyze <map> [--query q]  Analyseer een eigen klusmap op schijf\n  \
         substrate serve [--port 4173]        Start lokale werkbank op 127.0.0.1"
    );
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(cmd) = args.first().map(String::as_str) else {
        print_usage();
        return;
    };

    match cmd {
        "verify-all" => {
            let report = run_verify_all();
            for c in &report.checks {
                let tag = if c.passed { "GESLAAGD" } else { "GEZAKT" };
                println!("[{tag}] {} -> {}", c.sport, c.summary);
            }
            if !report.all_passed {
                std::process::exit(1);
            }
        }
        "demo" => {
            let id = args.get(1).map(String::as_str).unwrap_or("pomp-p17-revisie");
            let query = args
                .windows(2)
                .find(|w| w[0] == "--query")
                .map(|w| w[1].as_str())
                .unwrap_or("");
            let tmp = match TempDirGuard::create("demo") {
                Ok(t) => t,
                Err(e) => {
                    eprintln!("Fout bij tijdelijke map: {e}");
                    std::process::exit(1);
                }
            };
            match materialize_demo(tmp.path(), id) {
                Ok((root, _)) => match analyze_dossier(&root, query) {
                    Ok(analysis) => {
                        println!("{}", serde_json::to_string_pretty(&analysis).unwrap());
                    }
                    Err(e) => {
                        eprintln!("Analysefout: {e}");
                        std::process::exit(1);
                    }
                },
                Err(e) => {
                    eprintln!("Fout: {e}");
                    std::process::exit(1);
                }
            }
        }
        "analyze" => {
            let Some(dir) = args.get(1) else {
                eprintln!("Geef een dossiermap mee: substrate analyze <map>");
                std::process::exit(1);
            };
            let query = args
                .windows(2)
                .find(|w| w[0] == "--query")
                .map(|w| w[1].as_str())
                .unwrap_or("");
            let path = PathBuf::from(dir);
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("dossier")
                .to_string();
            let root = DossierRoot::new(&path, name);
            match analyze_dossier(&root, query) {
                Ok(analysis) => println!("{}", serde_json::to_string_pretty(&analysis).unwrap()),
                Err(e) => {
                    eprintln!("Analysefout: {e}");
                    std::process::exit(1);
                }
            }
        }
        "serve" => {
            let port = match parse_port_arg(&args) {
                Ok(p) => p,
                Err(e) => {
                    eprintln!("Fout: {e}");
                    std::process::exit(1);
                }
            };
            let app = Router::new()
                .route("/", get(ui_handler))
                .route("/api/demos", get(api_demos))
                .route("/api/demos/{id}", get(api_run_demo))
                .route("/api/verify-all", get(api_verify_all))
                .route("/api/rosetta", get(api_rosetta));
            let addr = format!("127.0.0.1:{port}");
            let listener = match tokio::net::TcpListener::bind(&addr).await {
                Ok(l) => l,
                Err(e) => {
                    eprintln!("Kan niet binden op {addr}: {e}");
                    std::process::exit(1);
                }
            };
            println!("Substrate Rust Werkbank draait lokaal op http://{addr}");
            if let Err(e) = axum::serve(listener, app).await {
                eprintln!("Serverfout: {e}");
                std::process::exit(1);
            }
        }
        _ => print_usage(),
    }
}
