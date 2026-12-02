#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use std::fmt;
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum LatticeError {
    #[error("ongeldig interval: ondergrens ({lo}) is groter dan bovengrens ({hi})")]
    InvertedBounds { lo: String, hi: String },
    #[error("onbekende of ongeldige eenheid: {0}")]
    InvalidUnit(String),
    #[error("ongeldig of dubbelzinnig getal: {0}")]
    InvalidNumber(String),
    #[error("precisieverlies geweigerd bij overtollige decimalen in: {0}")]
    PrecisionLoss(String),
    #[error("rekenkundige overflow bij gehele-getallenberekening")]
    Overflow,
}

/// Exacte lengte in micrometers (1 mm = 1_000 um, 1 cm = 10_000 um). Nul float-drift.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct Micrometer(pub i64);

impl Micrometer {
    pub fn from_mm(mm: i64) -> Result<Self, LatticeError> {
        mm.checked_mul(1_000).map(Self).ok_or(LatticeError::Overflow)
    }

    pub fn from_cm(cm: i64) -> Result<Self, LatticeError> {
        cm.checked_mul(10_000)
            .map(Self)
            .ok_or(LatticeError::Overflow)
    }

    pub fn format_mm(&self) -> String {
        let sign = if self.0 < 0 { "-" } else { "" };
        let abs = self.0.unsigned_abs();
        if abs.is_multiple_of(1_000) {
            format!("{sign}{} mm", abs / 1_000)
        } else {
            format!("{sign}{}.{:03} mm", abs / 1_000, abs % 1_000)
        }
    }
}

/// Exact bedrag in eurocenten (`i64`, compatibel met zowel canonieke JSON als serde intern-getagde enums).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct Cent(pub i64);

impl Cent {
    pub const ZERO: Self = Self(0);

    pub fn from_eur(eur: i64) -> Result<Self, LatticeError> {
        eur.checked_mul(100).map(Self).ok_or(LatticeError::Overflow)
    }

    pub fn checked_add(self, rhs: Self) -> Result<Self, LatticeError> {
        self.0
            .checked_add(rhs.0)
            .map(Self)
            .ok_or(LatticeError::Overflow)
    }

    pub fn checked_sub(self, rhs: Self) -> Result<Self, LatticeError> {
        self.0
            .checked_sub(rhs.0)
            .map(Self)
            .ok_or(LatticeError::Overflow)
    }

    pub fn format_eur(&self) -> String {
        let sign = if self.0 < 0 { "-" } else { "" };
        let abs = self.0.unsigned_abs();
        format!("{sign}EUR {},{:02}", abs / 100, abs % 100)
    }
}

/// Optionele eurospan in elke daad: wettig `None` zonder teller op leegte,
/// en strikt onderscheiden van `Some(EuroSpan { amount: Cent(0), .. })`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EuroSpan {
    pub amount: Cent,
    pub vat_basis_points: u16,
}

/// Eén canonieke kalenderdag-codering: `YYYYMMDD` (bijv. 20260331) voor exacte tijdvensters.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct EpochDay(pub i64);

/// Exacte aantallen in duizendsten (1 rit = 1_000) zodat 1,5 uur exact geheel blijft.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct MilliCount(pub i64);

/// Drieslag-aanwezigheid: scheidt onbekeken (`Absent`) van bewust leeg (`Empty`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "presence", content = "value", rename_all = "snake_case")]
pub enum Presence<T> {
    Absent,
    Empty,
    Value(T),
}

impl<T> Presence<T> {
    pub fn is_absent(&self) -> bool {
        matches!(self, Self::Absent)
    }

    pub fn is_empty(&self) -> bool {
        matches!(self, Self::Empty)
    }

    pub fn value(&self) -> Option<&T> {
        match self {
            Self::Value(v) => Some(v),
            _ => None,
        }
    }
}

