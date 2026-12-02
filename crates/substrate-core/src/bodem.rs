#![forbid(unsafe_code)]

use crate::atlas::{AnchorCellDelta, SelectionDiagram, TidalAtlas};
use crate::hash::ContentHash;
use crate::lattice::Cent;
use crate::stofwisseling::RecoveryReserve;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum BodemError {
    #[error("kegel-doorsnede zou tegenstrijdig worden (as {axis} heeft al tegengestelde richting)")]
    ConflictingDirection { axis: String },
    #[error("ongeldige lege asnaam")]
    EmptyAxisName,
    #[error("as staat op braakveld (anti-Goodhart): direct optimaliseren geweigerd voor {0}")]
    FallowAxisBlocked(String),
    #[error("actieve kompas-as kan niet braak gelegd worden om dominantie te forceren: {0}")]
    CannotFallowActiveAxis(String),
    #[error("heropeningsonderzoek mist onafhankelijke financier of heeft belangenconflict met de maker")]
    ConflictOfInterestFunding,
    #[error("heropeningspetitie is al eerder verwerkt (replay geweigerd)")]
    DuplicatePetition,
    #[error("ongeldig of leeg petitie-ID")]
    InvalidPetitionId,
    #[error("herstelreserve weigerde ongeldig bedrag: {0}")]
    Reserve(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AxisDirection {
    HigherIsBetter,
    LowerIsBetter,
}

fn normalize_axis(name: &str) -> Result<String, BodemError> {
    let n = name.trim().to_lowercase();
    if n.is_empty() {
        return Err(BodemError::EmptyAxisName);
    }
    Ok(n)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CriterionCone {
    pub genealogy_id: String,
    pub axes: BTreeMap<String, AxisDirection>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PartialOrder {
    ADominatesB,
    BDominatesA,
    Equivalent,
    Incomparable,
}

/// Sport 7: Het Platonisch Kompas als strikte partiële orde (`K = intersect(K_i)`).
/// Verhard na Gate 2 P0 #6:
/// - GEEN `Deserialize` bypass (private velden, niet via kale JSON te vervalsen).
/// - Normaliseert asnamen (`trim().to_lowercase()`).
/// - `advance_generation` weigert omkering van een bestaande as (draaien NOOIT mogelijk!).
/// - `compare` geeft `Incomparable` bij elke ontbrekende meting (weglaten wint NOOIT!) én bij braak-assen!
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PlatonischKompas {
    generation: u64,
    active_axes: BTreeMap<String, AxisDirection>,
    independent_genealogies: BTreeSet<String>,
    fallow_axes: BTreeSet<String>,
}

impl PlatonischKompas {
    pub fn from_initial_cone(cone: CriterionCone) -> Result<Self, BodemError> {
        let mut norm_axes = BTreeMap::new();
        for (k, v) in cone.axes {
            let nk = normalize_axis(&k)?;
            if norm_axes.get(&nk).is_some_and(|d| *d != v) {
                return Err(BodemError::ConflictingDirection { axis: nk });
            }
            norm_axes.insert(nk, v);
        }
        let mut gens = BTreeSet::new();
        gens.insert(cone.genealogy_id.trim().to_lowercase());
        Ok(Self {
            generation: 1,
            active_axes: norm_axes,
            independent_genealogies: gens,
            fallow_axes: BTreeSet::new(),
        })
    }

    pub fn generation(&self) -> u64 {
        self.generation
    }

    pub fn independent_count(&self) -> usize {
        self.independent_genealogies.len()
    }

    pub fn active_axes(&self) -> &BTreeMap<String, AxisDirection> {
        &self.active_axes
    }

    #[must_use = "kompas-doorsnede moet worden gecontroleerd"]
    pub fn doorsnede(&mut self, incoming: CriterionCone) -> Result<(), BodemError> {
        let mut incoming_norm: BTreeMap<String, AxisDirection> = BTreeMap::new();
        for (axis, dir) in incoming.axes {
            let na = normalize_axis(&axis)?;
            if incoming_norm.get(&na).is_some_and(|d| *d != dir) {
                return Err(BodemError::ConflictingDirection { axis: na });
            }
            if let Some(existing) = self.active_axes.get(&na)
                && *existing != dir
            {
                return Err(BodemError::ConflictingDirection { axis: na });
            }
            incoming_norm.insert(na, dir);
        }
        self.independent_genealogies
            .insert(incoming.genealogy_id.trim().to_lowercase());
        for (na, dir) in incoming_norm {
            self.active_axes.entry(na).or_insert(dir);
        }
        Ok(())
    }

    pub fn mark_fallow(&mut self, axis: impl Into<String>) -> Result<(), BodemError> {
        let na = normalize_axis(&axis.into())?;
        if self.active_axes.contains_key(&na) {
            return Err(BodemError::CannotFallowActiveAxis(na));
        }
        self.fallow_axes.insert(na);
        Ok(())
    }

    pub fn assert_not_fallow(&self, axis: &str) -> Result<(), BodemError> {
        let na = normalize_axis(axis)?;
        if self.fallow_axes.contains(&na) {
            return Err(BodemError::FallowAxisBlocked(na));
        }
        Ok(())
    }

    /// Strikte Pareto-partiële orde over niet-braakliggende actieve assen.
    /// - Ontbreekt een meting op één van beide kanten -> direct `Incomparable` (verzwijgen wint NOOIT!).
    /// - Als een braakas in de invoer voorkomt als enige onderscheider -> blijft `Incomparable`.
    #[must_use]
    pub fn compare(&self, a: &BTreeMap<String, i64>, b: &BTreeMap<String, i64>) -> PartialOrder {
        let a_norm: BTreeMap<String, i64> = a
            .iter()
            .map(|(k, &v)| (k.trim().to_lowercase(), v))
            .collect();
        let b_norm: BTreeMap<String, i64> = b
            .iter()
            .map(|(k, &v)| (k.trim().to_lowercase(), v))
            .collect();

        let mut a_better = false;
        let mut b_better = false;
        for (axis, dir) in &self.active_axes {
            if self.fallow_axes.contains(axis) {
                continue;
            }
            let (Some(&va), Some(&vb)) = (a_norm.get(axis), b_norm.get(axis)) else {
                return PartialOrder::Incomparable;
            };
            match dir {
                AxisDirection::HigherIsBetter => {
                    if va > vb {
                        a_better = true;
                    } else if vb > va {
                        b_better = true;
                    }
                }
                AxisDirection::LowerIsBetter => {
                    if va < vb {
                        a_better = true;
                    } else if vb < va {
                        b_better = true;
                    }
                }
            }
        }
        match (a_better, b_better) {
            (false, false) => PartialOrder::Equivalent,
            (true, false) => PartialOrder::ADominatesB,
            (false, true) => PartialOrder::BDominatesA,
            (true, true) => PartialOrder::Incomparable,
        }
    }

    /// Nieuwe generatie na geverifieerde heropening: kan uitbreiden/krimpen, NOOIT een bestaande as omdraaien!
    pub fn advance_generation(
        &self,
        extra_axis: Option<(String, AxisDirection)>,
    ) -> Result<Self, BodemError> {
        let mut next = self.clone();
        next.generation += 1;
        if let Some((k, v)) = extra_axis {
            let nk = normalize_axis(&k)?;
            if next.active_axes.get(&nk).is_some_and(|d| *d != v) {
                return Err(BodemError::ConflictingDirection { axis: nk });
            }
            next.active_axes.insert(nk, v);
        }
        Ok(next)
    }
}

/// Petitie van een benadeelde derde (bevat GEEN eigen oordeel over causaal verband!).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReopenPetition {
    pub petition_id: String,
    pub old_return_code: String,
    pub claimant_community: String,
    pub maker_departed: bool,
    pub imminent_harm_protection_cost: Cent,
    pub investigation_funder: String,
    pub original_maker: String,
}

/// Afzonderlijk oordeel van een onafhankelijke onderzoeker (Gate 2 P0 #5: indiener bevestigt nooit zichzelf!).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InvestigationVerdict {
    pub investigator: String,
    pub causal_link_confirmed: bool,
    pub new_atlas_pattern: Option<SelectionDiagram>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReopenOutcome {
    pub temporary_protection_granted: Cent,
    pub reserve_shortfall: Cent,
    pub independent_investigation_funded: bool,
    pub atlas_updated: bool,
    pub compass_generation: u64,
    pub audit_hash: ContentHash,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReopenStage {
    ProtectedPendingInvestigation,
    Finalized,
}

#[derive(Debug, Clone)]
struct StoredReopenEntry {
    stage: ReopenStage,
    petition: ReopenPetition,
    granted: Cent,
    shortfall: Cent,
}

/// Register van heropeningspetities op `petition_id` (Codex Gate 2 & Final Sign-off!).
/// - Bewaart de oorspronkelijke Fase-1 petitie onveranderlijk zodat Fase 2 altijd toetst tegen de echte
///   oorspronkelijke indiener en maker (voorkomt naamwisseling tussen Fase 1 en Fase 2!).
/// - Voorkomt dat dezelfde zaak tweemaal geld uit de reserve trekt.
#[derive(Debug, Default)]
pub struct ReopenLedger {
    petitions: BTreeMap<String, StoredReopenEntry>,
}

impl ReopenLedger {
    pub fn new() -> Self {
        Self::default()
    }

    /// Fase 1: verleent onmiddellijke tijdelijke bescherming op `petition_id` vóórdat het onderzoek is afgerond.
    pub fn grant_immediate_protection(
        &mut self,
        petition: &ReopenPetition,
        reserve: &mut RecoveryReserve,
    ) -> Result<(Cent, Cent), BodemError> {
        let pid = petition.petition_id.trim();
        if pid.is_empty() {
            return Err(BodemError::InvalidPetitionId);
        }
        let funder = petition.investigation_funder.trim();
        let maker = petition.original_maker.trim();
        if funder.is_empty() || funder.eq_ignore_ascii_case(maker) {
            return Err(BodemError::ConflictOfInterestFunding);
        }
        if self.petitions.contains_key(pid) {
            return Err(BodemError::DuplicatePetition);
        }
        let (granted, shortfall) = reserve
            .disburse_up_to(petition.imminent_harm_protection_cost)
            .map_err(|e| BodemError::Reserve(e.to_string()))?;
        self.petitions.insert(
            pid.to_string(),
            StoredReopenEntry {
                stage: ReopenStage::ProtectedPendingInvestigation,
                petition: petition.clone(),
                granted,
                shortfall,
            },
        );
        Ok((granted, shortfall))
    }

    /// Fase 2: verwerkt het onafhankelijke onderzoeksoordeel voor een eerder beschermde petitie.
    /// Toetst altijd tegen de opgeslagen Fase-1 petitie (negeert/weigert tussentijdse mutatie!).
    pub fn finalize_investigation(
        &mut self,
        petition: &ReopenPetition,
        verdict: &InvestigationVerdict,
        atlas: &mut TidalAtlas,
        compass: &PlatonischKompas,
        new_axis_on_confirm: Option<(String, AxisDirection)>,
    ) -> Result<(ReopenOutcome, PlatonischKompas), BodemError> {
        let pid = petition.petition_id.trim();
        let Some(entry) = self.petitions.get(pid).cloned() else {
            return Err(BodemError::InvalidPetitionId);
        };
        if entry.stage == ReopenStage::Finalized {
            return Err(BodemError::DuplicatePetition);
        }
        if entry.petition != *petition {
            return Err(BodemError::InvalidPetitionId);
        }
        let maker = entry.petition.original_maker.trim();
        let claimant = entry.petition.claimant_community.trim();
        let inv = verdict.investigator.trim();
        if inv.is_empty() || inv.eq_ignore_ascii_case(maker) || inv.eq_ignore_ascii_case(claimant) {
            return Err(BodemError::ConflictOfInterestFunding);
        }

        let next_compass = if verdict.causal_link_confirmed {
            compass.advance_generation(new_axis_on_confirm.clone())?
        } else {
            compass.clone()
        };

        let audit_hash = ContentHash::of_canonical(
            "right-to-reopen",
            &(
                pid,
                &entry.petition.old_return_code,
                verdict,
                next_compass.generation(),
                &new_axis_on_confirm,
            ),
        )
        .expect("canonical reopen audit");

        if let Some(stored) = self.petitions.get_mut(pid) {
            stored.stage = ReopenStage::Finalized;
        }

        let mut atlas_updated = false;
        if verdict.causal_link_confirmed
            && let Some(diag) = &verdict.new_atlas_pattern
        {
            atlas.record_reopened_counterexample(AnchorCellDelta {
                rosetta_anchor_id: "r-herstel".into(),
                positive_cases: 0,
                counterexamples: 1,
                diagram: Some(diag.clone()),
            });
            atlas_updated = true;
        }

        Ok((
            ReopenOutcome {
                temporary_protection_granted: entry.granted,
                reserve_shortfall: entry.shortfall,
                independent_investigation_funded: true,
                atlas_updated,
                compass_generation: next_compass.generation(),
                audit_hash,
            },
            next_compass,
        ))
    }

    /// Gecombineerde helper voor tests/bewijsbank: voert Fase 1 (directe bescherming) + Fase 2 (oordeel) uit,
    /// en valideert onafhankelijkheid + kompas-as VÓÓRdat de reserve wordt aangesproken.
    #[must_use = "heropeningsuitkomst moet worden gecontroleerd"]
    pub fn execute_right_to_reopen(
        &mut self,
        petition: &ReopenPetition,
        verdict: &InvestigationVerdict,
        reserve: &mut RecoveryReserve,
        atlas: &mut TidalAtlas,
        compass: &PlatonischKompas,
        new_axis_on_confirm: Option<(String, AxisDirection)>,
    ) -> Result<(ReopenOutcome, PlatonischKompas), BodemError> {
        let maker = petition.original_maker.trim();
        let inv = verdict.investigator.trim();
        if inv.is_empty()
            || inv.eq_ignore_ascii_case(maker)
            || inv.eq_ignore_ascii_case(petition.claimant_community.trim())
        {
            return Err(BodemError::ConflictOfInterestFunding);
        }
        if verdict.causal_link_confirmed {
            let _ = compass.advance_generation(new_axis_on_confirm.clone())?;
        }
        self.grant_immediate_protection(petition, reserve)?;
        self.finalize_investigation(petition, verdict, atlas, compass, new_axis_on_confirm)
    }
}
