#![forbid(unsafe_code)]

use crate::hash::{ContentHash, HashError};
use crate::lattice::{EuroSpan, Presence, QuantityInterval};
use crate::span::SourceSpan;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// Gesloten woordenschat van daden.
/// NB: Bevoegdheid (`Authorities`) wordt NOOIT als boolean in de payload zelfverklaard,
/// maar altijd extern gecontroleerd door de vouw (`fold_deeds`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "deed", rename_all = "snake_case")]
pub enum DeedKind {
    Open {
        work_part: String,
        scope: String,
        exceptions: Vec<String>,
        assumptions: Vec<String>,
    },
    Span {
        subject: String,
        quantity: Presence<QuantityInterval>,
        condition: Option<String>,
        revision: Option<String>,
    },
    Getuig {
        work_part: String,
        witness_role: WitnessRole,
        summary: String,
    },
    Sluit {
        work_part: String,
        summary: String,
    },
    Heropen {
        work_part: String,
        affected_assumption: String,
        verdict: AssumptionVerdict,
        summary: String,
    },
    Herroep {
        target_id: ContentHash,
        reason: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WitnessRole {
    Uitvoering,
    Meting,
    Betaling,
    Herstel,
    BankNotaris,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AssumptionVerdict {
    Gedragen,
    Weerlegd,
    Open,
}

/// Strikt getypeerd verschil tussen lezen (`BlijktUit`) en gerichte heropening (`SteuntOp`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "relation", rename_all = "snake_case")]
pub enum EvidenceRelation {
    BlijktUit { target: ContentHash },
    SteuntOp {
        target: ContentHash,
        assumption: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MembraneClass {
    Intern,
    Gedeeld,
}

/// Expliciete bevoegdheden voor de vouw (vervangt zelfverklaarde booleans).
#[derive(Debug, Clone, Default)]
pub struct Authorities {
    /// Auteurs die mandaten (`Open`) en sluitingen (`Sluit`) mogen bekrachtigen.
    pub mandate_signers: BTreeSet<String>,
    /// Optioneel: als leeg, worden alle niet-geciteerde auteurs in lokale modus toegelaten voor Sport 1-demos.
    pub strict_mode: bool,
}

impl Authorities {
    pub fn strict(signers: impl IntoIterator<Item = impl Into<String>>) -> Self {
        Self {
            mandate_signers: signers.into_iter().map(Into::into).collect(),
            strict_mode: true,
        }
    }

    pub fn local_permissive() -> Self {
        Self {
            mandate_signers: BTreeSet::new(),
            strict_mode: false,
        }
    }

    pub fn can_sign_mandate(&self, author: &str) -> bool {
        if !self.strict_mode {
            return !author.trim().is_empty();
        }
        self.mandate_signers.contains(author)
    }

    pub fn can_revoke(&self, revoker: &str, target_author: &str) -> bool {
        revoker == target_author || (self.strict_mode && self.mandate_signers.contains(revoker))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DeedPayload {
    pub dossier_id: String,
    pub author: String,
    pub author_seq: u64,
    pub membrane: MembraneClass,
    pub kind: DeedKind,
    pub span: Option<SourceSpan>,
    pub relations: Vec<EvidenceRelation>,
    /// Optionele eurospan: mag wettig `None` blijven zonder enige teller op leegte.
    pub euro_span: Option<EuroSpan>,
    pub parents: BTreeSet<ContentHash>,
}

/// Onveranderlijke daad met canonieke inhoudshash.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Deed {
    pub id: ContentHash,
    pub payload: DeedPayload,
}

impl Deed {
    pub fn seal(payload: DeedPayload) -> Result<Self, HashError> {
        let id = ContentHash::of_canonical("deed", &payload)?;
        Ok(Self { id, payload })
    }

    #[must_use]
    pub fn verify_id(&self) -> bool {
        ContentHash::of_canonical("deed", &self.payload)
            .map(|h| h == self.id)
            .unwrap_or(false)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WorkPartStatus {
    Open,
    Afgerond,
    Heropend,
    Verzacht,
    Conflict,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorkPartView {
    pub work_part: String,
    pub status: WorkPartStatus,
    pub scope: String,
    pub exceptions: Vec<String>,
    pub assumptions: BTreeMap<String, AssumptionVerdict>,
    pub active_open_heads: Vec<ContentHash>,
    pub active_close_heads: Vec<ContentHash>,
    pub revoked_deeds: Vec<ContentHash>,
    pub has_euro_span: bool,
}

/// Berekent transitieve voorouders van `id` binnen `by_id`.
fn ancestors_of(id: ContentHash, by_id: &BTreeMap<ContentHash, &Deed>) -> BTreeSet<ContentHash> {
    let mut visited = BTreeSet::new();
    let mut stack: Vec<ContentHash> = by_id
        .get(&id)
        .map(|d| d.payload.parents.iter().copied().collect())
        .unwrap_or_default();
    while let Some(cur) = stack.pop() {
        if visited.insert(cur)
            && let Some(d) = by_id.get(&cur)
        {
            for &p in &d.payload.parents {
                if !visited.contains(&p) {
                    stack.push(p);
                }
            }
        }
    }
    visited
}

/// Geeft uitsluitend de causale koppen (`heads`) terug: ID's waar geen ander lid in `ids`
/// transitief van afstamt (Gate 1 Opus #5/#6 + Codex P1!).
pub fn causal_heads(
    ids: &[ContentHash],
    by_id: &BTreeMap<ContentHash, &Deed>,
) -> Vec<ContentHash> {
    let mut dominated = BTreeSet::new();
    for &id in ids {
        for anc in ancestors_of(id, by_id) {
            if ids.contains(&anc) {
                dominated.insert(anc);
            }
        }
    }
    let mut heads: Vec<ContentHash> = ids
        .iter()
        .copied()
        .filter(|id| !dominated.contains(id))
        .collect();
    heads.sort();
    heads.dedup();
    heads
}

/// Pure, deterministische, causale vouw over daden voor één specifiek `dossier_id`.
/// - Filtert vreemde dossiers en geciteerde mail-mandaten weg.
/// - Gebruikt `causal_heads` voor `Open`, `Sluit` en `Heropen` (hersluiting na heropening werkt!).
/// - Controleert bevoegdheid via `Authorities` (ook voor `Herroep`!).
/// - Past verzachting via `SteuntOp` toe op ZOWEL `Open` als `Sluit`!
pub fn fold_deeds(
    dossier_id: &str,
    deeds: &[Deed],
    authorities: &Authorities,
) -> BTreeMap<String, WorkPartView> {
    let by_id: BTreeMap<ContentHash, &Deed> = deeds
        .iter()
        .filter(|d| d.verify_id() && d.payload.dossier_id == dossier_id)
        .map(|d| (d.id, d))
        .collect();

    // 1. Verzamel geldige herroepingen (alleen door doelauteur of gemachtigde; out-of-order blijft bewaard!)
    let mut revoked: BTreeSet<ContentHash> = BTreeSet::new();
    for d in by_id.values() {
        if let DeedKind::Herroep { target_id, .. } = &d.payload.kind {
            let allowed = match by_id.get(target_id) {
                Some(target) => authorities.can_revoke(&d.payload.author, &target.payload.author),
                None => true, // Out-of-order tombstone: ouder komt mogelijk later binnen
            };
            if allowed {
                revoked.insert(*target_id);
            }
        }
    }
    // Als een Herroep zelf geldig herroepen is, vervalt zijn effect niet op de harde waarheid:
    // we houden herroeping monotoon (herroepingsherroeping vereist een nieuwe expliciete Open-daad).

    // 2. Transitieve verzachting: elke daad die via `SteuntOp` steunt op een herroepen/verzachte daad.
    let mut softened: BTreeSet<ContentHash> = BTreeSet::new();
    let mut changed = true;
    while changed {
        changed = false;
        for d in by_id.values() {
            if softened.contains(&d.id) {
                continue;
            }
            let depends_on_revoked = d.payload.relations.iter().any(|r| match r {
                EvidenceRelation::SteuntOp { target, .. } => {
                    revoked.contains(target) || softened.contains(target)
                }
                EvidenceRelation::BlijktUit { .. } => false,
            });
            if depends_on_revoked {
                softened.insert(d.id);
                changed = true;
            }
        }
    }

    // 3. Groepeer daden per work_part
    let mut work_parts_set: BTreeSet<String> = BTreeSet::new();
    for d in by_id.values() {
        if let DeedKind::Open { work_part, .. } = &d.payload.kind {
            work_parts_set.insert(work_part.clone());
        }
    }

    let mut views = BTreeMap::new();

    for wp in work_parts_set {
        let mut valid_opens = Vec::new();
        let mut revoked_for_wp = Vec::new();
        let mut valid_closes = Vec::new();
        let mut valid_reopens = Vec::new();
        let mut has_execution_witness = false;
        let mut has_euro_span = false;

        for d in by_id.values() {
            match &d.payload.kind {
                DeedKind::Open { work_part, .. } if work_part == &wp => {
                    let quoted_span = d
                        .payload
                        .span
                        .as_ref()
                        .map(|s| s.is_quoted_reply())
                        .unwrap_or(false);
                    if quoted_span || !authorities.can_sign_mandate(&d.payload.author) {
                        continue;
                    }
                    if revoked.contains(&d.id) {
                        revoked_for_wp.push(d.id);
                    } else {
                        valid_opens.push(d.id);
                    }
                    if d.payload.euro_span.is_some() {
                        has_euro_span = true;
                    }
                }
                DeedKind::Getuig {
                    work_part,
                    witness_role,
                    ..
                } if work_part == &wp => {
                    if !revoked.contains(&d.id) && !softened.contains(&d.id) {
                        if matches!(
                            witness_role,
                            WitnessRole::Uitvoering | WitnessRole::Meting | WitnessRole::BankNotaris
                        ) {
                            has_execution_witness = true;
                        }
                        if d.payload.euro_span.is_some() {
                            has_euro_span = true;
                        }
                    }
                }
                DeedKind::Sluit { work_part, .. } if work_part == &wp => {
                    if revoked.contains(&d.id) {
                        revoked_for_wp.push(d.id);
                    } else if authorities.can_sign_mandate(&d.payload.author) {
                        valid_closes.push(d.id);
                        if d.payload.euro_span.is_some() {
                            has_euro_span = true;
                        }
                    }
                }
                DeedKind::Heropen { work_part, .. }
                    if work_part == &wp
                        && !revoked.contains(&d.id)
                        && !softened.contains(&d.id) =>
                {
                    valid_reopens.push(d.id);
                }
                _ => {}
            }
        }

        if valid_opens.is_empty() && revoked_for_wp.is_empty() {
            continue;
        }

        let open_heads = causal_heads(&valid_opens, &by_id);
        let close_heads = causal_heads(&valid_closes, &by_id);

        // Bepaal scope, uitzonderingen en aannames vanuit de causale Open-kop(pen)
        let (scope, exceptions, mut assumptions, open_conflict) = if open_heads.is_empty() {
            // Alle Open-daden zijn herroepen -> werkdeel is Verzacht!
            (String::new(), Vec::new(), BTreeMap::new(), false)
        } else if open_heads.len() == 1 {
            let head = by_id[&open_heads[0]];
            if let DeedKind::Open {
                scope,
                exceptions,
                assumptions,
                ..
            } = &head.payload.kind
            {
                let amap: BTreeMap<String, AssumptionVerdict> = assumptions
                    .iter()
                    .map(|a| (a.clone(), AssumptionVerdict::Open))
                    .collect();
                (scope.clone(), exceptions.clone(), amap, false)
            } else {
                (String::new(), Vec::new(), BTreeMap::new(), false)
            }
        } else {
            // Meerdere onvergelijkbare Open-koppen -> expliciet Conflict (nooit laagste hash laten winnen!)
            let mut merged_ex = Vec::new();
            let mut amap = BTreeMap::new();
            for oid in &open_heads {
                if let DeedKind::Open {
                    exceptions,
                    assumptions,
                    ..
                } = &by_id[oid].payload.kind
                {
                    merged_ex.extend(exceptions.iter().cloned());
                    for a in assumptions {
                        amap.insert(a.clone(), AssumptionVerdict::Open);
                    }
                }
            }
            (
                "CONFLICT: meerdere concurrerende mandaten zonder causale opvolging".into(),
                merged_ex,
                amap,
                true,
            )
        };

        // Verwerk actieve Heropen-daden: een Heropen is alleen nog actief als géén geldige Sluit hem als voorouder heeft!
        let mut active_reopens = Vec::new();
        for &rid in &valid_reopens {
            let superseded_by_close = close_heads.iter().any(|&cid| {
                !softened.contains(&cid) && ancestors_of(cid, &by_id).contains(&rid)
            });
            if !superseded_by_close {
                active_reopens.push(rid);
                if let DeedKind::Heropen {
                    affected_assumption,
                    verdict,
                    ..
                } = &by_id[&rid].payload.kind
                {
                    assumptions.insert(affected_assumption.clone(), *verdict);
                }
            }
        }

        let open_softened =
            open_heads.is_empty() || open_heads.iter().any(|id| softened.contains(id));
        let active_valid_closes: Vec<ContentHash> = close_heads
            .iter()
            .copied()
            .filter(|id| !softened.contains(id))
            .collect();

        let status = if open_conflict || active_valid_closes.len() > 1 {
            WorkPartStatus::Conflict
        } else if open_softened {
            WorkPartStatus::Verzacht
        } else if !active_reopens.is_empty() {
            WorkPartStatus::Heropend
        } else if active_valid_closes.len() == 1 && has_execution_witness {
            WorkPartStatus::Afgerond
        } else if !close_heads.is_empty() && active_valid_closes.is_empty() {
            // Sluit steunde op herroepen bewijs -> verzacht!
            WorkPartStatus::Verzacht
        } else {
            WorkPartStatus::Open
        };

        views.insert(
            wp.clone(),
            WorkPartView {
                work_part: wp,
                status,
                scope,
                exceptions,
                assumptions,
                active_open_heads: open_heads,
                active_close_heads: active_valid_closes,
                revoked_deeds: revoked_for_wp,
                has_euro_span,
            },
        );
    }

    views
}
