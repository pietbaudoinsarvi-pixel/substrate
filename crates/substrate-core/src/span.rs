#![forbid(unsafe_code)]

use crate::hash::ContentHash;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum SpanError {
    #[error("ongeldige UTF-8 bronspanne [{start}..{end}) buiten tekstlengte {len} of midden in teken")]
    InvalidBounds { start: usize, end: usize, len: usize },
    #[error("bronspanne wijst naar lege of alleen-witruimte tekst")]
    EmptyQuote,
    #[error("bronhash komt niet overeen: verwacht {expected}, werkelijk {actual}")]
    SourceHashMismatch {
        expected: ContentHash,
        actual: ContentHash,
    },
    #[error("opgegeven citaat komt niet letterlijk overeen met de bronspanne")]
    LiteralMismatch { expected: String, actual: String },
    #[error("regelnummer klopt niet bij herverificatie: verwacht {expected}, werkelijk {actual}")]
    LineMismatch { expected: usize, actual: usize },
    #[error("geciteerde mailhistorie mag nooit als niet-geciteerde bron worden witgewassen")]
    QuotedReplyMismatch,
    #[error("ongeldige Unicode-codepunt offsets [{start_char}..{end_char})")]
    InvalidCharOffsets { start_char: usize, end_char: usize },
}

/// Ongekeurd bronspanne-voorstel van een model of externe JSON.
/// Een model heeft nooit schrijfrecht op het log; het levert uitsluitend `SpanProposal`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SpanProposal {
    pub source_file: String,
    pub start_byte: usize,
    pub end_byte: usize,
    pub expected_quote: Option<String>,
}

/// Mechanisch geverifieerde letterlijke bronspanne op exacte UTF-8 byte-offsets `[start_byte, end_byte)`.
/// `Deserialize` valideert basale structuur; voor opname op schijf of reconstructie is `reverify(&raw_text)` verplicht!
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "RawSourceSpan")]
pub struct SourceSpan {
    source_file: String,
    source_hash: ContentHash,
    start_byte: usize,
    end_byte: usize,
    line: usize,
    literal_quote: String,
    is_quoted_reply: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawSourceSpan {
    source_file: String,
    source_hash: ContentHash,
    start_byte: usize,
    end_byte: usize,
    line: usize,
    literal_quote: String,
    is_quoted_reply: bool,
}

impl TryFrom<RawSourceSpan> for SourceSpan {
    type Error = SpanError;
    fn try_from(raw: RawSourceSpan) -> Result<Self, Self::Error> {
        if raw.start_byte >= raw.end_byte
            || raw.end_byte - raw.start_byte != raw.literal_quote.len()
            || raw.line == 0
        {
            return Err(SpanError::InvalidBounds {
                start: raw.start_byte,
                end: raw.end_byte,
                len: raw.literal_quote.len(),
            });
        }
        if raw.literal_quote.trim().is_empty() {
            return Err(SpanError::EmptyQuote);
        }
        Ok(Self {
            source_file: raw.source_file,
            source_hash: raw.source_hash,
            start_byte: raw.start_byte,
            end_byte: raw.end_byte,
            line: raw.line,
            literal_quote: raw.literal_quote,
            is_quoted_reply: raw.is_quoted_reply,
        })
    }
}

impl SourceSpan {
    /// Verifieert bronhash, UTF-8 grenzen, niet-leegheid, letterlijk citaat én leidt `is_quoted_reply`
    /// mechanisch af uit `extract_units_with_spans(raw_text)`.
    #[must_use = "bronspanne-verificatie moet worden gecontroleerd"]
    pub fn verify(
        source_file: impl Into<String>,
        raw_text: &str,
        expected_hash: Option<ContentHash>,
        start_byte: usize,
        end_byte: usize,
        expected_quote: Option<&str>,
    ) -> Result<Self, SpanError> {
        let actual_hash = ContentHash::of_bytes(raw_text.as_bytes());
        if let Some(exp) = expected_hash
            && exp != actual_hash
        {
            return Err(SpanError::SourceHashMismatch {
                expected: exp,
                actual: actual_hash,
            });
        }
        if start_byte >= end_byte
            || end_byte > raw_text.len()
            || !raw_text.is_char_boundary(start_byte)
            || !raw_text.is_char_boundary(end_byte)
        {
            return Err(SpanError::InvalidBounds {
                start: start_byte,
                end: end_byte,
                len: raw_text.len(),
            });
        }
        let literal = &raw_text[start_byte..end_byte];
        if literal.trim().is_empty() {
            return Err(SpanError::EmptyQuote);
        }
        if let Some(exp_q) = expected_quote
            && literal != exp_q
        {
            return Err(SpanError::LiteralMismatch {
                expected: exp_q.to_string(),
                actual: literal.to_string(),
            });
        }
        let line = raw_text[..start_byte].bytes().filter(|&b| b == b'\n').count() + 1;
        let is_quoted_reply = is_range_inside_quoted_reply(raw_text, start_byte, end_byte);

        Ok(Self {
            source_file: source_file.into(),
            source_hash: actual_hash,
            start_byte,
            end_byte,
            line,
            literal_quote: literal.to_string(),
            is_quoted_reply,
        })
    }

