#![forbid(unsafe_code)]

use crate::deed::{
    Authorities, Deed, DeedKind, DeedPayload, EvidenceRelation, MembraneClass, WorkPartStatus,
    WorkPartView, fold_deeds,
};
use crate::hash::{ContentHash, HashError, reject_duplicate_json_keys};
use crate::lattice::EuroSpan;
use crate::span::{SourceSpan, SpanError};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use thiserror::Error;

pub const CACHE_DIR_NAME: &str = ".substrate-cache";
const BOOK_DIRS: [&str; 4] = ["Stukken", "Bron", "Mandaat", "Gevolg"];
const JSON_MARKER: &str = "--- SUBSTRATE-MACHINE-JSON-v2 ---";
const LEGACY_JSON_MARKER: &str = "--- SUBSTRATE-MACHINE-JSON ---";
static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Error)]
pub enum BookError {
    #[error("I/O-fout in dossiermap: {0}")]
    Io(#[from] std::io::Error),
    #[error("symlink geweigerd op pad: {0}")]
    SymlinkRefused(String),
    #[error("ongeldige of onveilige bestandsnaam: {0}")]
    InvalidFilename(String),
    #[error("onveranderlijk bronstuk bestaat al met andere inhoud: {0}")]
    ImmutableSourceExists(String),
    #[error("bestaande doelmap is al bezet en wordt niet gewist: {0}")]
    TargetDirExists(String),
    #[error("bronbestand ontbreekt in Stukken/: {0}")]
    MissingSource(String),
    #[error("bronspanne geweigerd: {0}")]
    Span(#[from] SpanError),
    #[error("hash- of JSON-fout: {0}")]
    Hash(#[from] HashError),
    #[error("JSON parse-fout: {0}")]
    Json(#[from] serde_json::Error),
    #[error("ongeldige of tegenstrijdige Substrate-korrel: {0}")]
    CorruptRecord(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StukDescriptor {
    pub filename: String,
    pub rel_path: String,
    pub sha256: ContentHash,
    pub bytes: usize,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestReport {
    pub valid: bool,
    pub checked_files: usize,
    pub mismatches: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReconstructedState {
    pub dossier_id: String,
    pub has_cache: bool,
    pub stukken_count: usize,
    pub deeds_count: usize,
    pub span_verification_errors: Vec<String>,
    pub work_parts: BTreeMap<String, WorkPartView>,
    pub open_work_parts: Vec<String>,
    pub completed_work_parts: Vec<String>,
    pub reopened_work_parts: Vec<String>,
    pub softened_work_parts: Vec<String>,
}

const LEES_MIJ_CONTENT: &str = "\
SUBSTRATE DOSSIERMAP (DE DRIE BOEKEN)
=====================================

Deze map is volledig zelfstandig en werkt zonder Substrate, zonder internet en zonder AI-model.
Je kunt deze hele map gewoon kopieren, archiveren of meenemen.

Structuur:
- Stukken/          Originele, onveranderlijke bestanden (mails, PDF-tekst, tekeningen, bonnen).
- Bron/             Waarnemingen en citaten met exacte UTF-8 bronspanne (regel en bytebereik).
- Mandaat/          Bekrachtigde afspraken, voorwaarden, uitzonderingen en aannames.
- Gevolg/           Aantoonbare uitvoering, metingen, betalingen, correcties en heropeningen.
- Werkblad.txt      Actuele leesbare stand, open vondsten, leemtes en terugweg.
- manifest.sha256   Tweezijdige controlesommen (standaard sha256sum -c formaat).

De map .substrate-cache/ (indien aanwezig) bevat alleen wegwerpbare hulplagen.
Verwijder .substrate-cache/ en de applicatie: alles in Stukken/, Bron/, Mandaat/ en Gevolg/
blijft onveranderd en 100% offline reconstrueerbaar.
";

fn assert_no_symlink_components(root: &Path, target: &Path) -> Result<(), BookError> {
    if let Ok(rel) = target.strip_prefix(root) {
        let mut cur = root.to_path_buf();
        if let Ok(m) = fs::symlink_metadata(&cur)
            && m.file_type().is_symlink()
        {
            return Err(BookError::SymlinkRefused(cur.display().to_string()));
        }
        for comp in rel.components() {
            cur.push(comp);
            if let Ok(m) = fs::symlink_metadata(&cur)
                && m.file_type().is_symlink()
            {
                return Err(BookError::SymlinkRefused(cur.display().to_string()));
            }
        }
    } else if let Ok(m) = fs::symlink_metadata(target)
        && m.file_type().is_symlink()
    {
        return Err(BookError::SymlinkRefused(target.display().to_string()));
    }
    Ok(())
}

/// Crash-veilig atomair schrijven: weigert symlinks in het hele pad, gebruikt exclusief uniek tijdelijk bestand,
/// sync_all op bestand én oudermap na rename.
fn write_atomic_no_symlink(root: &Path, path: &Path, bytes: &[u8]) -> Result<(), BookError> {
    assert_no_symlink_components(root, path)?;
    let parent = path
        .parent()
        .ok_or_else(|| BookError::InvalidFilename(path.display().to_string()))?;
    fs::create_dir_all(parent)?;
    assert_no_symlink_components(root, parent)?;

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| BookError::InvalidFilename(path.display().to_string()))?;
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp = parent.join(format!(".{file_name}.tmp.{}.{seq}", std::process::id()));
    {
        let mut f = OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path)?;
    if let Ok(dir_handle) = File::open(parent) {
        let _ = dir_handle.sync_all();
    }
    Ok(())
}

fn sanitize_filename(name: &str) -> Result<String, BookError> {
    let p = Path::new(name);
    if p.components().count() != 1 {
        return Err(BookError::InvalidFilename(name.into()));
    }
    let Some(Component::Normal(os)) = p.components().next() else {
        return Err(BookError::InvalidFilename(name.into()));
    };
    let base = os
        .to_str()
        .ok_or_else(|| BookError::InvalidFilename(name.into()))?;
    if base.is_empty() || base.starts_with('.') {
        return Err(BookError::InvalidFilename(name.into()));
    }
    Ok(base.to_string())
}

fn book_dir_for_kind(kind: &DeedKind) -> &'static str {
    match kind {
        DeedKind::Span { .. } => "Bron",
        DeedKind::Open { .. } => "Mandaat",
        DeedKind::Getuig { .. }
        | DeedKind::Sluit { .. }
        | DeedKind::Heropen { .. }
        | DeedKind::Herroep { .. } => "Gevolg",
    }
}

fn serialize_deed_txt(deed: &Deed) -> Result<String, BookError> {
    let book = book_dir_for_kind(&deed.payload.kind);
    let mut lines = vec![
        "SUBSTRATE-KORREL v2 (UTF-8)".to_string(),
        format!("ID: {}", deed.id),
        format!("BOEK: {book}"),
        format!("DOSSIER: {}", deed.payload.dossier_id),
        format!(
            "AUTEUR: {} (volgnr {})",
            deed.payload.author, deed.payload.author_seq
        ),
        format!("MEMBRAAN: {:?}", deed.payload.membrane),
    ];
    if let Some(span) = &deed.payload.span {
        lines.push(format!(
            "BRONBESTAND: {} (sha256:{})",
            span.source_file(),
            span.source_hash()
        ));
        lines.push(format!(
            "BEWIJSPLAATS: regel {}, bytes {}..{}",
            span.line(),
            span.start_byte(),
            span.end_byte()
        ));
        lines.push(format!(
            "CITAAT: \"{}\"",
            span.literal_quote().replace(['\r', '\n'], " ")
        ));
    }
    if let Some(euro) = &deed.payload.euro_span {
        lines.push(format!(
            "EUROSPAN: {} (btw {} bps)",
            euro.amount.format_eur(),
            euro.vat_basis_points
        ));
    }
    lines.push(String::new());
    lines.push(JSON_MARKER.to_string());
    lines.push(serde_json::to_string_pretty(deed)?);
    lines.push(String::new());
    Ok(lines.join("\n"))
}

fn parse_deed_txt(raw: &str, path_hint: &str) -> Result<Deed, BookError> {
    // Scan op regelgrenzen van achter naar voren (ondersteunt v2 én legacy marker; bestand tegen markers in citaten!).
    let mut candidate_starts = Vec::new();
    let mut offset = 0usize;
    for line in raw.split_inclusive('\n') {
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed == JSON_MARKER || trimmed == LEGACY_JSON_MARKER {
            candidate_starts.push(offset + line.len());
        }
        offset += line.len();
    }
    for start in candidate_starts.into_iter().rev() {
        let json_part = raw[start..].trim();
        if json_part.is_empty() || !json_part.starts_with('{') {
            continue;
        }
        reject_duplicate_json_keys(json_part)?;
        let deed: Deed = serde_json::from_str(json_part)?;
        if !deed.verify_id() {
            return Err(BookError::CorruptRecord(format!(
                "inhoudshash klopt niet voor {path_hint}"
            )));
        }
        return Ok(deed);
    }
    Err(BookError::CorruptRecord(path_hint.to_string()))
}

#[derive(Debug, Clone)]
pub struct DossierRoot {
    root_dir: PathBuf,
    dossier_id: String,
}

impl DossierRoot {
    pub fn new(root_dir: impl AsRef<Path>, dossier_id: impl Into<String>) -> Self {
        Self {
            root_dir: root_dir.as_ref().to_path_buf(),
            dossier_id: dossier_id.into(),
        }
    }

    pub fn root_dir(&self) -> &Path {
        &self.root_dir
    }

    pub fn dossier_id(&self) -> &str {
        &self.dossier_id
    }

    pub fn init(&self) -> Result<(), BookError> {
        fs::create_dir_all(&self.root_dir)?;
        assert_no_symlink_components(&self.root_dir, &self.root_dir)?;
        for d in BOOK_DIRS {
            let p = self.root_dir.join(d);
            fs::create_dir_all(&p)?;
            assert_no_symlink_components(&self.root_dir, &p)?;
        }
        let readme = self.root_dir.join("Lees mij.txt");
        if !readme.exists() {
            write_atomic_no_symlink(&self.root_dir, &readme, LEES_MIJ_CONTENT.as_bytes())?;
        }
        Ok(())
    }

    pub fn cache_dir(&self) -> Result<PathBuf, BookError> {
        let dir = self.root_dir.join(CACHE_DIR_NAME);
        assert_no_symlink_components(&self.root_dir, &dir)?;
        fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    pub fn clear_cache(&self) -> Result<(), BookError> {
        let dir = self.root_dir.join(CACHE_DIR_NAME);
        if dir.exists() {
            assert_no_symlink_components(&self.root_dir, &dir)?;
            fs::remove_dir_all(&dir)?;
        }
        Ok(())
    }

    pub fn has_cache(&self) -> bool {
        self.root_dir.join(CACHE_DIR_NAME).exists()
    }

    pub fn write_cache_file(&self, filename: &str, bytes: &[u8]) -> Result<(), BookError> {
        let clean = sanitize_filename(filename)?;
        let dir = self.cache_dir()?;
        let target = dir.join(clean);
        write_atomic_no_symlink(&self.root_dir, &target, bytes)
    }

    pub fn is_initialized_dossier(&self) -> bool {
        self.root_dir.join("Stukken").is_dir()
    }

    /// Voegt een ONVERANDERLIJK bronstuk toe aan `Stukken/` met race-vrije `create_new(true)`.
    /// Exact dezelfde bytes zijn idempotent; andere bytes onder dezelfde naam worden GEWEIGERD (Codex Gate 1 & 2 P0!).
    pub fn add_stuk(&self, filename: &str, content: &str) -> Result<StukDescriptor, BookError> {
        self.init()?;
        let clean = sanitize_filename(filename)?;
        let target = self.root_dir.join("Stukken").join(&clean);
        assert_no_symlink_components(&self.root_dir, &target)?;
        let new_hash = ContentHash::of_bytes(content.as_bytes());
        match OpenOptions::new().write(true).create_new(true).open(&target) {
            Ok(mut f) => {
                f.write_all(content.as_bytes())?;
                f.sync_all()?;
                if let Some(parent) = target.parent()
                    && let Ok(dir_handle) = File::open(parent)
                {
                    let _ = dir_handle.sync_all();
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                assert_no_symlink_components(&self.root_dir, &target)?;
                let existing = fs::read(&target)?;
                let existing_hash = ContentHash::of_bytes(&existing);
                if existing_hash != new_hash {
                    return Err(BookError::ImmutableSourceExists(clean));
                }
                return Ok(StukDescriptor {
                    rel_path: format!("Stukken/{clean}"),
                    filename: clean,
                    sha256: existing_hash,
                    bytes: content.len(),
                    text: content.to_string(),
                });
            }
            Err(e) => return Err(BookError::Io(e)),
        }
        self.update_manifest()?;
        Ok(StukDescriptor {
            rel_path: format!("Stukken/{clean}"),
            filename: clean,
            sha256: new_hash,
            bytes: content.len(),
            text: content.to_string(),
        })
    }

    pub fn read_stuk(&self, filename: &str) -> Result<StukDescriptor, BookError> {
        let clean = sanitize_filename(filename)?;
        let target = self.root_dir.join("Stukken").join(&clean);
        assert_no_symlink_components(&self.root_dir, &target)?;
        if !target.exists() {
            return Err(BookError::MissingSource(clean));
        }
        let text = fs::read_to_string(&target)?;
        Ok(StukDescriptor {
            rel_path: format!("Stukken/{clean}"),
            filename: clean,
            sha256: ContentHash::of_bytes(text.as_bytes()),
            bytes: text.len(),
            text,
        })
    }

    pub fn list_stukken(&self) -> Result<Vec<StukDescriptor>, BookError> {
        let (stukken, _) = self.list_stukken_with_skipped()?;
        Ok(stukken)
    }

    /// Leest bronbestanden uit `Stukken/` indien aanwezig, of anders direct leesbare tekstbestanden
    /// uit een onvoorbereide gebruikersmap zonder die map te muteren (Codex Gate 2 #2!).
    pub fn list_stukken_with_skipped(
        &self,
    ) -> Result<(Vec<StukDescriptor>, Vec<String>), BookError> {
        let stukken_dir = self.root_dir.join("Stukken");
        if stukken_dir.is_dir() {
            assert_no_symlink_components(&self.root_dir, &stukken_dir)?;
            let mut names = Vec::new();
            for entry in fs::read_dir(&stukken_dir)? {
                let entry = entry?;
                if let Some(name) = entry.file_name().to_str()
                    && !name.starts_with('.')
                {
                    names.push(name.to_string());
                }
            }
            names.sort();
            let mut out = Vec::new();
            let mut skipped = Vec::new();
            for n in names {
                let target = stukken_dir.join(&n);
                if target.is_dir() {
                    skipped.push(format!("Stukken/{n} (submap overgeslagen)"));
                    continue;
                }
                match self.read_stuk(&n) {
                    Ok(s) => out.push(s),
                    Err(_) => skipped.push(format!("Stukken/{n} (niet als UTF-8 tekst leesbaar)")),
                }
            }
            return Ok((out, skipped));
        }

        if !self.root_dir.exists() {
            return Ok((Vec::new(), Vec::new()));
        }
        assert_no_symlink_components(&self.root_dir, &self.root_dir)?;
        let mut names = Vec::new();
        for entry in fs::read_dir(&self.root_dir)? {
            let entry = entry?;
            if let Some(name) = entry.file_name().to_str()
                && !name.starts_with('.')
                && name != "Lees mij.txt"
                && name != "Werkblad.txt"
                && name != "manifest.sha256"
            {
                names.push(name.to_string());
            }
        }
        names.sort();
        let allowed_ext = ["txt", "md", "eml", "csv", "log", "json", "xml"];
        let mut out = Vec::new();
        let mut skipped = Vec::new();
        for n in names {
            let target = self.root_dir.join(&n);
            if let Ok(meta) = fs::symlink_metadata(&target)
                && (meta.file_type().is_symlink() || meta.is_dir())
            {
                skipped.push(format!("{n} (map of symlink overgeslagen)"));
                continue;
            }
            let ext_ok = target
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| allowed_ext.contains(&e.to_ascii_lowercase().as_str()))
                .unwrap_or(false);
            if !ext_ok {
                skipped.push(format!("{n} (geen ondersteund tekstformaat)"));
                continue;
            }
            match fs::read_to_string(&target) {
                Ok(text) => out.push(StukDescriptor {
                    rel_path: n.clone(),
                    filename: n,
                    sha256: ContentHash::of_bytes(text.as_bytes()),
                    bytes: text.len(),
                    text,
                }),
                Err(_) => skipped.push(format!("{n} (ongeldige UTF-8 overgeslagen)")),
            }
        }
        Ok((out, skipped))
    }

    /// Voegt een canonieke daad append-only toe onder zijn VOLLEDIGE 64-hex `ContentHash`.
    /// Controleert dat het dossier overeenkomt, herverifieert `SourceSpan` tegen `Stukken/`,
    /// en weigert een geciteerde mailregel als basis voor een nieuw `Open`-mandaat.
    pub fn append_deed(&self, payload: DeedPayload) -> Result<Deed, BookError> {
        self.init()?;
        if payload.dossier_id != self.dossier_id {
            return Err(BookError::CorruptRecord(format!(
                "dossier_id {} past niet bij map {}",
                payload.dossier_id, self.dossier_id
            )));
        }
        if let Some(span) = &payload.span {
            let stuk = self.read_stuk(span.source_file())?;
            span.reverify(&stuk.text)?;
            if matches!(payload.kind, DeedKind::Open { .. }) && span.is_quoted_reply() {
                return Err(BookError::Span(SpanError::QuotedReplyMismatch));
            }
        }
        let deed = Deed::seal(payload)?;
        let book = book_dir_for_kind(&deed.payload.kind);
        // Volledige 64-hex hash als bestandsnaam voorkomt 12-hex botsingen (Codex Gate 1!)
        let file = self.root_dir.join(book).join(format!("{}.txt", deed.id));
        if file.exists() {
            let existing_raw = fs::read_to_string(&file)?;
            let existing_deed = parse_deed_txt(&existing_raw, &format!("{book}/{}.txt", deed.id))?;
            if existing_deed != deed {
                return Err(BookError::CorruptRecord(format!(
                    "bestaand bestand {book}/{}.txt wijkt af van aangeboden daad",
                    deed.id
                )));
            }
        } else {
            let serialized = serialize_deed_txt(&deed)?;
            write_atomic_no_symlink(&self.root_dir, &file, serialized.as_bytes())?;
        }
        if !self.root_dir.join("Werkblad.txt").exists() {
            self.write_werkblad(&[])?;
        }
        self.update_manifest()?;
        Ok(deed)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn append_verified_span(
        &self,
        author: &str,
        author_seq: u64,
        membrane: MembraneClass,
        source_file: &str,
        start_byte: usize,
        end_byte: usize,
        expected_quote: Option<&str>,
        kind: DeedKind,
        relations: Vec<EvidenceRelation>,
        euro_span: Option<EuroSpan>,
    ) -> Result<Deed, BookError> {
        let stuk = self.read_stuk(source_file)?;
        let span = SourceSpan::verify(
            &stuk.filename,
            &stuk.text,
            Some(stuk.sha256),
            start_byte,
            end_byte,
            expected_quote,
        )?;
        self.append_deed(DeedPayload {
            dossier_id: self.dossier_id.clone(),
            author: author.to_string(),
            author_seq,
            membrane,
            kind,
            span: Some(span),
            relations,
            euro_span,
            parents: Default::default(),
        })
    }

    pub fn list_deeds(&self) -> Result<Vec<Deed>, BookError> {
        let mut deeds = Vec::new();
        for book in ["Bron", "Mandaat", "Gevolg"] {
            let dir = self.root_dir.join(book);
            if !dir.exists() {
                continue;
            }
            assert_no_symlink_components(&self.root_dir, &dir)?;
            let mut names = Vec::new();
            for entry in fs::read_dir(&dir)? {
                let entry = entry?;
                if let Some(name) = entry.file_name().to_str()
                    && name.ends_with(".txt")
                    && !name.starts_with('.')
                {
                    names.push(name.to_string());
                }
            }
            names.sort();
            for n in names {
                let p = dir.join(&n);
                assert_no_symlink_components(&self.root_dir, &p)?;
                let raw = fs::read_to_string(&p)?;
                deeds.push(parse_deed_txt(&raw, &format!("{book}/{n}"))?);
            }
        }
        Ok(deeds)
    }

    pub fn reconstruct(&self) -> Result<ReconstructedState, BookError> {
        self.reconstruct_with_authorities(&Authorities::local_permissive())
    }

    /// Reconstrueert de volledige staat offline én herverifieert elke bronspanne in elke daad tegen `Stukken/`.
    pub fn reconstruct_with_authorities(
        &self,
        authorities: &Authorities,
    ) -> Result<ReconstructedState, BookError> {
        let stukken = self.list_stukken()?;
        let stuk_map: BTreeMap<String, &StukDescriptor> = stukken
            .iter()
            .map(|s| (s.filename.clone(), s))
            .collect();

        let deeds = self.list_deeds()?;
        let deeds_count = deeds.len();
        let mut span_errors = Vec::new();
        let mut verified_deeds = Vec::with_capacity(deeds_count);
        for d in deeds {
            if let Some(sp) = &d.payload.span {
                match stuk_map.get(sp.source_file()) {
                    Some(stuk) => {
                        if let Err(e) = sp.reverify(&stuk.text) {
                            span_errors.push(format!("daad {}: {e}", d.id.short()));
                            continue;
                        }
                    }
                    None => {
                        span_errors.push(format!(
                            "daad {}: bronbestand {} ontbreekt in Stukken/",
                            d.id.short(),
                            sp.source_file()
                        ));
                        continue;
                    }
                }
            }
            verified_deeds.push(d);
        }

        let work_parts = fold_deeds(&self.dossier_id, &verified_deeds, authorities);
        let mut open = Vec::new();
        let mut completed = Vec::new();
        let mut reopened = Vec::new();
        let mut softened = Vec::new();
        for (k, v) in &work_parts {
            match v.status {
                WorkPartStatus::Open => open.push(k.clone()),
                WorkPartStatus::Afgerond => completed.push(k.clone()),
                WorkPartStatus::Heropend => reopened.push(k.clone()),
                WorkPartStatus::Verzacht | WorkPartStatus::Conflict => softened.push(k.clone()),
            }
        }
        Ok(ReconstructedState {
            dossier_id: self.dossier_id.clone(),
            has_cache: self.has_cache(),
            stukken_count: stukken.len(),
            deeds_count,
            span_verification_errors: span_errors,
            work_parts,
            open_work_parts: open,
            completed_work_parts: completed,
            reopened_work_parts: reopened,
            softened_work_parts: softened,
        })
    }

    /// Schrijft `Werkblad.txt` met zowel gevouwen werkdelen als gevonden open leemtes/vondsten (100% offline leesbaar!).
    pub fn write_werkblad(&self, extra_findings: &[String]) -> Result<(), BookError> {
        let state = self.reconstruct()?;
        let mut lines = vec![
            format!("WERKBLAD DOSSIER: {}", self.dossier_id),
            "================================================".to_string(),
            format!(
                "Stukken: {} | Daden: {} | Werkdelen: {}",
                state.stukken_count,
                state.deeds_count,
                state.work_parts.len()
            ),
            String::new(),
        ];
        if !extra_findings.is_empty() {
            lines.push("OPEN VONDSTEN EN LEEMTES:".to_string());
            for f in extra_findings {
                lines.push(format!("  * {f}"));
            }
            lines.push(String::new());
        }
        for (name, view) in &state.work_parts {
            lines.push(format!("- [{:?}] {name}: {}", view.status, view.scope));
            for ex in &view.exceptions {
                lines.push(format!("    Uitzondering: {ex}"));
            }
            for (a, verdict) in &view.assumptions {
                lines.push(format!("    Aanname ({verdict:?}): {a}"));
            }
        }
        lines.push(String::new());
        write_atomic_no_symlink(
            &self.root_dir,
            &self.root_dir.join("Werkblad.txt"),
            lines.join("\n").as_bytes(),
        )
    }

    /// Schrijft `manifest.sha256` in standaard `sha256sum -c` formaat (`<hex>  <rel_path>`).
    pub fn update_manifest(&self) -> Result<(), BookError> {
        let mut rel_files = Vec::new();
        collect_manifest_files(&self.root_dir, Path::new(""), &mut rel_files)?;
        rel_files.sort();
        let mut lines = Vec::with_capacity(rel_files.len());
        for rel in rel_files {
            let bytes = fs::read(self.root_dir.join(&rel))?;
            let h = ContentHash::of_bytes(&bytes);
            lines.push(format!("{h}  {rel}"));
        }
        let body = if lines.is_empty() {
            String::new()
        } else {
            format!("{}\n", lines.join("\n"))
        };
        write_atomic_no_symlink(
            &self.root_dir,
            &self.root_dir.join("manifest.sha256"),
            body.as_bytes(),
        )
    }

    /// Tweezijdige manifest-verificatie (Codex Gate 1!):
    /// Weigert lege/onvolledige manifesten, dubbele regels, `..`/absolute paden, symlinks en niet-vermelde bestanden.
    pub fn verify_manifest(&self) -> Result<ManifestReport, BookError> {
        let mpath = self.root_dir.join("manifest.sha256");
        if !mpath.exists() {
            return Ok(ManifestReport {
                valid: false,
                checked_files: 0,
                mismatches: vec!["manifest.sha256 ontbreekt".into()],
            });
        }
        assert_no_symlink_components(&self.root_dir, &mpath)?;
        let raw = fs::read_to_string(&mpath)?;

        let mut actual_files = Vec::new();
        collect_manifest_files(&self.root_dir, Path::new(""), &mut actual_files)?;
        let actual_set: BTreeSet<String> = actual_files.into_iter().collect();

        let mut listed_set: BTreeSet<String> = BTreeSet::new();
        let mut checked = 0usize;
        let mut mismatches = Vec::new();

        for line in raw.lines().filter(|l| !l.trim().is_empty()) {
            let Some((hex, rel)) = line.split_once("  ") else {
                mismatches.push(format!("ongeldige regel: {line}"));
                continue;
            };
            // Weiger pad-traversal en absolute paden
            let rel_path = Path::new(rel);
            let safe_rel = !rel_path.is_absolute()
                && rel_path
                    .components()
                    .all(|c| matches!(c, Component::Normal(_)));
            if !safe_rel {
                mismatches.push(format!("onveilig manifestpad geweigerd: {rel}"));
                continue;
            }
            if !listed_set.insert(rel.to_string()) {
                mismatches.push(format!("dubbel manifestpad geweigerd: {rel}"));
                continue;
            }
            checked += 1;
            let full = self.root_dir.join(rel);
            if assert_no_symlink_components(&self.root_dir, &full).is_err() {
                mismatches.push(format!("symlink geweigerd: {rel}"));
                continue;
            }
            if !full.is_file() {
                mismatches.push(format!("ontbreekt op schijf: {rel}"));
                continue;
            }
            let bytes = fs::read(&full)?;
            let actual = ContentHash::of_bytes(&bytes).to_hex();
            if actual != hex {
                mismatches.push(format!("hash afwijkend: {rel}"));
            }
        }

        // Tweezijdige check: elk gepubliceerd bestand op schijf MOET in manifest.sha256 staan!
        for on_disk in &actual_set {
            if !listed_set.contains(on_disk) {
                mismatches.push(format!("niet-vermeld bestand op schijf: {on_disk}"));
            }
        }
        if checked == 0 {
            mismatches.push("leeg manifest geweigerd".into());
        }

        Ok(ManifestReport {
            valid: mismatches.is_empty(),
            checked_files: checked,
            mismatches,
        })
    }
}

fn collect_manifest_files(
    root: &Path,
    rel_prefix: &Path,
    out: &mut Vec<String>,
) -> Result<(), BookError> {
    let dir = root.join(rel_prefix);
    assert_no_symlink_components(root, &dir)?;
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name_str) = name.to_str() else {
            continue;
        };
        if name_str.starts_with('.') || name_str == CACHE_DIR_NAME || name_str == "manifest.sha256"
        {
            continue;
        }
        let child_path = entry.path();
        if fs::symlink_metadata(&child_path)?.file_type().is_symlink() {
            return Err(BookError::SymlinkRefused(child_path.display().to_string()));
        }
        let meta = entry.metadata()?;
        let child_rel = if rel_prefix.as_os_str().is_empty() {
            PathBuf::from(name_str)
        } else {
            rel_prefix.join(name_str)
        };
        if meta.is_dir() {
            collect_manifest_files(root, &child_rel, out)?;
        } else if meta.is_file() {
            out.push(child_rel.to_string_lossy().replace('\\', "/"));
        }
    }
    Ok(())
}
