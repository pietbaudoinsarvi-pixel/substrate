#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use thiserror::Error;

const MAX_JSON_DEPTH: usize = 64;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum HashError {
    #[error("ongeldige SHA-256 hex-string (verwacht 64 hex-tekens)")]
    InvalidHex,
    #[error("canonieke hashing weigert zwevende-kommagetallen (floats) op het pad: {0}")]
    FloatNotAllowed(String),
    #[error("JSON-fout bij canonieke serialisatie: {0}")]
    Json(String),
    #[error("maximale JSON-diepte ({0}) overschreden")]
    MaxDepthExceeded(usize),
}

/// Onveranderlijke 32-byte SHA-256 inhoudshash.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ContentHash([u8; 32]);

impl ContentHash {
    pub fn of_bytes(bytes: &[u8]) -> Self {
        let mut h = Sha256::new();
        h.update(bytes);
        Self(h.finalize().into())
    }

    /// Domein- en versiegebonden hash (`substrate:v1:<domain>\0<payload>`).
    pub fn of_domain(domain: &str, payload: &[u8]) -> Self {
        let mut h = Sha256::new();
        h.update(b"substrate:v1:");
        h.update(domain.as_bytes());
        h.update([0u8]);
        h.update(payload);
        Self(h.finalize().into())
    }

    /// Canonieke hash van een serde-waarde (sorteert sleutels, weigert floats).
    pub fn of_canonical<T: Serialize>(domain: &str, value: &T) -> Result<Self, HashError> {
        let bytes = to_canonical_json_bytes(value)?;
        Ok(Self::of_domain(domain, &bytes))
    }

    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }

    pub fn to_hex(&self) -> String {
        let mut out = String::with_capacity(64);
        for b in self.0 {
            use std::fmt::Write;
            let _ = write!(&mut out, "{b:02x}");
        }
        out
    }

    pub fn short(&self) -> String {
        self.to_hex()[..12].to_string()
    }

    pub fn from_hex(s: &str) -> Result<Self, HashError> {
        let s = s.trim();
        if s.len() != 64 || !s.is_ascii() {
            return Err(HashError::InvalidHex);
        }
        let mut out = [0u8; 32];
        let (pairs, _) = s.as_bytes().as_chunks::<2>();
        for (i, chunk) in pairs.iter().enumerate() {
            let hi = hex_val(chunk[0]).ok_or(HashError::InvalidHex)?;
            let lo = hex_val(chunk[1]).ok_or(HashError::InvalidHex)?;
            out[i] = (hi << 4) | lo;
        }
        Ok(Self(out))
    }
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

impl fmt::Debug for ContentHash {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "ContentHash({})", self.short())
    }
}

impl fmt::Display for ContentHash {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_hex())
    }
}

impl Serialize for ContentHash {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_hex())
    }
}

impl<'de> Deserialize<'de> for ContentHash {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let s = String::deserialize(deserializer)?;
        Self::from_hex(&s).map_err(serde::de::Error::custom)
    }
}

/// Gezouten commitment voor gevoelige velden (zoals IBAN of bedrag) zodat woordenboek-aanvallen falen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SaltedCommitment {
    pub commitment: ContentHash,
}

impl SaltedCommitment {
    pub fn commit(domain: &str, payload: &[u8], salt: &[u8; 32]) -> Self {
        let mut buf = Vec::with_capacity(salt.len() + 1 + payload.len());
        buf.extend_from_slice(salt);
        buf.push(0u8);
        buf.extend_from_slice(payload);
        Self {
            commitment: ContentHash::of_domain(domain, &buf),
        }
    }

    #[must_use]
    pub fn verify(&self, domain: &str, payload: &[u8], salt: &[u8; 32]) -> bool {
        Self::commit(domain, payload, salt).commitment == self.commitment
    }
}

/// Zet een Serialize-waarde om naar canonieke UTF-8 JSON-bytes (gesorteerde sleutels, geen floats).
pub fn to_canonical_json_bytes<T: Serialize>(value: &T) -> Result<Vec<u8>, HashError> {
    let v = serde_json::to_value(value).map_err(|e| HashError::Json(e.to_string()))?;
    let mut out = Vec::new();
    write_canonical_value(&v, "$", 0, &mut out)?;
    Ok(out)
}

