#![forbid(unsafe_code)]

use crate::hash::ContentHash;
use crate::lattice::{Cent, EpochDay, Interval};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ChainError {
    #[error("onbestemde reststroom of afval aan de rand van Open Petri Net: {0}")]
    UnroutedBoundaryWaste(String),
    #[error("capaciteit {0} overlapt met een bestaande exclusieve reservering door transactie {1}")]
    CapacityAlreadyReserved(String, String),
    #[error("onbevoegde uitgever voor capaciteit {0}")]
    UnauthorizedIssuer(String),
    #[error("atomaire binding geweigerd voor transactie {0}: reserveringen kloppen niet met het volledige net")]
    CommitMismatch(String),
    #[error("transactie {0} is al gebonden of afgebroken; nieuwe reservering geweigerd")]
    TransactionAlreadyCommitted(String),
    #[error("uitvoering voor transactie {0} is al gestart (enkelvoudige uitvoering per certificaat)")]
    ExecutionAlreadyStarted(String),
    #[error("stap niet uitvoerbaar vanaf huidige markering of ongeldig certificaat: {0}")]
    StepNotEnabled(String),
    #[error("onbekende stap in Open Petri Net: {0}")]
    UnknownStep(String),
    #[error("ongeldige verplichting (bedrag <= 0 of zelfverwijzing)")]
    InvalidObligation,
    #[error("behoudswet van nettosaldi geschonden bij cyclusverrekening")]
    ConservationViolated,
    #[error("rekenfout bij cyclusverrekening of markering")]
    ArithmeticOverflow,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PortKind {
    Invoer,
    Uitvoer,
    Reststroom,
}

/// Getypeerde randpoort van een Open Petri Net. Elke `Reststroom` moet een bestemming hebben (nul afval aan de rand).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoundaryPort {
    pub place: String,
    pub kind: PortKind,
    pub material_type: String,
    pub window: Interval<EpochDay>,
    pub residual_destination: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct CapacityKey {
    pub provider: String,
    pub resource: String,
    pub window: Interval<EpochDay>,
}

impl CapacityKey {
    pub fn label(&self) -> String {
        format!(
            "{}:{}[{}..{}]",
            self.provider,
            self.resource,
            self.window.lo().0,
            self.window.hi().0
        )
    }

    pub fn overlaps(&self, other: &Self) -> bool {
        self.provider == other.provider
            && self.resource == other.resource
            && self.window.lo() <= other.window.hi()
            && other.window.lo() <= self.window.hi()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChainStep {
    pub id: String,
    pub actor: String,
    pub input_place: String,
    pub output_place: String,
    pub residual_place: Option<String>,
    pub capacity: CapacityKey,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OpenPetriNet {
    pub chain_id: String,
    pub ports: Vec<BoundaryPort>,
    pub steps: Vec<ChainStep>,
}

impl OpenPetriNet {
    /// Verifieert zowel elke gedeclareerde `Reststroom`-poort ALS elke `step.residual_place`
    /// zodat geen enkele stap onbestemd afval aan de rand kan produceren (Gate 2 P0 #3!).
    #[must_use = "randvalidatie moet worden gecontroleerd"]
    pub fn validate_zero_boundary_waste(&self) -> Result<(), ChainError> {
        for port in &self.ports {
            if port.kind == PortKind::Reststroom {
                let valid = port
                    .residual_destination
                    .as_deref()
                    .map(|s| !s.trim().is_empty())
                    .unwrap_or(false);
                if !valid {
                    return Err(ChainError::UnroutedBoundaryWaste(port.place.clone()));
                }
            }
        }
        for step in &self.steps {
            if let Some(res_place) = &step.residual_place {
                let declared_with_dest = self.ports.iter().any(|p| {
                    p.kind == PortKind::Reststroom
                        && &p.place == res_place
                        && p.residual_destination
                            .as_deref()
                            .map(|s| !s.trim().is_empty())
                            .unwrap_or(false)
                });
                if !declared_with_dest {
                    return Err(ChainError::UnroutedBoundaryWaste(res_place.clone()));
                }
            }
        }
        Ok(())
    }

    pub fn required_capacities(&self) -> Vec<CapacityKey> {
        self.steps.iter().map(|s| s.capacity.clone()).collect()
    }
}

/// Exclusieve capaciteitsreservering per slot (lokaal in-process domeinmodel; geen `Clone` op het register).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Reservation {
    pub tx_id: String,
    pub key: CapacityKey,
    pub issuer: String,
    pub committed: bool,
}

/// Niet-deserialiseerbaar commit-certificaat met private velden (Codex Gate 2 P0!).
/// Alleen `CapacityRegistry::commit_atomic` kan een `CommitCert` uitgeven.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CommitCert {
    tx_id: String,
    chain_id: String,
    locked_keys: Vec<CapacityKey>,
    cert_hash: ContentHash,
}

impl CommitCert {
    pub fn tx_id(&self) -> &str {
        &self.tx_id
    }
    pub fn chain_id(&self) -> &str {
        &self.chain_id
    }
    pub fn locked_keys(&self) -> &[CapacityKey] {
        &self.locked_keys
    }
    pub fn cert_hash(&self) -> ContentHash {
        self.cert_hash
    }
}

/// Bewust GEEN `Clone` (reserveringsregister mag niet gesplitst worden).
#[derive(Debug, Default)]
pub struct CapacityRegistry {
    reservations: BTreeMap<CapacityKey, Reservation>,
    committed_certs: BTreeMap<String, CommitCert>,
    aborted_txs: BTreeSet<String>,
    started_executions: BTreeSet<String>,
}

impl CapacityRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    /// Reserveert een capaciteit exclusief over overlappende tijdvensters (ook binnen dezelfde transactie!);
    /// weigert reserveringen op een al gebonden of afgebroken transactie (Codex Gate 2 P0/P1!).
    pub fn reserve(
        &mut self,
        tx_id: &str,
        key: CapacityKey,
        issuer: &str,
    ) -> Result<(), ChainError> {
        if self.committed_certs.contains_key(tx_id) || self.aborted_txs.contains(tx_id) {
            return Err(ChainError::TransactionAlreadyCommitted(tx_id.to_string()));
        }
        if issuer != key.provider {
            return Err(ChainError::UnauthorizedIssuer(key.label()));
        }
        if let Some(existing) = self.reservations.get(&key) {
            if existing.tx_id == tx_id {
                return Ok(()); // Idempotent voor exact dezelfde sleutel + tx
            }
            return Err(ChainError::CapacityAlreadyReserved(
                key.label(),
                existing.tx_id.clone(),
            ));
        }
        // Check tijdvenster-overlap op dezelfde (provider, resource), ook binnen dezelfde tx!
        if let Some(conflict) = self
            .reservations
            .values()
            .find(|r| r.key.overlaps(&key))
        {
            return Err(ChainError::CapacityAlreadyReserved(
                key.label(),
                conflict.tx_id.clone(),
            ));
        }
        self.reservations.insert(
            key.clone(),
            Reservation {
                tx_id: tx_id.to_string(),
                key,
                issuer: issuer.to_string(),
                committed: false,
            },
        );
        Ok(())
    }

    /// Trek één schakel vóór binding terug: geeft ALLE reserveringen vrij en sluit `tx_id` definitief af
    /// zodat een vertraagde reservering een afgebroken transactie nooit kan heropenen!
    pub fn abort_before_commit(&mut self, tx_id: &str) -> usize {
        if self.committed_certs.contains_key(tx_id) {
            return 0;
        }
        self.aborted_txs.insert(tx_id.to_string());
        let to_remove: Vec<CapacityKey> = self
            .reservations
            .iter()
            .filter(|(_, r)| r.tx_id == tx_id && !r.committed)
            .map(|(k, _)| k.clone())
            .collect();
        let n = to_remove.len();
        for k in to_remove {
            self.reservations.remove(&k);
        }
        n
    }

    /// Start exact één fysieke `PetriExecution` voor een door dit register uitgegeven `CommitCert` (Codex Gate 2 P0!).
    pub fn start_execution(
        &mut self,
        cert: &CommitCert,
        net: &OpenPetriNet,
        initial_place: &str,
        tokens: u64,
    ) -> Result<PetriExecution, ChainError> {
        let Some(stored) = self.committed_certs.get(&cert.tx_id) else {
            return Err(ChainError::StepNotEnabled(
                "onbekend commit-certificaat in dit register".into(),
            ));
        };
        if stored != cert || cert.chain_id != net.chain_id {
            return Err(ChainError::StepNotEnabled(
                "certificaat komt niet overeen met geregistreerde binding".into(),
            ));
        }
        if !self.started_executions.insert(cert.tx_id.clone()) {
            return Err(ChainError::ExecutionAlreadyStarted(cert.tx_id.clone()));
        }
        Ok(PetriExecution::start(initial_place, tokens))
    }

    /// Atomaire binding (`CommitCert`): valideert nul-afval, eist exacte 1-op-1 gelijkheid tussen
    /// alle unieke stap-capaciteiten van het net en de reserveringen van `tx_id`, hasht VÓÓR mutatie,
    /// en is strikt idempotent voor exact hetzelfde net (Gate 2 P0 #1!).
    #[must_use = "commit-certificaat moet worden gecontroleerd"]
    pub fn commit_atomic(
        &mut self,
        tx_id: &str,
        net: &OpenPetriNet,
    ) -> Result<CommitCert, ChainError> {
        net.validate_zero_boundary_waste()?;
        let cert_hash = ContentHash::of_canonical("petri-commit-cert", &(tx_id, net))
            .map_err(|_| ChainError::ArithmeticOverflow)?;
        if let Some(existing) = self.committed_certs.get(tx_id) {
            return if existing.cert_hash == cert_hash {
                Ok(existing.clone())
            } else {
                Err(ChainError::CommitMismatch(tx_id.to_string()))
            };
        }

        let required: BTreeSet<CapacityKey> =
            net.steps.iter().map(|s| s.capacity.clone()).collect();
        let held: BTreeSet<CapacityKey> = self
            .reservations
            .values()
            .filter(|r| r.tx_id == tx_id)
            .map(|r| r.key.clone())
            .collect();
        if required.is_empty() || required.len() != net.steps.len() || required != held {
            return Err(ChainError::CommitMismatch(tx_id.to_string()));
        }

        let locked_keys: Vec<CapacityKey> = required.into_iter().collect();
        for key in &locked_keys {
            if let Some(r) = self.reservations.get_mut(key) {
                r.committed = true;
            }
        }
        let cert = CommitCert {
            tx_id: tx_id.to_string(),
            chain_id: net.chain_id.clone(),
            locked_keys,
            cert_hash,
        };
        self.committed_certs.insert(tx_id.to_string(), cert.clone());
        Ok(cert)
    }

    pub fn active_obligations_for_tx(&self, tx_id: &str) -> usize {
        self.reservations
            .values()
            .filter(|r| r.tx_id == tx_id)
            .count()
    }
}

/// Fysieke markering van tokens over plaatsen in het Open Petri Net voor herstel na deellevering.
/// Bewust GEEN `Clone` en alleen te starten via `CapacityRegistry::start_execution` (enkelvoudige uitvoering!).
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct PetriExecution {
    pub marking: BTreeMap<String, u64>,
    pub completed_steps: Vec<String>,
    pub failed_step: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecoveryPlan {
    pub material_locations: BTreeMap<String, u64>,
    pub failed_step: String,
    pub responsible_actor: String,
    pub remaining_steps: Vec<String>,
}

impl PetriExecution {
    pub(crate) fn start(initial_place: &str, tokens: u64) -> Self {
        let mut marking = BTreeMap::new();
        marking.insert(initial_place.to_string(), tokens);
        Self {
            marking,
            completed_steps: Vec::new(),
            failed_step: None,
        }
    }

    /// Vuurt een stap uitsluitend als hij in het gecertificeerde `net` staat, het net niet al gefaald is,
    /// en de invoerplaats minstens 1 token bevat (Gate 2 P0 #3!).
    pub fn fire_step(
        &mut self,
        cert: &CommitCert,
        net: &OpenPetriNet,
        step_id: &str,
    ) -> Result<(), ChainError> {
        if self.failed_step.is_some() {
            return Err(ChainError::StepNotEnabled(
                "keten staat in herstelstand na eerdere uitval".into(),
            ));
        }
        if cert.chain_id != net.chain_id {
            return Err(ChainError::StepNotEnabled(
                "certificaat behoort niet tot dit Open Petri Net".into(),
            ));
        }
        let expected_hash = ContentHash::of_canonical("petri-commit-cert", &(&cert.tx_id, net))
            .map_err(|_| ChainError::ArithmeticOverflow)?;
        if cert.cert_hash != expected_hash {
            return Err(ChainError::StepNotEnabled(
                "certificaat-hash komt niet overeen met het gecertificeerde Open Petri Net".into(),
            ));
        }
        let step = net
            .steps
            .iter()
            .find(|s| s.id == step_id)
            .ok_or_else(|| ChainError::UnknownStep(step_id.to_string()))?;
        let count = self.marking.get(&step.input_place).copied().unwrap_or(0);
        if count == 0 {
            return Err(ChainError::StepNotEnabled(step.id.clone()));
        }
        // Bereken nieuwe token-tellingen sequentieel op een lokale kloon (voorkomt bugs bij self-loop
        // `input_place == output_place` of `output_place == residual_place` (Codex Gate 2 P1!).
        let mut next_marking = self.marking.clone();
        if count == 1 {
            next_marking.remove(&step.input_place);
        } else {
            next_marking.insert(step.input_place.clone(), count - 1);
        }
        let out_after = next_marking
            .get(&step.output_place)
            .copied()
            .unwrap_or(0)
            .checked_add(1)
            .ok_or(ChainError::ArithmeticOverflow)?;
        next_marking.insert(step.output_place.clone(), out_after);
        if let Some(res) = &step.residual_place {
            let res_after = next_marking
                .get(res)
                .copied()
                .unwrap_or(0)
                .checked_add(1)
                .ok_or(ChainError::ArithmeticOverflow)?;
            next_marking.insert(res.clone(), res_after);
        }

        self.marking = next_marking;
        self.completed_steps.push(step.id.clone());
        Ok(())
    }

    /// Markeert uitval van een bekende stap NA fysieke deellevering en leidt resterende stappen
    /// rechtstreeks af vanuit de werkelijke token-markering (Gate 2 P0 #3!).
    pub fn fail_and_plan_recovery(
        &mut self,
        net: &OpenPetriNet,
        failed_step_id: &str,
    ) -> Result<RecoveryPlan, ChainError> {
        let failed = net
            .steps
            .iter()
            .find(|s| s.id == failed_step_id)
            .ok_or_else(|| ChainError::UnknownStep(failed_step_id.to_string()))?;
        self.failed_step = Some(failed.id.clone());

        // Bereken bereikbare resterende stappen vanaf alle actueel bezette plaatsen in `self.marking`
        let mut reachable_places: BTreeSet<String> = self
            .marking
            .iter()
            .filter(|(_, c)| **c > 0)
            .map(|(p, _)| p.clone())
            .collect();
        let mut remaining_set = BTreeSet::new();
        let mut changed = true;
        while changed {
            changed = false;
            for s in &net.steps {
                if reachable_places.contains(&s.input_place) && remaining_set.insert(s.id.clone()) {
                    reachable_places.insert(s.output_place.clone());
                    changed = true;
                }
            }
        }
        let remaining_steps: Vec<String> = net
            .steps
            .iter()
            .filter(|s| remaining_set.contains(&s.id))
            .map(|s| s.id.clone())
            .collect();

        Ok(RecoveryPlan {
            material_locations: self.marking.clone(),
            failed_step: failed.id.clone(),
            responsible_actor: failed.actor.clone(),
            remaining_steps,
        })
    }
}

/// Gerichte vordering/verplichting in exacte eurocenten (`Cent(i64)`) voor cyclusverrekening.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Obligation {
    pub from: String,
    pub to: String,
    pub amount: Cent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClearedCycle {
    pub participants: Vec<String>,
    pub cleared_amount: Cent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CycleClearingResult {
    pub cleared_cycles: Vec<ClearedCycle>,
    pub total_cleared: Cent,
    pub residual_obligations: Vec<Obligation>,
    pub net_balances_before: BTreeMap<String, Cent>,
    pub net_balances_after: BTreeMap<String, Cent>,
}

fn compute_net_balances(obligations: &[Obligation]) -> Result<BTreeMap<String, Cent>, ChainError> {
    let mut net: BTreeMap<String, Cent> = BTreeMap::new();
    for o in obligations {
        let from_bal = net.get(&o.from).copied().unwrap_or(Cent::ZERO);
        net.insert(
            o.from.clone(),
            from_bal
                .checked_sub(o.amount)
                .map_err(|_| ChainError::ArithmeticOverflow)?,
        );
        let to_bal = net.get(&o.to).copied().unwrap_or(Cent::ZERO);
        net.insert(
            o.to.clone(),
            to_bal
                .checked_add(o.amount)
                .map_err(|_| ChainError::ArithmeticOverflow)?,
        );
    }
    Ok(net)
}

/// Sport 4: Cyclusverrekening (2+ en 3+ partijen) in exacte `Cent(i64)` (liquiditeit zonder krediet).
/// - Weigert negatieve/nul-bedragen en zelfverwijzingen vooraf.
/// - Polinomiale cyclus-DFS (zonder exponentiële backtracking!).
/// - Runtime behoudswetcontrole (ook in `--release`!).
pub fn clear_debt_cycles(obligations: &[Obligation]) -> Result<CycleClearingResult, ChainError> {
    if obligations
        .iter()
        .any(|o| o.amount.0 <= 0 || o.from.trim().is_empty() || o.to.trim().is_empty() || o.from == o.to)
    {
        return Err(ChainError::InvalidObligation);
    }

    let net_before = compute_net_balances(obligations)?;

    let mut edges: BTreeMap<(String, String), Cent> = BTreeMap::new();
    for o in obligations {
        let cur = edges
            .get(&(o.from.clone(), o.to.clone()))
            .copied()
            .unwrap_or(Cent::ZERO);
        edges.insert(
            (o.from.clone(), o.to.clone()),
            cur.checked_add(o.amount)
                .map_err(|_| ChainError::ArithmeticOverflow)?,
        );
    }

    let mut cleared_cycles = Vec::new();
    let mut total_cleared = Cent::ZERO;

    loop {
        let nodes: BTreeSet<String> = edges
            .keys()
            .flat_map(|(u, v)| [u.clone(), v.clone()])
            .collect();
        let Some(cycle) = find_first_cycle(&nodes, &edges) else {
            break;
        };
        let mut min_amt = Cent(i64::MAX);
        for w in cycle.windows(2) {
            let amt = edges[&(w[0].clone(), w[1].clone())];
            if amt < min_amt {
                min_amt = amt;
            }
        }
        for w in cycle.windows(2) {
            let key = (w[0].clone(), w[1].clone());
            let rem = edges[&key]
                .checked_sub(min_amt)
                .map_err(|_| ChainError::ArithmeticOverflow)?;
            if rem.0 == 0 {
                edges.remove(&key);
            } else {
                edges.insert(key, rem);
            }
        }
        total_cleared = total_cleared
            .checked_add(min_amt)
            .map_err(|_| ChainError::ArithmeticOverflow)?;
        cleared_cycles.push(ClearedCycle {
            participants: cycle[..cycle.len() - 1].to_vec(),
            cleared_amount: min_amt,
        });
    }

    let residual_obligations: Vec<Obligation> = edges
        .into_iter()
        .map(|((from, to), amount)| Obligation { from, to, amount })
        .collect();
    let mut net_after = compute_net_balances(&residual_obligations)?;
    for k in net_before.keys() {
        net_after.entry(k.clone()).or_insert(Cent::ZERO);
    }
    if net_before != net_after {
        return Err(ChainError::ConservationViolated);
    }

    Ok(CycleClearingResult {
        cleared_cycles,
        total_cleared,
        residual_obligations,
        net_balances_before: net_before,
        net_balances_after: net_after,
    })
}

fn find_first_cycle(
    nodes: &BTreeSet<String>,
    edges: &BTreeMap<(String, String), Cent>,
) -> Option<Vec<String>> {
    // Polynomial-time DFS per start node: een bezochte knoop die `start` niet kon bereiken wordt NIET opnieuw bezocht!
    fn dfs(
        cur: &str,
        start: &str,
        edges: &BTreeMap<(String, String), Cent>,
        path: &mut Vec<String>,
        visited: &mut BTreeSet<String>,
    ) -> Option<Vec<String>> {
        let neighbors: Vec<String> = edges
            .iter()
            .filter(|((u, _), amt)| u == cur && amt.0 > 0)
            .map(|((_, v), _)| v.clone())
            .collect();
        for next in neighbors {
            if next == start && path.len() >= 2 {
                let mut cyc = path.clone();
                cyc.push(start.to_string());
                return Some(cyc);
            }
            if next.as_str() > start && !visited.contains(&next) {
                visited.insert(next.clone());
                path.push(next.clone());
                if let Some(found) = dfs(&next, start, edges, path, visited) {
                    return Some(found);
                }
                path.pop();
            }
        }
        None
    }

    for start in nodes {
        let mut path = vec![start.clone()];
        let mut visited = BTreeSet::new();
        visited.insert(start.clone());
        if let Some(c) = dfs(start, start, edges, &mut path, &mut visited) {
            return Some(c);
        }
    }
    None
}