    /// Vertaalt Python Unicode-codepunt offsets `[start_char, end_char)` naar canonieke UTF-8 byte-offsets.
    #[must_use = "bronspanne-verificatie moet worden gecontroleerd"]
    pub fn from_char_offsets(
        source_file: impl Into<String>,
        raw_text: &str,
        start_char: usize,
        end_char: usize,
        expected_quote: Option<&str>,
    ) -> Result<Self, SpanError> {
        if start_char >= end_char {
            return Err(SpanError::InvalidCharOffsets {
                start_char,
                end_char,
            });
        }
        let mut start_byte = None;
        let mut end_byte = None;
        let mut count = 0usize;
        for (byte_idx, _) in raw_text.char_indices() {
            if count == start_char {
                start_byte = Some(byte_idx);
            }
            if count == end_char {
                end_byte = Some(byte_idx);
                break;
            }
            count += 1;
        }
        if count == end_char && end_byte.is_none() {
            end_byte = Some(raw_text.len());
        }
        let (Some(sb), Some(eb)) = (start_byte, end_byte) else {
            return Err(SpanError::InvalidCharOffsets {
                start_char,
                end_char,
            });
        };
        Self::verify(source_file, raw_text, None, sb, eb, expected_quote)
    }

    /// Herverifieert een gedeserialiseerde `SourceSpan` volledig (incl. regelnummer én citaatstatus!).
    #[must_use = "herverificatie moet worden gecontroleerd"]
    pub fn reverify(&self, raw_text: &str) -> Result<(), SpanError> {
        let checked = Self::verify(
            self.source_file.clone(),
            raw_text,
            Some(self.source_hash),
            self.start_byte,
            self.end_byte,
            Some(&self.literal_quote),
        )?;
        if checked.line != self.line {
            return Err(SpanError::LineMismatch {
                expected: self.line,
                actual: checked.line,
            });
        }
        if checked.is_quoted_reply != self.is_quoted_reply {
            return Err(SpanError::QuotedReplyMismatch);
        }
        Ok(())
    }

    pub fn source_file(&self) -> &str {
        &self.source_file
    }

    pub fn source_hash(&self) -> ContentHash {
        self.source_hash
    }

    pub fn start_byte(&self) -> usize {
        self.start_byte
    }

    pub fn end_byte(&self) -> usize {
        self.end_byte
    }

    pub fn line(&self) -> usize {
        self.line
    }

    pub fn literal_quote(&self) -> &str {
        &self.literal_quote
    }

    pub fn is_quoted_reply(&self) -> bool {
        self.is_quoted_reply
    }
}

/// Eén tekstregel met exacte UTF-8 byte-offsets én markering of het om geciteerde mailhistorie gaat.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TextUnit {
    pub line: usize,
    pub start_byte: usize,
    pub end_byte: usize,
    pub text: String,
    pub is_quoted: bool,
}

fn is_range_inside_quoted_reply(raw: &str, start_byte: usize, end_byte: usize) -> bool {
    let units = extract_units_with_spans(raw);
    units
        .iter()
        .any(|u| u.is_quoted && u.start_byte < end_byte && start_byte < u.end_byte)
}

/// Geversioneerde regelsegmentatie op ruwe UTF-8 bytes zonder normalisatie (bewaart CRLF/BOM exact).
/// Herkent ook Outlook-antwoordblokken (`Van:` + `Verzonden:` / `From:` + `Sent:` na eigen tekst).
pub fn extract_units_with_spans(raw: &str) -> Vec<TextUnit> {
    let mut units = Vec::new();
    let mut in_quoted_block = false;
    let mut seen_body_line = false;
    let mut byte_offset = 0usize;

    let raw_lines: Vec<&str> = raw.split_inclusive('\n').collect();
    for (idx, raw_line) in raw_lines.iter().enumerate() {
        let line_no = idx + 1;
        let line_no_nl = raw_line.strip_suffix('\n').unwrap_or(raw_line);
        let line_no_cr = line_no_nl.strip_suffix('\r').unwrap_or(line_no_nl);

        let trimmed_start = line_no_cr.trim_start();
        let leading_ws = line_no_cr.len() - trimmed_start.len();
        let trimmed = trimmed_start.trim_end();

        if !trimmed.is_empty() {
            let lower = trimmed.to_lowercase();
            let next_lower = raw_lines
                .get(idx + 1)
                .map(|s| s.trim().to_lowercase())
                .unwrap_or_default();

            let is_outlook_quote = seen_body_line
                && ((lower.starts_with("van:") && next_lower.starts_with("verzonden:"))
                    || (lower.starts_with("from:") && next_lower.starts_with("sent:")));

            let is_quote_header = is_outlook_quote
                || (lower.starts_with("-----")
                    && (lower.contains("original message")
                        || lower.contains("oorspronkelijk bericht")))
                || (lower.starts_with("op ")
                    && (lower.contains(" schreef ") || next_lower.contains("schreef"))
                    && (lower.ends_with(':') || next_lower.ends_with(':')))
                || (lower.starts_with("on ") && lower.ends_with(" wrote:"));

            if is_quote_header {
                in_quoted_block = true;
            } else {
                let is_quoted = in_quoted_block || trimmed.starts_with('>');
                if !is_quoted
                    && !lower.starts_with("van:")
                    && !lower.starts_with("aan:")
                    && !lower.starts_with("datum:")
                    && !lower.starts_with("onderwerp:")
                    && !lower.starts_with("from:")
                    && !lower.starts_with("to:")
                    && !lower.starts_with("date:")
                    && !lower.starts_with("subject:")
                {
                    seen_body_line = true;
                }
                let start_byte = byte_offset + leading_ws;
                let end_byte = start_byte + trimmed.len();
                units.push(TextUnit {
                    line: line_no,
                    start_byte,
                    end_byte,
                    text: trimmed.to_string(),
                    is_quoted,
                });
            }
        }
        byte_offset += raw_line.len();
    }

    units
}