fn write_canonical_value(
    v: &serde_json::Value,
    path: &str,
    depth: usize,
    out: &mut Vec<u8>,
) -> Result<(), HashError> {
    if depth > MAX_JSON_DEPTH {
        return Err(HashError::MaxDepthExceeded(MAX_JSON_DEPTH));
    }
    match v {
        serde_json::Value::Null => out.extend_from_slice(b"null"),
        serde_json::Value::Bool(b) => {
            out.extend_from_slice(if *b { b"true" } else { b"false" });
        }
        serde_json::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                out.extend_from_slice(i.to_string().as_bytes());
            } else if let Some(u) = n.as_u64() {
                out.extend_from_slice(u.to_string().as_bytes());
            } else {
                return Err(HashError::FloatNotAllowed(path.to_string()));
            }
        }
        serde_json::Value::String(s) => {
            let encoded = serde_json::to_string(s).map_err(|e| HashError::Json(e.to_string()))?;
            out.extend_from_slice(encoded.as_bytes());
        }
        serde_json::Value::Array(arr) => {
            out.push(b'[');
            for (idx, item) in arr.iter().enumerate() {
                if idx > 0 {
                    out.push(b',');
                }
                write_canonical_value(item, &format!("{path}[{idx}]"), depth + 1, out)?;
            }
            out.push(b']');
        }
        serde_json::Value::Object(map) => {
            let sorted: BTreeMap<&String, &serde_json::Value> = map.iter().collect();
            out.push(b'{');
            for (idx, (k, val)) in sorted.into_iter().enumerate() {
                if idx > 0 {
                    out.push(b',');
                }
                let ke = serde_json::to_string(k).map_err(|e| HashError::Json(e.to_string()))?;
                out.extend_from_slice(ke.as_bytes());
                out.push(b':');
                write_canonical_value(val, &format!("{path}.{k}"), depth + 1, out)?;
            }
            out.push(b'}');
        }
    }
    Ok(())
}

/// Begrensde JSON-precheck (max diepte 64): weigert dubbele sleutels én trailing rommel na het object.
pub fn reject_duplicate_json_keys(raw: &str) -> Result<(), HashError> {
    let bytes = raw.as_bytes();
    let mut i = 0;

    fn skip_ws(b: &[u8], i: &mut usize) {
        while *i < b.len() && matches!(b[*i], b' ' | b'\t' | b'\r' | b'\n') {
            *i += 1;
        }
    }

    fn parse_str(b: &[u8], i: &mut usize) -> Result<String, HashError> {
        if *i >= b.len() || b[*i] != b'"' {
            return Err(HashError::Json("verwacht string".into()));
        }
        let start = *i;
        *i += 1;
        while *i < b.len() {
            match b[*i] {
                b'\\' => {
                    if *i + 1 >= b.len() {
                        return Err(HashError::Json("onafgesloten escape".into()));
                    }
                    *i += 2;
                }
                b'"' => {
                    *i += 1;
                    let slice = std::str::from_utf8(&b[start..*i])
                        .map_err(|e| HashError::Json(e.to_string()))?;
                    return serde_json::from_str::<String>(slice)
                        .map_err(|e| HashError::Json(e.to_string()));
                }
                _ => *i += 1,
            }
        }
        Err(HashError::Json("onafgesloten string".into()))
    }

    fn parse_val(b: &[u8], i: &mut usize, depth: usize) -> Result<(), HashError> {
        if depth > MAX_JSON_DEPTH {
            return Err(HashError::MaxDepthExceeded(MAX_JSON_DEPTH));
        }
        skip_ws(b, i);
        if *i >= b.len() {
            return Err(HashError::Json("onverwacht einde".into()));
        }
        match b[*i] {
            b'"' => {
                let _ = parse_str(b, i)?;
                Ok(())
            }
            b'{' => {
                *i += 1;
                skip_ws(b, i);
                let mut seen = BTreeSet::new();
                if *i < b.len() && b[*i] == b'}' {
                    *i += 1;
                    return Ok(());
                }
                loop {
                    skip_ws(b, i);
                    let key = parse_str(b, i)?;
                    if !seen.insert(key.clone()) {
                        return Err(HashError::Json(format!(
                            "dubbele JSON-sleutel geweigerd: {key}"
                        )));
                    }
                    skip_ws(b, i);
                    if *i >= b.len() || b[*i] != b':' {
                        return Err(HashError::Json("verwacht ':'".into()));
                    }
                    *i += 1;
                    parse_val(b, i, depth + 1)?;
                    skip_ws(b, i);
                    if *i < b.len() && b[*i] == b',' {
                        *i += 1;
                        continue;
                    }
                    if *i < b.len() && b[*i] == b'}' {
                        *i += 1;
                        return Ok(());
                    }
                    return Err(HashError::Json("verwacht ',' of '}'".into()));
                }
            }
            b'[' => {
                *i += 1;
                skip_ws(b, i);
                if *i < b.len() && b[*i] == b']' {
                    *i += 1;
                    return Ok(());
                }
                loop {
                    parse_val(b, i, depth + 1)?;
                    skip_ws(b, i);
                    if *i < b.len() && b[*i] == b',' {
                        *i += 1;
                        continue;
                    }
                    if *i < b.len() && b[*i] == b']' {
                        *i += 1;
                        return Ok(());
                    }
                    return Err(HashError::Json("verwacht ',' of ']'".into()));
                }
            }
            _ => {
                while *i < b.len()
                    && !matches!(b[*i], b',' | b'}' | b']' | b' ' | b'\t' | b'\r' | b'\n')
                {
                    *i += 1;
                }
                Ok(())
            }
        }
    }

    parse_val(bytes, &mut i, 0)?;
    skip_ws(bytes, &mut i);
    if i != bytes.len() {
        return Err(HashError::Json(
            "onverwachte tekst na het einde van het JSON-object".into(),
        ));
    }
    Ok(())
}