/// Gekeurd gesloten interval `[lo, hi]` met `lo <= hi` afgedwongen bij constructie EN deserialisatie.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "RawInterval<T>")]
pub struct Interval<T: Copy + Ord + fmt::Debug> {
    lo: T,
    hi: T,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawInterval<T> {
    lo: T,
    hi: T,
}

impl<T: Copy + Ord + fmt::Debug> TryFrom<RawInterval<T>> for Interval<T> {
    type Error = LatticeError;
    fn try_from(raw: RawInterval<T>) -> Result<Self, Self::Error> {
        Self::try_new(raw.lo, raw.hi)
    }
}

impl<T: Copy + Ord + fmt::Debug> Interval<T> {
    pub fn try_new(lo: T, hi: T) -> Result<Self, LatticeError> {
        if lo > hi {
            return Err(LatticeError::InvertedBounds {
                lo: format!("{lo:?}"),
                hi: format!("{hi:?}"),
            });
        }
        Ok(Self { lo, hi })
    }

    pub fn point(v: T) -> Self {
        Self { lo: v, hi: v }
    }

    pub fn lo(&self) -> T {
        self.lo
    }

    pub fn hi(&self) -> T {
        self.hi
    }

    /// Tralie-doorsnede met vier eerlijke uitkomsten (incl. gedeeltelijke overlap).
    pub fn meet(&self, other: &Self) -> Meet<T> {
        let lo = self.lo.max(other.lo);
        let hi = self.hi.min(other.hi);
        if lo > hi {
            return Meet::Disagreement {
                left: *self,
                right: *other,
            };
        }
        let intersection = Self { lo, hi };
        if self == other {
            Meet::Exact(intersection)
        } else if intersection == *self || intersection == *other {
            Meet::Refinement(intersection)
        } else {
            Meet::PartialOverlap {
                intersection,
                left: *self,
                right: *other,
            }
        }
    }
}

#[must_use]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Meet<T: Copy + Ord + fmt::Debug> {
    Exact(Interval<T>),
    Refinement(Interval<T>),
    PartialOverlap {
        intersection: Interval<T>,
        left: Interval<T>,
        right: Interval<T>,
    },
    Disagreement {
        left: Interval<T>,
        right: Interval<T>,
    },
}

impl<T: Copy + Ord + fmt::Debug> Meet<T> {
    pub fn is_disagreement(&self) -> bool {
        matches!(self, Self::Disagreement { .. })
    }

    pub fn is_compatible(&self) -> bool {
        !self.is_disagreement()
    }
}

/// Getypeerde meting in canonieke gehele eenheden (zonder floats).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "dimension", rename_all = "snake_case")]
pub enum QuantityInterval {
    Length(Interval<Micrometer>),
    Count {
        unit: String,
        interval: Interval<MilliCount>,
    },
    Days(Interval<EpochDay>),
    Currency(Interval<Cent>),
}

#[must_use]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum QuantityMeet {
    Exact,
    Refinement,
    PartialOverlap,
    Disagreement,
    IncompatibleUnit,
}

impl QuantityInterval {
    pub fn meet(&self, other: &Self) -> QuantityMeet {
        match (self, other) {
            (Self::Length(a), Self::Length(b)) => classify_meet(a.meet(b)),
            (Self::Days(a), Self::Days(b)) => classify_meet(a.meet(b)),
            (Self::Currency(a), Self::Currency(b)) => classify_meet(a.meet(b)),
            (
                Self::Count {
                    unit: ua,
                    interval: a,
                },
                Self::Count {
                    unit: ub,
                    interval: b,
                },
            ) if ua == ub => classify_meet(a.meet(b)),
            _ => QuantityMeet::IncompatibleUnit,
        }
    }
}

fn classify_meet<T: Copy + Ord + fmt::Debug>(m: Meet<T>) -> QuantityMeet {
    match m {
        Meet::Exact(_) => QuantityMeet::Exact,
        Meet::Refinement(_) => QuantityMeet::Refinement,
        Meet::PartialOverlap { .. } => QuantityMeet::PartialOverlap,
        Meet::Disagreement { .. } => QuantityMeet::Disagreement,
    }
}

