#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub const ROSETTA_VERSION: &str = "rosetta/0.2-int";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RosettaAnchor {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RosettaContrast {
    pub id: String,
    pub text: String,
    pub expected_anchor: String,
    pub contrast_anchor: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AnchorScore {
    pub id: String,
    pub label: String,
    /// Geheel getal in basispunten (0..=10_000), 100% deterministisch zonder floats.
    pub score_bps: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RosettaCoords {
    pub version: String,
    pub cell: String,
    pub top_anchors: Vec<AnchorScore>,
    pub coordinates_bps: Vec<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RosettaCheck {
    pub id: String,
    pub expected_anchor: String,
    pub contrast_anchor: String,
    pub expected_bps: i64,
    pub contrast_bps: i64,
    pub margin_bps: i64,
    pub passed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RosettaCalibration {
    pub version: String,
    pub anchors_count: usize,
    pub passed_all: bool,
    pub failed_ids: Vec<String>,
    pub checks: Vec<RosettaCheck>,
}

pub fn rosetta_anchors() -> Vec<RosettaAnchor> {
    let raw = [
        ("r-offerte", "vak", "offerte_voorstel", "Vrijblijvende offerte prijsopgave voorstel geldig 30 dagen nog niet akkoord"),
        ("r-mandaat", "vak", "opdracht_akkoord", "Opdrachtbevestiging definitief akkoord goedgekeurd vrijgegeven voor uitvoering"),
        ("r-uitzondering", "vak", "voorwaarde_uitzondering", "Akkoord mits voorbehoud uitzondering behalve alleen voor blijft liggen niet uitvoeren"),
        ("r-levering", "vak", "levering_pakbon", "Afgeleverd ontvangen getekende pakbon werkbon uitgevoerd gemonteerd op locatie"),
        ("r-factuur", "vak", "factuur_claim", "Factuur te betalen bedrag btw 21 procent IBAN vervaldatum factuurnummer"),
        ("r-creditnota", "vak", "creditnota_correctie", "Creditnota terugbetaling correctie vervalt geannuleerd foutieve factuurregel"),
        ("r-btw-verlegd", "vak", "btw_verlegd", "BTW verlegd verleggingsregeling onderaanneming 0 procent intracommunautair"),
        ("r-herinnering", "vak", "herinnering_aanmaning", "Betalingsherinnering openstaande post vervallen ingebrekestelling aanmaning"),
        ("r-revisie", "vak", "tekening_revisie", "Tekening revisie maatvoering millimeter diameter tolerantie vervangt oude tekening"),
        ("r-meting", "vak", "meting_proef", "Meetrapport proefstuk controle waarneming op locatie nagalm doorlatendheid zand klei"),
        ("r-ontbrekend", "vak", "ontbrekende_bijlage", "Zie bijlage volgens tekening ontbreekt nog te ontvangen onbekend niet bijgevoegd"),
        ("r-herstel", "vak", "herstel_heropening", "Heropening schade herstel garantie vervanging reparatie tweede keer onderhoud"),
    ];
    raw.into_iter()
        .map(|(id, kind, label, text)| RosettaAnchor {
            id: id.into(),
            kind: kind.into(),
            label: label.into(),
            text: text.into(),
        })
        .collect()
}

pub fn rosetta_held_out_contrasts() -> Vec<RosettaContrast> {
    let raw = [
        (
            "c-offerte-vs-akkoord",
            "Hierbij onze vrijblijvende offerte voor de tuinaanleg, laat weten of u akkoord gaat.",
            "r-offerte",
            "r-mandaat",
        ),
        (
            "c-factuur-vs-credit",
            "Creditnota ter correctie van factuur 2026-014 wegens te veel berekende tweede rit.",
            "r-creditnota",
            "r-factuur",
        ),
        (
            "c-akkoord-vs-uitzondering",
            "Akkoord met de uitvoering behalve het achtervak bij de appelboom, dat blijft liggen.",
            "r-uitzondering",
            "r-mandaat",
        ),
        (
            "c-levering-vs-offerte",
            "Pakbon getekend voor ontvangst op locatie, alle twaalf elementen zijn gemonteerd.",
            "r-levering",
            "r-offerte",
        ),
    ];
    raw.into_iter()
        .map(|(id, text, exp, con)| RosettaContrast {
            id: id.into(),
            text: text.into(),
            expected_anchor: exp.into(),
            contrast_anchor: con.into(),
        })
        .collect()
}

fn tokenize_clean(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    for ch in text.chars() {
        let lower = ch.to_lowercase().next().unwrap_or(ch);
        let mapped = match lower {
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'á' | 'à' | 'ä' | 'â' => 'a',
            'ï' | 'í' | 'ì' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            other => other,
        };
        if mapped.is_ascii_alphanumeric() {
            cur.push(mapped);
        } else if !cur.is_empty() {
            if cur.len() >= 3 {
                out.push(std::mem::take(&mut cur));
            } else {
                cur.clear();
            }
        }
    }
    if cur.len() >= 3 {
        out.push(cur);
    }
    out
}

fn char_trigrams(text: &str) -> BTreeSet<String> {
    let clean: String = tokenize_clean(text).join(" ");
    let chars: Vec<char> = clean.chars().collect();
    let mut set = BTreeSet::new();
    if chars.len() < 3 {
        return set;
    }
    for w in chars.windows(3) {
        let s: String = w.iter().collect();
        set.insert(s);
    }
    set
}

fn isqrt_u128(n: u128) -> u128 {
    if n < 2 {
        return n;
    }
    let mut x = n;
    let mut y = x.div_ceil(2);
    while y < x {
        x = y;
        y = (x + n / x) / 2;
    }
    x
}

/// Deterministische gehele-getallenscore (0..=10_000 bps): combineert woordstam-overlap en trigram-overlap.
pub fn score_text_pair_bps(a_text: &str, b_text: &str) -> i64 {
    let a_toks = tokenize_clean(a_text);
    let b_set: BTreeSet<String> = tokenize_clean(b_text).into_iter().collect();
    if a_toks.is_empty() || b_set.is_empty() {
        return 0;
    }

    let mut lex_hits_scaled: u128 = 0; // schaal 100
    for t in &a_toks {
        if b_set.contains(t) {
            lex_hits_scaled += 100;
        } else {
            for b in &b_set {
                if t.len() >= 5
                    && b.len() >= 5
                    && (t.starts_with(&b[..5]) || b.starts_with(&t[..5]))
                {
                    lex_hits_scaled += 65;
                    break;
                }
            }
        }
    }
    let denom = isqrt_u128((a_toks.len() as u128) * (b_set.len() as u128)).max(1);
    let lex_bps = ((lex_hits_scaled * 100) / denom).min(10_000);

    let ta = char_trigrams(a_text);
    let tb = char_trigrams(b_text);
    let tri_bps = if ta.is_empty() || tb.is_empty() {
        0u128
    } else {
        let inter = ta.intersection(&tb).count() as u128;
        let td = isqrt_u128((ta.len() as u128) * (tb.len() as u128)).max(1);
        ((inter * 10_000) / td).min(10_000)
    };

    ((65 * lex_bps + 35 * tri_bps) / 100) as i64
}

pub fn rosetta_coordinates(text: &str) -> RosettaCoords {
    let anchors = rosetta_anchors();
    let mut scores: Vec<AnchorScore> = Vec::with_capacity(anchors.len());
    let mut coords: Vec<i64> = Vec::with_capacity(anchors.len());

    for a in &anchors {
        let s = score_text_pair_bps(text, &a.text);
        coords.push(s);
        scores.push(AnchorScore {
            id: a.id.clone(),
            label: a.label.clone(),
            score_bps: s,
        });
    }

    scores.sort_by(|a, b| b.score_bps.cmp(&a.score_bps).then_with(|| a.id.cmp(&b.id)));
    let cell = scores
        .first()
        .map(|s| s.id.clone())
        .unwrap_or_else(|| "r-unknown".into());
    scores.truncate(3);

    RosettaCoords {
        version: ROSETTA_VERSION.into(),
        cell,
        top_anchors: scores,
        coordinates_bps: coords,
    }
}

pub fn evaluate_local_rosetta_calibration() -> RosettaCalibration {
    let anchors = rosetta_anchors();
    let mut checks = Vec::new();
    for c in rosetta_held_out_contrasts() {
        let exp = anchors
            .iter()
            .find(|a| a.id == c.expected_anchor)
            .expect("expected anchor exists");
        let con = anchors
            .iter()
            .find(|a| a.id == c.contrast_anchor)
            .expect("contrast anchor exists");
        let expected_bps = score_text_pair_bps(&c.text, &exp.text);
        let contrast_bps = score_text_pair_bps(&c.text, &con.text);
        let margin_bps = expected_bps - contrast_bps;
        checks.push(RosettaCheck {
            id: c.id,
            expected_anchor: c.expected_anchor,
            contrast_anchor: c.contrast_anchor,
            expected_bps,
            contrast_bps,
            margin_bps,
            passed: margin_bps > 0,
        });
    }
    let failed_ids: Vec<String> = checks
        .iter()
        .filter(|c| !c.passed)
        .map(|c| c.id.clone())
        .collect();
    RosettaCalibration {
        version: ROSETTA_VERSION.into(),
        anchors_count: anchors.len(),
        passed_all: failed_ids.is_empty(),
        failed_ids,
        checks,
    }
}
