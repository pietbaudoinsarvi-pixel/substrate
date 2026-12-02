#![forbid(unsafe_code)]

use crate::hash::{ContentHash, HashError, to_canonical_json_bytes};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum AtlasError {
    #[error("overdrachtsclaim geweigerd: selectiediagram moet expliciet een lokale toets en selectieknopen benoemen")]
    MissingRequiredLocalTest,
    #[error("rekenkundige overflow in Atlas-cel")]
    Overflow,
    #[error("canoniseringsfout in Atlas: {0}")]
    Hash(#[from] HashError),
}

/// Pearl & Bareinboim selectiediagram met private velden + `#[serde(try_from)]` (Gate 2 P1 #7!).
/// Een overdrachtsclaim zonder expliciete lokale toets kan noch via Rust noch via JSON bestaan.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "RawSelectionDiagram")]
pub struct SelectionDiagram {
    pattern_id: String,
    source_context: String,
    target_context: String,
    selection_nodes: Vec<String>,
    required_local_test: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawSelectionDiagram {
    pattern_id: String,
    source_context: String,
    target_context: String,
    selection_nodes: Vec<String>,
    required_local_test: String,
}

impl TryFrom<RawSelectionDiagram> for SelectionDiagram {
    type Error = AtlasError;
    fn try_from(r: RawSelectionDiagram) -> Result<Self, Self::Error> {
        Self::try_new(
            r.pattern_id,
            r.source_context,
            r.target_context,
            r.selection_nodes,
            r.required_local_test,
        )
    }
}

impl SelectionDiagram {
    #[must_use = "selectiediagram-validatie moet worden gecontroleerd"]
    pub fn try_new(
        pattern_id: impl Into<String>,
        source_context: impl Into<String>,
        target_context: impl Into<String>,
        mut selection_nodes: Vec<String>,
        required_local_test: impl Into<String>,
    ) -> Result<Self, AtlasError> {
        let test = required_local_test.into().trim().to_string();
        selection_nodes.retain(|n| !n.trim().is_empty());
        if test.is_empty() || selection_nodes.is_empty() {
            return Err(AtlasError::MissingRequiredLocalTest);
        }
        selection_nodes.sort();
        selection_nodes.dedup();
        Ok(Self {
            pattern_id: pattern_id.into(),
            source_context: source_context.into(),
            target_context: target_context.into(),
            selection_nodes,
            required_local_test: test,
        })
    }

    pub fn pattern_id(&self) -> &str {
        &self.pattern_id
    }

    pub fn required_local_test(&self) -> &str {
        &self.required_local_test
    }
}

/// Optelbare ankercel-bijdrage op een openbaar Rosetta-anker (zonder bedrijfsgeheimen).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AnchorCellDelta {
    pub rosetta_anchor_id: String,
    pub positive_cases: u64,
    pub counterexamples: u64,
    pub diagram: Option<SelectionDiagram>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PublishedAnchorCell {
    pub positive_cases: u64,
    pub counterexamples: u64,
}

/// Publieke, volledig herkomstloze getij-snapshot van de Begrensde Open Atlas.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AtlasSnapshot {
    pub tide_epoch: u64,
    pub cells: BTreeMap<String, PublishedAnchorCell>,
    pub selection_diagrams: Vec<SelectionDiagram>,
}

impl AtlasSnapshot {
    pub fn canonical_bytes(&self) -> Result<Vec<u8>, AtlasError> {
        Ok(to_canonical_json_bytes(self)?)
    }

    pub fn snapshot_hash(&self) -> Result<ContentHash, AtlasError> {
        Ok(ContentHash::of_canonical("atlas-tide-snapshot", self)?)
    }
}

/// Sport 5: Begrensde Open Atlas op het getij.
/// - Bevestigde heropenings-tegenvoorbeelden leven in een eigen, niet door deelnemers wisbaar veld (Gate 2 P0 #5!).
/// - Optionele `min_k_contributors` drempel (Grok Gate 2 #4): onderdrukt cellen met minder dan `k`
///   afzonderlijke actieve bijdragers zodat het verschil van twee getijen nooit één vertrekkend bedrijf onthult.
/// - Gebruikt `checked_add` i.p.v. stille `saturating_add`.
#[derive(Debug, Clone)]
pub struct TidalAtlas {
    tide_epoch: u64,
    min_k_contributors: usize,
    active_contributions: BTreeMap<String, Vec<AnchorCellDelta>>,
    reopened_counterexamples: Vec<AnchorCellDelta>,
}

impl Default for TidalAtlas {
    fn default() -> Self {
        Self {
            tide_epoch: 0,
            min_k_contributors: 1,
            active_contributions: BTreeMap::new(),
            reopened_counterexamples: Vec::new(),
        }
    }
}

impl TidalAtlas {
    pub fn new() -> Self {
        Self::default()
    }

    /// Maakt een Atlas met k-anonimiteitsdrempel per ankercel (`k >= 1`).
    /// Bij `k >= 2` wordt een vrijwillige cel pas gepubliceerd zodra minstens `k` verschillende deelnemers eraan bijdroegen.
    pub fn with_min_k_contributors(min_k: usize) -> Self {
        Self {
            min_k_contributors: min_k.max(1),
            ..Self::default()
        }
    }

    pub fn submit_contribution(&mut self, participant_id: &str, delta: AnchorCellDelta) {
        self.active_contributions
            .entry(participant_id.to_string())
            .or_default()
            .push(delta);
    }

    /// Bevestigde heropening uit Sport 7: kan NOOIT via `withdraw_participant` worden gewist!
    pub fn record_reopened_counterexample(&mut self, delta: AnchorCellDelta) {
        self.reopened_counterexamples.push(delta);
    }

    /// Volledige terugtrekking van vrijwillige bedrijfsbijdragen: op het volgende getij verdwijnt elk spoor.
    pub fn withdraw_participant(&mut self, participant_id: &str) -> bool {
        self.active_contributions.remove(participant_id).is_some()
    }

    /// Bouwt de canonieke publieke snapshot op het volgende getij:
    /// - Vrijwillige bedrijfsbijdragen worden STRIKT alleen opgenomen zodra een ankercel >= `min_k_contributors`
    ///   afzonderlijke vrijwillige deelnemers heeft (een heropening heft de k-drempel voor vrijwillige bijdragen NOOIT op!).
    /// - Bevestigde heropenings-tegenvoorbeelden uit Sport 7 worden altijd gepubliceerd zonder vrijwillige data te lekken.
    pub fn publish_tide_snapshot(&self) -> Result<AtlasSnapshot, AtlasError> {
        let mut vol_cells: BTreeMap<String, PublishedAnchorCell> = BTreeMap::new();
        let mut vol_contributors: BTreeMap<String, std::collections::BTreeSet<String>> =
            BTreeMap::new();
        let mut vol_diagrams: BTreeMap<String, Vec<SelectionDiagram>> = BTreeMap::new();

        for (participant, deltas) in &self.active_contributions {
            for d in deltas {
                vol_contributors
                    .entry(d.rosetta_anchor_id.clone())
                    .or_default()
                    .insert(participant.clone());
                let entry = vol_cells
                    .entry(d.rosetta_anchor_id.clone())
                    .or_insert(PublishedAnchorCell {
                        positive_cases: 0,
                        counterexamples: 0,
                    });
                entry.positive_cases = entry
                    .positive_cases
                    .checked_add(d.positive_cases)
                    .ok_or(AtlasError::Overflow)?;
                entry.counterexamples = entry
                    .counterexamples
                    .checked_add(d.counterexamples)
                    .ok_or(AtlasError::Overflow)?;
                if let Some(diag) = &d.diagram {
                    vol_diagrams
                        .entry(d.rosetta_anchor_id.clone())
                        .or_default()
                        .push(diag.clone());
                }
            }
        }

        let mut cells: BTreeMap<String, PublishedAnchorCell> = BTreeMap::new();
        let mut diagrams: Vec<SelectionDiagram> = Vec::new();

        for (anchor, c) in vol_cells {
            let k_ok = vol_contributors
                .get(&anchor)
                .map(|s| s.len() >= self.min_k_contributors)
                .unwrap_or(false);
            if k_ok && (c.positive_cases > 0 || c.counterexamples > 0) {
                cells.insert(anchor.clone(), c);
                if let Some(ds) = vol_diagrams.get(&anchor) {
                    diagrams.extend(ds.iter().cloned());
                }
            }
        }

        for d in &self.reopened_counterexamples {
            let entry = cells
                .entry(d.rosetta_anchor_id.clone())
                .or_insert(PublishedAnchorCell {
                    positive_cases: 0,
                    counterexamples: 0,
                });
            entry.positive_cases = entry
                .positive_cases
                .checked_add(d.positive_cases)
                .ok_or(AtlasError::Overflow)?;
            entry.counterexamples = entry
                .counterexamples
                .checked_add(d.counterexamples)
                .ok_or(AtlasError::Overflow)?;
            if let Some(diag) = &d.diagram {
                diagrams.push(diag.clone());
            }
        }

        cells.retain(|_, c| c.positive_cases > 0 || c.counterexamples > 0);
        diagrams.sort();
        diagrams.dedup();

        Ok(AtlasSnapshot {
            tide_epoch: self.tide_epoch,
            cells,
            selection_diagrams: diagrams,
        })
    }

    pub fn advance_tide(&mut self) -> Result<AtlasSnapshot, AtlasError> {
        self.tide_epoch = self.tide_epoch.checked_add(1).ok_or(AtlasError::Overflow)?;
        self.publish_tide_snapshot()
    }
}