/// Strenge decimale parser naar exact geheel getal (`scale` = macht van 10).
/// Weigert dubbelzinnige scheidingstekens (zoals `"1.420"` zonder komma) én precisieverlies op non-zero overtollige decimalen.
pub fn parse_decimal_scaled(raw: &str, scale: i64) -> Result<i64, LatticeError> {
    let cleaned = raw.trim().replace(' ', "");
    if cleaned.is_empty() {
        return Err(LatticeError::InvalidNumber(raw.into()));
    }
    let (neg, rest) = if let Some(r) = cleaned.strip_prefix('-') {
        (true, r)
    } else if let Some(r) = cleaned.strip_prefix('+') {
        (false, r)
    } else {
        (false, cleaned.as_str())
    };

    let dot_count = rest.matches('.').count();
    let comma_count = rest.matches(',').count();

    let (whole_str, frac_str) = match (dot_count, comma_count) {
        (0, 0) => (rest.to_string(), String::new()),
        // Europees: "1.420,50" (punten zijn duizendtallen, komma is decimaal)
        (d, 1) if d >= 1 => {
            let (w, f) = rest.split_once(',').unwrap();
            if f.contains('.') {
                return Err(LatticeError::InvalidNumber(raw.into()));
            }
            let groups: Vec<&str> = w.split('.').collect();
            if groups[0].is_empty()
                || groups[0].len() > 3
                || groups[1..].iter().any(|g| g.len() != 3)
            {
                return Err(LatticeError::InvalidNumber(raw.into()));
            }
            (groups.concat(), f.to_string())
        }
        // Enkele komma zonder punt: "42,5"
        (0, 1) => {
            let (w, f) = rest.split_once(',').unwrap();
            (w.to_string(), f.to_string())
        }
        // Enkele punt zonder komma: weiger dubbelzinnige "1.420" (3 cijfers achter punt bij bedragen/aantallen)
        (1, 0) => {
            let (w, f) = rest.split_once('.').unwrap();
            if f.len() == 3 && scale == 100 {
                return Err(LatticeError::InvalidNumber(raw.into()));
            }
            (w.to_string(), f.to_string())
        }
        _ => return Err(LatticeError::InvalidNumber(raw.into())),
    };

    if whole_str.is_empty()
        || !whole_str.bytes().all(|b| b.is_ascii_digit())
        || !frac_str.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(LatticeError::InvalidNumber(raw.into()));
    }

    let whole: i64 = whole_str
        .parse()
        .map_err(|_| LatticeError::InvalidNumber(raw.into()))?;
    let mut total = whole.checked_mul(scale).ok_or(LatticeError::Overflow)?;

    let mut factor = scale;
    for ch in frac_str.bytes() {
        let digit = (ch - b'0') as i64;
        if factor < 10 {
            if digit != 0 {
                return Err(LatticeError::PrecisionLoss(raw.into()));
            }
            continue;
        }
        factor /= 10;
        total = total
            .checked_add(digit.checked_mul(factor).ok_or(LatticeError::Overflow)?)
            .ok_or(LatticeError::Overflow)?;
    }

    if neg {
        total.checked_neg().ok_or(LatticeError::Overflow)
    } else {
        Ok(total)
    }
}

/// Normaliseert lengte (`mm`, `cm`, `dm`, `m`), aantallen (`rit`/`ritten`, `stuks`, etc.) of euro naar canonieke gehele eenheden.
pub fn normalize_measurement(raw_num: &str, unit: &str) -> Result<QuantityInterval, LatticeError> {
    let u = unit.trim().to_lowercase();
    match u.as_str() {
        "mm" => Ok(QuantityInterval::Length(Interval::point(Micrometer(
            parse_decimal_scaled(raw_num, 1_000)?,
        )))),
        "cm" => Ok(QuantityInterval::Length(Interval::point(Micrometer(
            parse_decimal_scaled(raw_num, 10_000)?,
        )))),
        "dm" => Ok(QuantityInterval::Length(Interval::point(Micrometer(
            parse_decimal_scaled(raw_num, 100_000)?,
        )))),
        "m" => Ok(QuantityInterval::Length(Interval::point(Micrometer(
            parse_decimal_scaled(raw_num, 1_000_000)?,
        )))),
        "eur" | "€" | "euro" => Ok(QuantityInterval::Currency(Interval::point(Cent(
            parse_decimal_scaled(raw_num, 100)?,
        )))),
        "rit" | "ritten" | "stuks" | "dozen" | "panelen" | "uur" | "uren" | "m2" | "m3" => {
            let canon = match u.as_str() {
                "rit" => "ritten",
                "uur" => "uren",
                other => other,
            };
            Ok(QuantityInterval::Count {
                unit: canon.to_string(),
                interval: Interval::point(MilliCount(parse_decimal_scaled(raw_num, 1_000)?)),
            })
        }
        _ => Err(LatticeError::InvalidUnit(unit.to_string())),
    }
}
