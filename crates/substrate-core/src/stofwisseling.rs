#![forbid(unsafe_code)]

use crate::hash::ContentHash;
use crate::lattice::Cent;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum MetabolismError {
    #[error("geen toelaatbare paden binnen de harde grenzen")]
    NoAdmissiblePaths,
    #[error("ongeldig bedrag of ongeldig aandeel (bps > 10000 of bedrag <= 0)")]
    InvalidAmount,
    #[error("onvoldoende dekking in gedeelde herstelreserve: nodig {needed}, beschikbaar {available}")]
    InsufficientReserve { needed: i64, available: i64 },
    #[error("herkomstlek in humus geweigerd: bedrijfsnaam of datum staat nog in het gecomposteerde patroon")]
    OriginLeakInHumus,
    #[error("ongeldige humus-hash bij deserialisatie")]
    CorruptHumusHash,
    #[error("rekenkundige overflow in stofwisseling")]
    Overflow,
}

/// Kandidaatpad door de hypergraaf. `hard_admissible == false` wordt ALTIJD uitgesloten.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CandidatePath {
    pub id: String,
    pub hard_admissible: bool,
    pub energy_cost: i64,
    pub novelty_entropy: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FreeEnergyPick {
    pub path_id: String,
    /// Vrije energie in gehele schaal: F_T = 100 * E - T * H (lager wint).
    pub free_energy_scaled: i128,
}

pub fn conduct_free_energy(
    paths: &[CandidatePath],
    temperature_pct: i64,
) -> Result<Vec<FreeEnergyPick>, MetabolismError> {
    let mut ranked: Vec<FreeEnergyPick> = paths
        .iter()
        .filter(|p| p.hard_admissible)
        .map(|p| {
            let e = (p.energy_cost as i128) * 100;
            let th = (temperature_pct as i128) * (p.novelty_entropy as i128);
            FreeEnergyPick {
                path_id: p.id.clone(),
                free_energy_scaled: e - th,
            }
        })
        .collect();

    if ranked.is_empty() {
        return Err(MetabolismError::NoAdmissiblePaths);
    }

    ranked.sort_by(|a, b| {
        a.free_energy_scaled
            .cmp(&b.free_energy_scaled)
            .then_with(|| a.path_id.cmp(&b.path_id))
    });
    Ok(ranked)
}

/// Gedeelde herstelreserve gevoed op het moment van voordeel (Gate 2 P0 #5: private `balance`, geen `Clone`, geen negatieve opnames!).
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct RecoveryReserve {
    circle_id: String,
    balance: Cent,
    absorbed_events: u64,
}

impl RecoveryReserve {
    pub fn new(circle_id: impl Into<String>) -> Self {
        Self {
            circle_id: circle_id.into(),
            balance: Cent::ZERO,
            absorbed_events: 0,
        }
    }

    pub fn circle_id(&self) -> &str {
        &self.circle_id
    }

    pub fn balance(&self) -> Cent {
        self.balance
    }

    pub fn absorbed_events(&self) -> u64 {
        self.absorbed_events
    }

    /// Voedt de reserve direct op het moment van voordeel (weigert negatief surplus of `share_bps > 10_000`).
    pub fn contribute_on_surplus(
        &mut self,
        surplus: Cent,
        share_bps: u16,
    ) -> Result<Cent, MetabolismError> {
        if surplus.0 < 0 || share_bps > 10_000 {
            return Err(MetabolismError::InvalidAmount);
        }
        let contrib = Cent(
            i64::try_from(
                (surplus.0 as i128)
                    .checked_mul(share_bps as i128)
                    .ok_or(MetabolismError::Overflow)?
                    / 10_000,
            )
            .map_err(|_| MetabolismError::Overflow)?,
        );
        self.balance = self
            .balance
            .checked_add(contrib)
            .map_err(|_| MetabolismError::Overflow)?;
        Ok(contrib)
    }

    /// Vangt uitval van een knoop op (weigert `required <= 0`, zodat niemand geld kan bijdrukken!).
    #[must_use = "hersteluitkering moet worden gecontroleerd"]
    pub fn absorb_failure(&mut self, required: Cent) -> Result<Cent, MetabolismError> {
        if required.0 <= 0 {
            return Err(MetabolismError::InvalidAmount);
        }
        if required.0 > self.balance.0 {
            return Err(MetabolismError::InsufficientReserve {
                needed: required.0,
                available: self.balance.0,
            });
        }
        self.balance = self
            .balance
            .checked_sub(required)
            .map_err(|_| MetabolismError::Overflow)?;
        self.absorbed_events += 1;
        Ok(required)
    }

