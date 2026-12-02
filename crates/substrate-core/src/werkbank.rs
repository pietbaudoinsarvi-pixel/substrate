#![forbid(unsafe_code)]

use crate::books::{BookError, DossierRoot, StukDescriptor};
use crate::humus::{MatchedHumusCard, match_start_humus};
use crate::lattice::{QuantityInterval, QuantityMeet, normalize_measurement};
use crate::rosetta::{RosettaCalibration, evaluate_local_rosetta_calibration, score_text_pair_bps};
use crate::span::{SourceSpan, extract_units_with_spans};
use crate::stofwisseling::OriginErasedHumus;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::OnceLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FindingKind {
    ConflictAanwijzing,
    OpenVoorwaarde,
    OntbrekendStuk,
    AfwijkingUitvoering,
    RevisieVervanging,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FindingStatus {
    Open,
    Onbekend,
    Bevestigd,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorkbenchFinding {
    pub key: String,
    pub kind: FindingKind,
    pub status: FindingStatus,
    pub title: String,
    pub explanation: String,
    pub missing_document: Option<String>,
    pub evidence: Vec<SourceSpan>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QueryHit {
    pub score_bps: i64,
    pub exact_match: bool,
    pub span: SourceSpan,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorkbenchAnalysis {
    pub dossier_id: String,
    pub calm: bool,
    pub calm_message: Option<String>,
    pub scanned_files: Vec<String>,
    pub skipped_files: Vec<String>,
    pub findings: Vec<WorkbenchFinding>,
    pub start_humus: Vec<MatchedHumusCard>,
    pub extra_humus_matches: Vec<OriginErasedHumus>,
    pub rosetta: RosettaCalibration,
    pub query_hits: Vec<QueryHit>,
}

#[derive(Debug, Clone)]
struct MeasurementHit {
    role: &'static str,
    subject: &'static str,
    variant: Option<&'static str>,
    raw: String,
    interval: QuantityInterval,
    span: SourceSpan,
}

#[derive(Debug, Clone)]
struct DocRefHit {
    kind: String,
    code: String,
    label: String,
    is_decisive: bool,
    span: SourceSpan,
}

fn len_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)\b(\d+(?:[.,]\d+)?)\s*(mm|cm|dm|m)\b").expect("valid regex"))
}

fn count_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)\b(\d+|een|één|twee|drie|vier|vijf|zes|zeven|acht|negen|tien)\s+(ritten|rit|stuks|dozen|panelen|uren|uur)\b")
            .expect("valid regex")
    })
}

fn ref_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)\b(?:volgens|zie|conform|op|in|naar)?\s*(tekening|bijlage|revisie|zaagstaat)\s+([A-Z0-9][A-Z0-9._-]{0,10})\b")
            .expect("valid regex")
    })
}

fn subject_word_re(pattern: &'static str) -> Regex {
    Regex::new(pattern).expect("valid regex")
}

fn word_to_num(s: &str) -> Option<&'static str> {
    match s.to_lowercase().as_str() {
        "een" | "één" => Some("1"),
        "twee" => Some("2"),
        "drie" => Some("3"),
        "vier" => Some("4"),
        "vijf" => Some("5"),
        "zes" => Some("6"),
        "zeven" => Some("7"),
        "acht" => Some("8"),
        "negen" => Some("9"),
        "tien" => Some("10"),
        _ => None,
    }
}

fn classify_role(filename: &str, text: &str) -> &'static str {
    let prefix: String = text.chars().take(300).collect();
    let lower = format!("{filename} {prefix}").to_lowercase();
    if lower.contains("factuur") || lower.contains("invoice") || lower.contains("rekening") {
        "factuur"
    } else if lower.contains("pakbon") || lower.contains("werkbon") || lower.contains("leverbon") {
        "werkbon"
    } else if lower.contains("offerte") || lower.contains("prijsopgave") {
        "offerte"
    } else if lower.contains("tekening")
        || lower.contains("zaagstaat")
        || lower.contains("specificatie")
    {
        "tekening"
    } else if lower.contains("akkoord") || lower.contains("vrijgave") || lower.contains("mail") {
        "mail"
    } else {
        "stuk"
    }
}

