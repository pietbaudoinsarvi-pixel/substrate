#![forbid(unsafe_code)]

use crate::deed::{Authorities, Deed, DeedKind, MembraneClass, WorkPartView, fold_deeds};
use crate::hash::{ContentHash, HashError};
use crate::lattice::{Cent, QuantityInterval, QuantityMeet};
use crate::membraan::{VerifiedPayee, is_valid_iban};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum BoundaryError {
    #[error("ongeldige daad-inhoudshash geweigerd")]
    InvalidDeedHash,
    #[error("interne daad mag nooit de grensrij oversteken")]
    InternalDeedRefused,
    #[error("daad behoort tot ander dossier ({got}, verwacht {expected})")]
    ForeignDossier { expected: String, got: String },
    #[error("dezelfde pen of afgeleide kopie geweigerd voor onafhankelijke triangulatie: {0}")]
    NotIndependent(String),
    #[error("bank-notaris blokkeerde betaling: {0}")]
    NotaryBlocked(String),
    #[error("hashfout: {0}")]
    Hash(#[from] HashError),
    #[error("opslagfout bank-notaris: {0}")]
    Storage(String),
}

/// Onafhankelijke getuige met expliciete zeggenschap (`author`), bewijsherkomst (`pen_origin`)
/// én gebonden aan exact hetzelfde bewijsdoel (`claim_target`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Witness {
    pub claim_target: ContentHash,
    pub author: String,
    pub pen_origin: String,
    pub source_hash: ContentHash,
    pub is_quoted_copy: bool,
}

/// Type-level bewijs van twee onafhankelijke getuigen zonder gemeenschappelijke pen (GEEN `Deserialize`!).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct IndependentPair {
    claim_target: ContentHash,
    first: Witness,
    second: Witness,
}

impl IndependentPair {
    #[must_use = "triangulatie moet worden gecontroleerd"]
    pub fn try_new(first: Witness, second: Witness) -> Result<Self, BoundaryError> {
        if first.claim_target != second.claim_target {
            return Err(BoundaryError::NotIndependent(
                "beide getuigen bevestigen niet exact dezelfde daad".into(),
            ));
        }
        if first.is_quoted_copy || second.is_quoted_copy {
            return Err(BoundaryError::NotIndependent(
                "een geciteerde kopie telt niet als onafhankelijke getuige".into(),
            ));
        }
        if first.author.trim().eq_ignore_ascii_case(second.author.trim()) {
            return Err(BoundaryError::NotIndependent(
                "beide getuigen hebben dezelfde auteur".into(),
            ));
        }
        if first
            .pen_origin
            .trim()
            .eq_ignore_ascii_case(second.pen_origin.trim())
        {
            return Err(BoundaryError::NotIndependent(
                "beide getuigen delen dezelfde pen of hetzelfde kanaal".into(),
            ));
        }
        if first.source_hash == second.source_hash {
            return Err(BoundaryError::NotIndependent(
                "beide getuigen verwijzen naar exact dezelfde bronbytes".into(),
            ));
        }
        let target = first.claim_target;
        Ok(Self {
            claim_target: target,
            first,
            second,
        })
    }

    pub fn claim_target(&self) -> ContentHash {
        self.claim_target
    }