    /// Keert `min(required, balance)` uit voor urgente tijdelijke bescherming en meldt een eventueel tekort,
    /// zodat een lage kas het Recht op Heropening nooit blokkeert (Gate 2 P0 #5!).
    pub fn disburse_up_to(&mut self, required: Cent) -> Result<(Cent, Cent), MetabolismError> {
        if required.0 < 0 {
            return Err(MetabolismError::InvalidAmount);
        }
        if required.0 == 0 {
            return Ok((Cent::ZERO, Cent::ZERO));
        }
        let granted = Cent(required.0.min(self.balance.0));
        let shortfall = required
            .checked_sub(granted)
            .map_err(|_| MetabolismError::Overflow)?;
        if granted.0 > 0 {
            self.balance = self
                .balance
                .checked_sub(granted)
                .map_err(|_| MetabolismError::Overflow)?;
            self.absorbed_events += 1;
        }
        Ok((granted, shortfall))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawPracticeCase {
    pub company_name: String,
    pub internal_price_cents: Cent,
    pub date_iso: String,
    pub physical_mechanism: String,
    pub failure_mode: String,
    pub local_verification_test: String,
}

/// Gecomposteerde humus met private velden + hash-herberekening via `#[serde(try_from)]` (Gate 2 P1 #7!).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "RawOriginErasedHumus")]
pub struct OriginErasedHumus {
    mechanism_hash: ContentHash,
    physical_mechanism: String,
    failure_mode: String,
    local_verification_test: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawOriginErasedHumus {
    mechanism_hash: ContentHash,
    physical_mechanism: String,
    failure_mode: String,
    local_verification_test: String,
}

impl TryFrom<RawOriginErasedHumus> for OriginErasedHumus {
    type Error = MetabolismError;
    fn try_from(r: RawOriginErasedHumus) -> Result<Self, Self::Error> {
        let expected = ContentHash::of_canonical(
            "origin-erased-humus",
            &(&r.physical_mechanism, &r.failure_mode, &r.local_verification_test),
        )
        .map_err(|_| MetabolismError::CorruptHumusHash)?;
        if expected != r.mechanism_hash {
            return Err(MetabolismError::CorruptHumusHash);
        }
        Ok(Self {
            mechanism_hash: r.mechanism_hash,
            physical_mechanism: r.physical_mechanism,
            failure_mode: r.failure_mode,
            local_verification_test: r.local_verification_test,
        })
    }
}

impl OriginErasedHumus {
    pub fn mechanism_hash(&self) -> ContentHash {
        self.mechanism_hash
    }
    pub fn physical_mechanism(&self) -> &str {
        &self.physical_mechanism
    }
    pub fn failure_mode(&self) -> &str {
        &self.failure_mode
    }
    pub fn local_verification_test(&self) -> &str {
        &self.local_verification_test
    }
}

/// Koolstofpomp: weigert composteren als bedrijfsnaam, datum of interne prijs/euroteken nog in de tekst lekt!
pub fn compost_to_humus(raw: &RawPracticeCase) -> Result<OriginErasedHumus, MetabolismError> {
    let mech = raw.physical_mechanism.trim().to_string();
    let fail = raw.failure_mode.trim().to_string();
    let test = raw.local_verification_test.trim().to_string();
    let combined = format!("{mech} {fail} {test}").to_lowercase();

    let company_lc = raw.company_name.trim().to_lowercase();
    let date_lc = raw.date_iso.trim().to_lowercase();
    let price_whole = (raw.internal_price_cents.0.unsigned_abs() / 100).to_string();
    let leaks_price = raw.internal_price_cents.0 > 0
        && (combined.contains('€')
            || combined.contains("eur ")
            || (price_whole.len() >= 3 && combined.contains(&price_whole)));
    if (!company_lc.is_empty() && combined.contains(&company_lc))
        || (!date_lc.is_empty() && combined.contains(&date_lc))
        || leaks_price
    {
        return Err(MetabolismError::OriginLeakInHumus);
    }

    let mechanism_hash = ContentHash::of_canonical("origin-erased-humus", &(&mech, &fail, &test))
        .map_err(|_| MetabolismError::CorruptHumusHash)?;
    Ok(OriginErasedHumus {
        mechanism_hash,
        physical_mechanism: mech,
        failure_mode: fail,
        local_verification_test: test,
    })
}