fn detect_variant(text: &str) -> Option<&'static str> {
    let lower = text.to_lowercase();
    if lower.contains("oude as")
        || lower.contains("oude uitvoering")
        || lower.contains("bestaande as")
    {
        Some("oude_as")
    } else if lower.contains("nieuwe as")
        || lower.contains("nieuwe uitvoering")
        || lower.contains("vervangen as")
    {
        Some("nieuwe_as")
    } else {
        None
    }
}

fn detect_subject(text: &str) -> &'static str {
    static R_AFD: OnceLock<Regex> = OnceLock::new();
    static R_NIS: OnceLock<Regex> = OnceLock::new();
    static R_GROND: OnceLock<Regex> = OnceLock::new();
    static R_RIT: OnceLock<Regex> = OnceLock::new();
    let lower = text.to_lowercase();
    if R_AFD
        .get_or_init(|| {
            subject_word_re(r"\b(afdichting|keerring|o-ring|ring|asring|binnendiameter|pomp|p17)\b")
        })
        .is_match(&lower)
    {
        "afdichting"
    } else if R_NIS
        .get_or_init(|| subject_word_re(r"\b(nis|kast|zaagstaat|inmeetblad|breedte)\b"))
        .is_match(&lower)
    {
        "nis_maat"
    } else if R_GROND
        .get_or_init(|| {
            subject_word_re(
                r"\b(achtervak|appelboom|grond|afvoer|tuin|waterberging|wadi|beukenhaag)\b",
            )
        })
        .is_match(&lower)
    {
        "grondwerk"
    } else if R_RIT
        .get_or_init(|| subject_word_re(r"\b(rit|ritten|transport|bezorging)\b"))
        .is_match(&lower)
    {
        "ritten"
    } else {
        "algemeen"
    }
}

fn stuk_matches_ref(stuk: &StukDescriptor, r: &DocRefHit) -> bool {
    let fname: String = stuk
        .filename
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { ' ' })
        .collect();
    let needle = format!("{} {}", r.kind, r.code.to_lowercase());
    if fname.contains(&needle) {
        return true;
    }
    let first_lines: String = stuk
        .text
        .lines()
        .take(4)
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    first_lines.contains(&needle)
        && !first_lines.contains("volgens")
        && !first_lines.contains("zie ")
        && !first_lines.contains("conform")
        && !first_lines.contains("ontbreekt")
}

/// Sport 1: Deterministische tweesporige analyse over een dossiermap of gewone klusmap -> 5 universele vondsten.
/// - Leest `Stukken/` indien aanwezig, of direct leesbare tekstbestanden zonder een onvoorbereide map te muteren.
/// - Meldt altijd expliciet welke bestanden zijn gelezen en overgeslagen (nooit vals-rustig bij 0 gelezen bestanden!).
/// - Combineert exacte zoeksporen (`42 mm`, `P17`) met semantische Rosetta-scoring.
/// - Voorkomt valse revisie-positieven bij negatie ("vrijgave ontbreekt", "vervalt niet").
pub fn analyze_dossier(dossier: &DossierRoot, query: &str) -> Result<WorkbenchAnalysis, BookError> {
    analyze_dossier_with_humus(dossier, query, &[])
}