    pub fn witnesses(&self) -> (&Witness, &Witness) {
        (&self.first, &self.second)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ForkAnomaly {
    pub dossier_id: String,
    pub author: String,
    pub author_seq: u64,
    pub conflicting_hashes: BTreeSet<ContentHash>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MirroredDisagreement {
    pub subject: String,
    pub condition: Option<String>,
    pub kind: QuantityMeet,
    pub left_deed: ContentHash,
    pub right_deed: ContentHash,
    pub left_value: QuantityInterval,
    pub right_value: QuantityInterval,
}

/// Sport 3: Merkle-DAG grensrij zonder centrale server, gebonden aan één `dossier_id`.
/// - Weigert `MembraneClass::Intern` en vreemde dossiers.
/// - Deserialiseert veilig via `RawBoundaryDag` -> `insert()` (nooit ongesleutelde maps!).
/// - Commutatief, associatief en idempotent bij `merge()`.
/// - Verhardt korrels uitsluitend via een geverifieerd `IndependentPair`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "RawBoundaryDag", into = "RawBoundaryDag")]
pub struct BoundaryDag {
    dossier_id: String,
    nodes: BTreeMap<ContentHash, Deed>,
    hardened_targets: BTreeSet<ContentHash>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct RawBoundaryDag {
    dossier_id: String,
    deeds: Vec<Deed>,
}

impl From<BoundaryDag> for RawBoundaryDag {
    fn from(dag: BoundaryDag) -> Self {
        Self {
            dossier_id: dag.dossier_id,
            deeds: dag.nodes.into_values().collect(),
        }
    }
}

impl TryFrom<RawBoundaryDag> for BoundaryDag {
    type Error = BoundaryError;
    fn try_from(raw: RawBoundaryDag) -> Result<Self, Self::Error> {
        let mut dag = BoundaryDag::new(raw.dossier_id);
        for d in raw.deeds {
            dag.insert(d)?;
        }
        Ok(dag)
    }
}

impl BoundaryDag {
    pub fn new(dossier_id: impl Into<String>) -> Self {
        Self {
            dossier_id: dossier_id.into(),
            nodes: BTreeMap::new(),
            hardened_targets: BTreeSet::new(),
        }
    }

    pub fn dossier_id(&self) -> &str {
        &self.dossier_id
    }

    pub fn insert(&mut self, deed: Deed) -> Result<bool, BoundaryError> {
        if !deed.verify_id() {
            return Err(BoundaryError::InvalidDeedHash);
        }
        if deed.payload.membrane != MembraneClass::Gedeeld {
            return Err(BoundaryError::InternalDeedRefused);
        }
        if deed.payload.dossier_id != self.dossier_id {
            return Err(BoundaryError::ForeignDossier {
                expected: self.dossier_id.clone(),
                got: deed.payload.dossier_id.clone(),
            });
        }
        Ok(self.nodes.insert(deed.id, deed).is_none())
    }

    /// Commutatieve, associatieve en idempotente samenvoeging (volgorde-onafhankelijk!).
    pub fn merge(&mut self, other: &Self) -> Result<(), BoundaryError> {
        if other.dossier_id != self.dossier_id {
            return Err(BoundaryError::ForeignDossier {
                expected: self.dossier_id.clone(),
                got: other.dossier_id.clone(),
            });
        }
        for deed in other.nodes.values() {
            self.insert(deed.clone())?;
        }
        for &h in &other.hardened_targets {
            if self.nodes.contains_key(&h) {
                self.hardened_targets.insert(h);
            }
        }
        Ok(())
    }

    /// Verhardt een korrel in de grensrij UITSLUITEND met twee onafhankelijke getuigen zonder gemeenschappelijke pen.
    #[must_use = "verharding moet worden gecontroleerd"]
    pub fn harden_with_triangulation(
        &mut self,
        pair: &IndependentPair,
    ) -> Result<(), BoundaryError> {
        let target = pair.claim_target();
        if !self.nodes.contains_key(&target) {
            return Err(BoundaryError::InvalidDeedHash);
        }
        self.hardened_targets.insert(target);
        Ok(())
    }

    pub fn is_hardened(&self, target: ContentHash) -> bool {
        self.hardened_targets.contains(&target)
    }

    pub fn root_hash(&self) -> ContentHash {
        let mut buf = Vec::with_capacity(self.nodes.len() * 32);
        for id in self.nodes.keys() {
            buf.extend_from_slice(id.as_bytes());
        }
        ContentHash::of_domain("merkle-dag-root", &buf)
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    pub fn fold(&self, authorities: &Authorities) -> BTreeMap<String, WorkPartView> {
        let all: Vec<Deed> = self.nodes.values().cloned().collect();
        fold_deeds(&self.dossier_id, &all, authorities)
    }

    /// Detecteert equivocatie op `(dossier_id, author, author_seq)` (Opus Gate 1 #10!).
    pub fn detect_forks(&self) -> Vec<ForkAnomaly> {
        let mut by_slot: BTreeMap<(String, String, u64), BTreeSet<ContentHash>> = BTreeMap::new();
        for d in self.nodes.values() {
            by_slot
                .entry((
                    d.payload.dossier_id.clone(),
                    d.payload.author.clone(),
                    d.payload.author_seq,
                ))
                .or_default()
                .insert(d.id);
        }
        by_slot
            .into_iter()
            .filter(|(_, set)| set.len() > 1)
            .map(|((dossier_id, author, author_seq), conflicting_hashes)| ForkAnomaly {
                dossier_id,
                author,
                author_seq,
                conflicting_hashes,
            })
            .collect()
    }

    /// Gespiegelde onenigheden op `(subject, condition)` voor actieve, niet-herroepen claims.
    /// Meldt zowel lege doorsnede (`Disagreement`) als eenheidsconflict (`IncompatibleUnit`).
    pub fn mirrored_disagreements(&self) -> Vec<MirroredDisagreement> {
        let mut revoked = BTreeSet::new();
        for d in self.nodes.values() {
            if let DeedKind::Herroep { target_id, .. } = &d.payload.kind {
                revoked.insert(*target_id);
            }
        }

        // Alleen vervanging door een nieuwere `Span` op exact hetzelfde `(subject, condition)` verdringt
        // een oudere claim (voorkomt dat een willekeurige andere daadsoort een leverdatumconflict uitwist!).
        let mut superseded = BTreeSet::new();
        for d in self.nodes.values() {
            if revoked.contains(&d.id) {
                continue;
            }
            if let DeedKind::Span {
                subject, condition, ..
            } = &d.payload.kind
            {
                for &p in &d.payload.parents {
                    if let Some(parent_deed) = self.nodes.get(&p)
                        && let DeedKind::Span {
                            subject: p_subj,
                            condition: p_cond,
                            ..
                        } = &parent_deed.payload.kind
                        && p_subj == subject
                        && p_cond == condition
                    {
                        superseded.insert(p);
                    }
                }
            }
        }

        type GroupKey = (String, Option<String>);
        type ClaimList = Vec<(ContentHash, QuantityInterval)>;
        let mut by_group: BTreeMap<GroupKey, ClaimList> = BTreeMap::new();
        for d in self.nodes.values() {
            if revoked.contains(&d.id) || superseded.contains(&d.id) {
                continue;
            }
            if let DeedKind::Span {
                subject,
                quantity,
                condition,
                ..
            } = &d.payload.kind
                && let Some(q) = quantity.value()
            {
                by_group
                    .entry((subject.clone(), condition.clone()))
                    .or_default()
                    .push((d.id, q.clone()));
            }
        }

        let mut out = Vec::new();
        for ((subject, condition), mut claims) in by_group {
            claims.sort_by_key(|(id, _)| *id);
            for i in 0..claims.len() {
                for j in (i + 1)..claims.len() {
                    let meet = claims[i].1.meet(&claims[j].1);
                    if matches!(
                        meet,
                        QuantityMeet::Disagreement | QuantityMeet::IncompatibleUnit
                    ) {
                        out.push(MirroredDisagreement {
                            subject: subject.clone(),
                            condition: condition.clone(),
                            kind: meet,
                            left_deed: claims[i].0,
                            right_deed: claims[j].0,
                            left_value: claims[i].1.clone(),
                            right_value: claims[j].1.clone(),
                        });
                    }
                }
            }
        }
        out
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VopStatus {
    ExactMatch,
    CloseMatch,
    NoMatch,
}

/// Gebonden EU Verification of Payee getuigenis (kan nooit van een andere rekening komen).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VopAttestation {
    pub legal_name: String,
    pub iban: String,
    pub status: VopStatus,
    pub bank_attestation_hash: ContentHash,
}

impl VopAttestation {
    pub fn issue(legal_name: &str, iban: &str, status: VopStatus) -> Self {
        let clean_iban: String = iban
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_uppercase();
        let h = ContentHash::of_canonical("eu-vop-attestation", &(legal_name, &clean_iban, status))
            .expect("canonical vop");
        Self {
            legal_name: legal_name.to_string(),
            iban: clean_iban,
            status,
            bank_attestation_hash: h,
        }
    }

    pub fn verify_binding(&self, expected_name: &str, expected_iban: &str) -> bool {
        let clean: String = expected_iban
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_uppercase();
        if self.legal_name != expected_name || self.iban != clean {
            return false;
        }
        ContentHash::of_canonical(
            "eu-vop-attestation",
            &(&self.legal_name, &self.iban, self.status),
        )
        .map(|h| h == self.bank_attestation_hash)
        .unwrap_or(false)
    }
}

/// Waargenomen bankboeking (zonder waargenomen boeking mag de notaris nooit een settlement afgeven!).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BankBookingProof {
    pub bank_tx_id: String,
    pub payee_iban: String,
    pub amount: Cent,
    pub reference_token: String,
}

/// Expliciete machtiging via eerder vertrouwd kanaal voor een echte IBAN-wissel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrustedChannelSwapAuth {
    pub counterparty_id: String,
    pub old_iban: String,
    pub new_iban: String,
    pub trusted_channel_proof: ContentHash,
}

impl TrustedChannelSwapAuth {
    pub fn build(counterparty_id: &str, old_iban: &str, new_iban: &str, shared_secret: &[u8]) -> Self {
        let old_c: String = old_iban
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_uppercase();
        let new_c: String = new_iban
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_uppercase();
        let mut payload = Vec::new();
        payload.extend_from_slice(counterparty_id.as_bytes());
        payload.push(0);
        payload.extend_from_slice(old_c.as_bytes());
        payload.push(0);
        payload.extend_from_slice(new_c.as_bytes());
        payload.push(0);
        payload.extend_from_slice(shared_secret);
        let proof = ContentHash::of_domain("trusted-iban-swap", &payload);
        Self {
            counterparty_id: counterparty_id.to_string(),
            old_iban: old_c,
            new_iban: new_c,
            trusted_channel_proof: proof,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SettlementReceipt {
    pub counterparty_id: String,
    pub iban: String,
    pub amount: Cent,
    pub reference_token: String,
    pub bank_tx_id: String,
    pub receipt_hash: ContentHash,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct PersistedNotaryState {
    known_ibans: BTreeMap<String, String>,
    consumed_tokens: BTreeSet<String>,
    #[serde(default)]
    consumed_bank_tx_ids: BTreeSet<String>,
}

/// Sport 3: De Bank als Onwetende Notaris (verhard na Gate 1 & Gate 2!).
/// - Bewust GEEN `Clone` (eenmalige tokens en bank_tx_ids kunnen nooit worden gekloond voor replay!).
/// - Weigert onbekende tegenpartijen, stil overschrijven, niet-positieve bedragen en niet-geverifieerde IBAN-wissels.
/// - Ondersteunt duurzame opslag (`save_state`/`load_state`/`verify_and_settle_persisted`) zodat herstart-replay ook faalt!
#[derive(Debug, Default)]
pub struct BankNotary {
    known_ibans: BTreeMap<String, String>,
    consumed_tokens: BTreeSet<String>,
    consumed_bank_tx_ids: BTreeSet<String>,
}

fn normalize_party_id(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_lowercase()
}

impl BankNotary {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn save_state(&self, path: &Path) -> Result<(), BoundaryError> {
        let state = PersistedNotaryState {
            known_ibans: self.known_ibans.clone(),
            consumed_tokens: self.consumed_tokens.clone(),
            consumed_bank_tx_ids: self.consumed_bank_tx_ids.clone(),
        };
        let bytes = serde_json::to_vec_pretty(&state)
            .map_err(|e| BoundaryError::Storage(e.to_string()))?;
        std::fs::write(path, bytes).map_err(|e| BoundaryError::Storage(e.to_string()))
    }

    pub fn load_state(path: &Path) -> Result<Self, BoundaryError> {
        let raw =
            std::fs::read_to_string(path).map_err(|e| BoundaryError::Storage(e.to_string()))?;
        let state: PersistedNotaryState =
            serde_json::from_str(&raw).map_err(|e| BoundaryError::Storage(e.to_string()))?;
        Ok(Self {
            known_ibans: state.known_ibans,
            consumed_tokens: state.consumed_tokens,
            consumed_bank_tx_ids: state.consumed_bank_tx_ids,
        })
    }

    /// Eenmalige initiële registratie van een bekende rekening (weigert stil overschrijven!).
    pub fn register_established_iban(
        &mut self,
        counterparty_id: &str,
        iban: &str,
    ) -> Result<(), BoundaryError> {
        let key = normalize_party_id(counterparty_id);
        let clean: String = iban
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_uppercase();
        if key.is_empty() || !is_valid_iban(&clean) {
            return Err(BoundaryError::NotaryBlocked(
                "ongeldige tegenpartij-id of ongeldige IBAN (mod-97)".into(),
            ));
        }
        if self.known_ibans.contains_key(&key) {
            return Err(BoundaryError::NotaryBlocked(
                "tegenpartij heeft al een geregistreerd IBAN; gebruik authorize_iban_swap".into(),
            ));
        }
        self.known_ibans.insert(key, clean);
        Ok(())
    }

    /// Verifieert het wisselbewijs tegen het bekende vertrouwde-kanaal geheim vóórdat het IBAN mag wisselen!
    pub fn authorize_iban_swap(
        &mut self,
        auth: &TrustedChannelSwapAuth,
        expected_trusted_secret: &[u8],
    ) -> Result<(), BoundaryError> {
        let key = normalize_party_id(&auth.counterparty_id);
        let old_clean: String = auth
            .old_iban
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_uppercase();
        let new_clean: String = auth
            .new_iban
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_uppercase();
        if !is_valid_iban(&new_clean) {
            return Err(BoundaryError::NotaryBlocked(
                "nieuwe IBAN faalt mod-97 controle".into(),
            ));
        }
        let Some(existing) = self.known_ibans.get(&key) else {
            return Err(BoundaryError::NotaryBlocked(
                "onbekende tegenpartij voor IBAN-wissel".into(),
            ));
        };
        if existing != &old_clean {
            return Err(BoundaryError::NotaryBlocked(
                "oude IBAN in wisselmachtiging komt niet overeen met bekende rekening".into(),
            ));
        }
        let recomputed = TrustedChannelSwapAuth::build(
            &auth.counterparty_id,
            &old_clean,
            &new_clean,
            expected_trusted_secret,
        );
        if recomputed.trusted_channel_proof != auth.trusted_channel_proof {
            return Err(BoundaryError::NotaryBlocked(
                "vertrouwde-kanaal bewijs voor IBAN-wissel is ongeldig".into(),
            ));
        }
        self.known_ibans.insert(key, new_clean);
        Ok(())
    }

    /// Verhardt een betaling uitsluitend na:
    /// 1. Bekende tegenpartij + exacte IBAN-continuiteit (onbekende partij geweigerd!),
    /// 2. Authentieke, gebonden EU VoP `ExactMatch`,
    /// 3. Werkelijk waargenomen `BankBookingProof` met `amount > 0` en kloppend kenmerk,
    /// 4. Eenmalige kenmerkcode (eerst hashen, dán pas muteren!).
    #[must_use = "notaris-uitkomst moet worden gecontroleerd"]
    pub fn verify_and_settle(
        &mut self,
        counterparty_id: &str,
        legal_name: &str,
        vop: &VopAttestation,
        booking: &BankBookingProof,
    ) -> Result<(VerifiedPayee, SettlementReceipt), BoundaryError> {
        if booking.amount.0 <= 0 {
            return Err(BoundaryError::NotaryBlocked(
                "betalingsbedrag moet strikt positief zijn".into(),
            ));
        }
        let key = normalize_party_id(counterparty_id);
        let Some(known_iban) = self.known_ibans.get(&key) else {
            return Err(BoundaryError::NotaryBlocked(
                "onbekende tegenpartij: registreer eerst een geverifieerde rekening".into(),
            ));
        };
        let booking_iban: String = booking
            .payee_iban
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_uppercase();
        if known_iban != &booking_iban {
            return Err(BoundaryError::NotaryBlocked(format!(
                "IBAN-continuiteitsbreuk: bekend={known_iban}, geboekt={booking_iban}. Bevestig eerst via oud vertrouwd kanaal."
            )));
        }
        if vop.status != VopStatus::ExactMatch || !vop.verify_binding(legal_name, &booking_iban) {
            return Err(BoundaryError::NotaryBlocked(
                "EU naamcheck (VoP) ontbreekt of is niet gebonden aan naam+IBAN".into(),
            ));
        }
        let tok = booking.reference_token.trim().to_string();
        let tx_id = booking.bank_tx_id.trim().to_string();
        if tok.is_empty()
            || tx_id.is_empty()
            || self.consumed_tokens.contains(&tok)
            || self.consumed_bank_tx_ids.contains(&tx_id)
        {
            return Err(BoundaryError::NotaryBlocked(
                "eenmalige kenmerkcode of bank_tx_id ontbreekt of is al verbruikt".into(),
            ));
        }

        let payee = VerifiedPayee::new_verified(legal_name, &booking_iban)
            .map_err(|e| BoundaryError::NotaryBlocked(e.to_string()))?;

        // Hash EERST, muteer pas DAARNA zodat fouten nooit een token verbranden!
        let receipt_hash = ContentHash::of_canonical(
            "bank-notary-receipt",
            &(&key, &booking_iban, booking.amount, &tok, &tx_id),
        )?;
        self.consumed_tokens.insert(tok.clone());
        self.consumed_bank_tx_ids.insert(tx_id.clone());

        Ok((
            payee,
            SettlementReceipt {
                counterparty_id: counterparty_id.to_string(),
                iban: booking_iban,
                amount: booking.amount,
                reference_token: tok,
                bank_tx_id: tx_id,
                receipt_hash,
            },
        ))
    }

    /// Duurzame variant: slaat de verbruikte kenmerkcode + bank_tx_id eerst op schijf op
    /// VÓÓRdat een receipt wordt teruggegeven (voorkomt herstart-replay bij crash tussen settle en save!).
    #[must_use = "notaris-uitkomst moet worden gecontroleerd"]
    pub fn verify_and_settle_persisted(
        &mut self,
        counterparty_id: &str,
        legal_name: &str,
        vop: &VopAttestation,
        booking: &BankBookingProof,
        state_path: &Path,
    ) -> Result<(VerifiedPayee, SettlementReceipt), BoundaryError> {
        let res = self.verify_and_settle(counterparty_id, legal_name, vop, booking)?;
        if let Err(e) = self.save_state(state_path) {
            self.consumed_tokens.remove(&res.1.reference_token);
            self.consumed_bank_tx_ids.remove(&res.1.bank_tx_id);
            return Err(e);
        }
        Ok(res)
    }
}