/// Sport 1 + Sport 6 koppeling ("nul wegwerpwerk"): neemt ook gecomposteerde, herkomstloze humus uit Sport 6 mee.
pub fn analyze_dossier_with_humus(
    dossier: &DossierRoot,
    query: &str,
    extra_humus: &[OriginErasedHumus],
) -> Result<WorkbenchAnalysis, BookError> {
    let is_initialized = dossier.is_initialized_dossier();
    let (stukken, skipped_files) = dossier.list_stukken_with_skipped()?;
    let scanned_files: Vec<String> = stukken.iter().map(|s| s.rel_path.clone()).collect();

    let mut measurements: Vec<MeasurementHit> = Vec::new();
    let mut counts: Vec<MeasurementHit> = Vec::new();
    let mut conditions: Vec<SourceSpan> = Vec::new();
    let mut revisions: Vec<SourceSpan> = Vec::new();
    let mut doc_refs: Vec<DocRefHit> = Vec::new();
    let mut query_hits: Vec<QueryHit> = Vec::new();

    let cond_re = Regex::new(
        r"(?i)\b(uitzondering|behalve|mits|tenzij|alleen voor|uitsluitend|onder voorbehoud|blijft liggen|niet afvoeren|niet gebruiken)\b",
    )
    .expect("valid regex");
    let rev_re = Regex::new(
        r"(?i)\b(vervangt|vervalt|geeft\s+.+\s+vrij|nieuwe revisie|in plaats van|deze vrijgave)\b",
    )
    .expect("valid regex");
    let neg_re = Regex::new(
        r"(?i)\b(ontbreekt|geen vrijgave|niet vrijgegeven|nog niet|vervalt niet|vervangt niet|niet vervangen)\b",
    )
    .expect("valid regex");

    let mut full_dossier_text = String::new();
    let q_clean = query.trim().to_lowercase();

    for stuk in &stukken {
        full_dossier_text.push_str(&stuk.text);
        full_dossier_text.push('\n');
        let role = classify_role(&stuk.filename, &stuk.text);
        let units = extract_units_with_spans(&stuk.text);

        for unit in units {
            if unit.is_quoted {
                continue; // Geciteerde mailhistorie wordt NOOIT als nieuwe maat of akkoord gelezen!
            }
            let span = SourceSpan::verify(
                &stuk.filename,
                &stuk.text,
                Some(stuk.sha256),
                unit.start_byte,
                unit.end_byte,
                Some(&unit.text),
            )?;

            if !q_clean.is_empty() {
                let lower_unit = unit.text.to_lowercase();
                let exact_match = lower_unit.contains(&q_clean)
                    || q_clean
                        .split_whitespace()
                        .filter(|w| w.len() >= 2)
                        .all(|w| lower_unit.contains(w));
                let sem_score = score_text_pair_bps(query, &unit.text);
                let final_score = if exact_match {
                    sem_score.max(8_500)
                } else {
                    sem_score
                };
                if exact_match || final_score > 500 {
                    query_hits.push(QueryHit {
                        score_bps: final_score,
                        exact_match,
                        span: span.clone(),
                    });
                }
            }

            let subject = detect_subject(&unit.text);
            let variant = detect_variant(&unit.text);

            for cap in len_re().captures_iter(&unit.text) {
                let raw = cap[0].to_string();
                if let Ok(interval) = normalize_measurement(&cap[1], &cap[2]) {
                    measurements.push(MeasurementHit {
                        role,
                        subject,
                        variant,
                        raw,
                        interval,
                        span: span.clone(),
                    });
                }
            }

            for cap in count_re().captures_iter(&unit.text) {
                let raw = cap[0].to_string();
                let num_str = word_to_num(&cap[1]).unwrap_or(&cap[1]);
                if let Ok(interval) = normalize_measurement(num_str, &cap[2]) {
                    counts.push(MeasurementHit {
                        role,
                        subject,
                        variant,
                        raw,
                        interval,
                        span: span.clone(),
                    });
                }
            }

            if cond_re.is_match(&unit.text) {
                conditions.push(span.clone());
            }

            if rev_re.is_match(&unit.text) && !neg_re.is_match(&unit.text) {
                revisions.push(span.clone());
            }

            let lower = unit.text.to_lowercase();
            let is_decisive = lower.contains("volgens")
                || lower.contains("zie ")
                || lower.contains("conform")
                || lower.contains("vrijgave");
            for cap in ref_re().captures_iter(&unit.text) {
                let kind = cap[1].to_lowercase();
                let code = cap[2]
                    .trim_end_matches(['.', ',', ';', ':', '!', '?'])
                    .to_string();
                doc_refs.push(DocRefHit {
                    label: format!("{kind} {code}"),
                    kind,
                    code,
                    is_decisive,
                    span: span.clone(),
                });
            }
        }
    }

    let mut findings: Vec<WorkbenchFinding> = Vec::new();
    let mut seen: BTreeSet<String> = BTreeSet::new();
    let mut push = |f: WorkbenchFinding| {
        if seen.insert(f.key.clone()) {
            findings.push(f);
        }
    };

    // VONDST 1: Tegenstrijdige aanwijzingen (40 mm vs 42 mm; 4 cm === 40 mm is GEEN conflict!)
    // Groepeer niet blind alles onder `algemeen` tegen elkaar; toets alleen specifieke onderwerpen.
    let mut by_subject: BTreeMap<&'static str, Vec<&MeasurementHit>> = BTreeMap::new();
    for m in &measurements {
        if m.subject == "algemeen" {
            continue;
        }
        by_subject.entry(m.subject).or_default().push(m);
    }
    for (subject, items) in by_subject {
        let variants: BTreeSet<&str> = items.iter().filter_map(|x| x.variant).collect();
        if variants.len() >= 2
            && let (Some(a), Some(b)) = (
                items.iter().find(|x| x.variant == Some("oude_as")),
                items.iter().find(|x| x.variant == Some("nieuwe_as")),
            )
        {
            push(WorkbenchFinding {
                key: format!("variant-{subject}"),
                kind: FindingKind::OpenVoorwaarde,
                status: FindingStatus::Open,
                title: format!("Twee uitvoeringen voor {subject}: welke zit er fysiek in?"),
                explanation: format!(
                    "Er bestaan twee geldige maten voor verschillende uitvoeringen ({} vs {}). Controleer op locatie welke uitvoering aanwezig is.",
                    a.raw, b.raw
                ),
                missing_document: None,
                evidence: vec![a.span.clone(), b.span.clone()],
            });
        }
        for i in 0..items.len() {
            for j in (i + 1)..items.len() {
                // Vergelijk geen twee verschillende expliciet gelabelde fysieke varianten als conflict
                if items[i].variant.is_some()
                    && items[j].variant.is_some()
                    && items[i].variant != items[j].variant
                {
                    continue;
                }
                if items[i].interval.meet(&items[j].interval) == QuantityMeet::Disagreement {
                    push(WorkbenchFinding {
                        key: format!("conflict-{subject}-{}-{}", items[i].raw, items[j].raw),
                        kind: FindingKind::ConflictAanwijzing,
                        status: FindingStatus::Open,
                        title: format!(
                            "Tegenstrijdige maat voor {subject}: {} tegenover {}",
                            items[i].raw, items[j].raw
                        ),
                        explanation: format!(
                            "De bronstukken spreken elkaar tegen op een lege doorsnede ({} in {} tegenover {} in {}).",
                            items[i].raw,
                            items[i].span.source_file(),
                            items[j].raw,
                            items[j].span.source_file()
                        ),
                        missing_document: None,
                        evidence: vec![items[i].span.clone(), items[j].span.clone()],
                    });
                }
            }
        }
    }

    // VONDST 2: Open voorwaarde of uitzondering
    for c in conditions {
        push(WorkbenchFinding {
            key: format!("cond-{}-{}", c.source_file(), c.line()),
            kind: FindingKind::OpenVoorwaarde,
            status: FindingStatus::Open,
            title: format!("Open voorwaarde of uitzondering in {}", c.source_file()),
            explanation: format!("Letterlijke grens in bronstuk: \"{}\"", c.literal_quote()),
            missing_document: None,
            evidence: vec![c],
        });
    }

    // VONDST 3: Ontbrekend beslissend stuk -> eerlijk `Onbekend`
    for r in doc_refs {
        if !r.is_decisive {
            continue;
        }
        let exists = stukken.iter().any(|s| stuk_matches_ref(s, &r));
        if !exists {
            push(WorkbenchFinding {
                key: format!("missing-{}", r.label.to_lowercase()),
                kind: FindingKind::OntbrekendStuk,
                status: FindingStatus::Onbekend,
                title: format!("Ontbrekend beslissend stuk: {} (onbekend)", r.label),
                explanation: format!(
                    "{} verwijst beslissend naar {}, maar dat stuk ontbreekt in Stukken/.",
                    r.span.source_file(),
                    r.label
                ),
                missing_document: Some(r.label),
                evidence: vec![r.span],
            });
        }
    }

    // VONDST 4: Afwijking tussen afspraak en uitvoering/factuur
    let mut counts_by_sub: BTreeMap<&'static str, Vec<&MeasurementHit>> = BTreeMap::new();
    for c in &counts {
        counts_by_sub.entry(c.subject).or_default().push(c);
    }
    for (subject, items) in counts_by_sub {
        for i in 0..items.len() {
            for j in (i + 1)..items.len() {
                let roles_differ = items[i].role != items[j].role
                    && (items[i].role == "factuur" || items[j].role == "factuur");
                if roles_differ
                    && items[i].interval.meet(&items[j].interval) == QuantityMeet::Disagreement
                {
                    push(WorkbenchFinding {
                        key: format!("dev-{subject}-{}-{}", items[i].raw, items[j].raw),
                        kind: FindingKind::AfwijkingUitvoering,
                        status: FindingStatus::Open,
                        title: format!(
                            "Afwijking tussen afspraak en factuur ({subject}): {} vs {}",
                            items[i].raw, items[j].raw
                        ),
                        explanation: format!(
                            "{} noemt {}, terwijl {} rekent met {}.",
                            items[i].span.source_file(),
                            items[i].raw,
                            items[j].span.source_file(),
                            items[j].raw
                        ),
                        missing_document: None,
                        evidence: vec![items[i].span.clone(), items[j].span.clone()],
                    });
                }
            }
        }
    }

    // VONDST 5: Aantoonbare revisievervanging
    for rev in revisions {
        push(WorkbenchFinding {
            key: format!("rev-{}-{}", rev.source_file(), rev.line()),
            kind: FindingKind::RevisieVervanging,
            status: FindingStatus::Bevestigd,
            title: format!("Revisievervanging vastgelegd in {}", rev.source_file()),
            explanation: format!("Letterlijke aanwijzing: \"{}\"", rev.literal_quote()),
            missing_document: None,
            evidence: vec![rev],
        });
    }

    query_hits.sort_by(|a, b| {
        b.exact_match
            .cmp(&a.exact_match)
            .then_with(|| b.score_bps.cmp(&a.score_bps))
            .then_with(|| a.span.source_file().cmp(b.span.source_file()))
            .then_with(|| a.span.start_byte().cmp(&b.span.start_byte()))
    });

    let calm = !scanned_files.is_empty() && findings.is_empty();
    let calm_message = if scanned_files.is_empty() {
        Some("Geen leesbare bronbestanden gevonden (0 gelezen). Voeg .txt/.md/.eml-bestanden toe of open een voorbereid dossier.".into())
    } else if calm {
        Some(format!(
            "Het scherm blijft rustig leeg: binnen {} gecontroleerde stukken zijn geen conflicten, open uitzonderingen of ontbrekende bijlagen gevonden.",
            scanned_files.len()
        ))
    } else {
        None
    };

    // Match ook gecomposteerde Sport 6 humus via gedeelde Rosetta-scoring (nul wegwerpwerk!)
    let mut extra_humus_matches: Vec<OriginErasedHumus> = extra_humus
        .iter()
        .filter(|h| {
            let corpus = format!(
                "{} {} {}",
                h.physical_mechanism(),
                h.failure_mode(),
                h.local_verification_test()
            );
            score_text_pair_bps(&full_dossier_text, &corpus) >= 1_200
        })
        .cloned()
        .collect();
    extra_humus_matches.truncate(3);

    // Schrijf alleen terug naar schijf voor een geïnitialiseerd dossier (muteert nooit zomaar een vreemde gebruikersmap!)
    if is_initialized {
        let offline_summary: Vec<String> = findings
            .iter()
            .map(|f| format!("[{:?}] {} ({})", f.status, f.title, f.explanation))
            .collect();
        dossier.write_werkblad(&offline_summary)?;
        dossier.update_manifest()?;
        // Symlink-veilige wegwerpbare cache-index (verwijderproef wist deze map volledig!)
        let _ = dossier.write_cache_file(
            "index-version.txt",
            b"substrate-rust-cache-v2 (volledig wegwerpbaar)\n",
        );
    }

    Ok(WorkbenchAnalysis {
        dossier_id: dossier.dossier_id().to_string(),
        calm,
        calm_message,
        scanned_files,
        skipped_files,
        findings,
        start_humus: match_start_humus(&full_dossier_text, 2),
        extra_humus_matches,
        rosetta: evaluate_local_rosetta_calibration(),
        query_hits,
    })
}
