#![forbid(unsafe_code)]

use crate::books::DossierRoot;
use crate::deed::{
    AssumptionVerdict, Authorities, Deed, DeedKind, DeedPayload, MembraneClass, WorkPartStatus,
    fold_deeds,
};
use crate::hash::ContentHash;
use crate::lattice::EuroSpan;
use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum MembraneError {
    #[error("werkdeel ontbreekt in gedeelde mandaten: {0}")]
    WorkPartNotFound(String),
    #[error("membraan weigert uitvoer van herroepen, verzacht of tegenstrijdig werkdeel ({0:?})")]
    WorkPartNotExecutable(WorkPartStatus),
    #[error("stuurteken of regeleinde geweigerd in geëxporteerd veld")]
    ControlCharacterBlocked,
    #[error("betaalstrook vereist een geverifieerde begunstigde (VerifiedPayee) met geldige IBAN")]
    UnverifiedPayee,
    #[error("ongeldig retourkenmerk of verkeerd dossier: {0}")]
    InvalidReturnCode(String),
    #[error("aanname hoort niet bij dit uitgegeven overdrachtsblad: {0}")]
    UnknownAssumption(String),
    #[error("ongeldig niet-positief bedrag op betaalstrook of UBL-factuur")]
    InvalidAmount,
    #[error("overdrachtsblad geweigerd: verbroken bronspanne in dossier ({0})")]
    BrokenSourceSpan(String),
    #[error("overdrachtsblad geweigerd: interne opvolging wijkt af van gedeelde opdracht")]
    InternalScopeDrift,
}

/// ISO-13616 IBAN mod-97 controle (Claude Opus Gate 1 #3!).
pub fn is_valid_iban(raw: &str) -> bool {
    let s: String = raw
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_uppercase();
    if s.len() < 15 || s.len() > 34 || !s.is_ascii() {
        return false;
    }
    let b = s.as_bytes();
    if !b[0].is_ascii_alphabetic()
        || !b[1].is_ascii_alphabetic()
        || !b[2].is_ascii_digit()
        || !b[3].is_ascii_digit()
    {
        return false;
    }
    if !b[4..].iter().all(|c| c.is_ascii_alphanumeric()) {
        return false;
    }
    let rearranged = format!("{}{}", &s[4..], &s[..4]);
    let mut rem: u32 = 0;
    for ch in rearranged.bytes() {
        if ch.is_ascii_digit() {
            rem = (rem * 10 + (ch - b'0') as u32) % 97;
        } else {
            let val = (ch - b'A' + 10) as u32;
            rem = (rem * 100 + val) % 97;
        }
    }
    rem == 1
}

fn sanitize_single_line(field: &str) -> Result<String, MembraneError> {
    if field.chars().any(|c| c.is_control()) {
        return Err(MembraneError::ControlCharacterBlocked);
    }
    Ok(field.trim().to_string())
}

/// Type-level Membraan klasse 1 (GEEN `Deserialize`, kan nooit via JSON worden gesmokkeld!).
/// Bepaalt herroepingen en uitvoerbaarheid over ALLE daden (incl. interne `Herroep`),
/// en exporteert uitsluitend expliciet vrijgegeven gedeelde velden.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Klasse1Blad {
    dossier_id: String,
    work_part: String,
    revision: u32,
    return_code: String,
    open_head_ids: Vec<ContentHash>,
    scope: String,
    exceptions: Vec<String>,
    open_assumptions: Vec<String>,
    contact: String,
    backup_circle: String,
    second_time_rights: String,
}

impl Klasse1Blad {
    pub fn build_from_dossier(
        dossier: &DossierRoot,
        work_part: &str,
        revision: u32,
        contact: &str,
        backup_circle: &str,
        second_time_rights: &str,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        Self::build_with_authorities(
            dossier,
            &Authorities::local_permissive(),
            work_part,
            revision,
            contact,
            backup_circle,
            second_time_rights,
        )
    }

    pub fn build_with_authorities(
        dossier: &DossierRoot,
        authorities: &Authorities,
        work_part: &str,
        revision: u32,
        contact: &str,
        backup_circle: &str,
        second_time_rights: &str,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        // 0. Controleer eerst of alle bronspannes nog verifieerbaar zijn (Codex Gate 2 P0!).
        let reconstructed = dossier.reconstruct_with_authorities(authorities)?;
        if let Some(first_err) = reconstructed.span_verification_errors.first() {
            return Err(Box::new(MembraneError::BrokenSourceSpan(first_err.clone())));
        }

        let all_deeds = dossier.list_deeds()?;

        // 1. Bepaal geldigheid & herroepingen over ALLE daden (ook interne Herroep trekt gedeeld mandaat in,
        // en een HEROPEND werkdeel mag NOOIT als stil actief overdrachtsblad worden herdrukt!).
        let full_views = fold_deeds(dossier.dossier_id(), &all_deeds, authorities);
        let full_view = full_views
            .get(work_part)
            .ok_or_else(|| MembraneError::WorkPartNotFound(work_part.to_string()))?;
        if matches!(
            full_view.status,
            WorkPartStatus::Heropend | WorkPartStatus::Verzacht | WorkPartStatus::Conflict
        ) {
            return Err(Box::new(MembraneError::WorkPartNotExecutable(
                full_view.status,
            )));
        }

        // 2. Exporteer UITSLUITEND inhoud uit expliciet gedeelde daden (`MembraneClass::Gedeeld`).
        let shared_deeds: Vec<Deed> = all_deeds
            .into_iter()
            .filter(|d| d.payload.membrane == MembraneClass::Gedeeld)
            .collect();
        let shared_views = fold_deeds(dossier.dossier_id(), &shared_deeds, authorities);
        let shared_view = shared_views
            .get(work_part)
            .ok_or_else(|| MembraneError::WorkPartNotFound(work_part.to_string()))?;
        if full_view.scope != shared_view.scope {
            return Err(Box::new(MembraneError::InternalScopeDrift));
        }

        // Filter uitsluitend open/nog te toetsen aannames (niet reeds weerlegde)
        let mut open_assumptions = Vec::new();
        for (a, verdict) in &shared_view.assumptions {
            if matches!(verdict, AssumptionVerdict::Open | AssumptionVerdict::Gedragen) {
                open_assumptions.push(sanitize_single_line(a)?);
            }
        }
        let mut exceptions = Vec::new();
        for ex in &shared_view.exceptions {
            exceptions.push(sanitize_single_line(ex)?);
        }

        let scope = sanitize_single_line(&shared_view.scope)?;
        let contact = sanitize_single_line(contact)?;
        let backup_circle = sanitize_single_line(backup_circle)?;
        let second_time_rights = sanitize_single_line(second_time_rights)?;

        // 128-bit (32 hex) retourkenmerk gebonden aan dossier, werkdeel, revisie en causale Open-koppen
        let head_hash = ContentHash::of_canonical(
            "klasse1-return-code",
            &(
                dossier.dossier_id(),
                work_part,
                revision,
                &shared_view.active_open_heads,
            ),
        )?;
        let return_code = format!(
            "SUB-{}-R{revision}",
            head_hash.to_hex()[..32].to_uppercase()
        );

        Ok(Self {
            dossier_id: sanitize_single_line(dossier.dossier_id())?,
            work_part: sanitize_single_line(work_part)?,
            revision,
            return_code,
            open_head_ids: shared_view.active_open_heads.clone(),
            scope,
            exceptions,
            open_assumptions,
            contact,
            backup_circle,
            second_time_rights,
        })
    }

    pub fn dossier_id(&self) -> &str {
        &self.dossier_id
    }

    pub fn return_code(&self) -> &str {
        &self.return_code
    }

    pub fn work_part(&self) -> &str {
        &self.work_part
    }

    pub fn open_head_ids(&self) -> &[ContentHash] {
        &self.open_head_ids
    }

    pub fn open_assumptions(&self) -> &[String] {
        &self.open_assumptions
    }

    /// Rendert een rustig, 100% offline leesbaar Overdrachtsblad (papier of telefoon zonder account).
    pub fn render_overdrachtsblad_txt(&self) -> String {
        let mut out = vec![
            "OVERDRACHTSBLAD (MEMBRAAN KLASSE 1)".to_string(),
            "================================================".to_string(),
            format!("DOSSIER: {}", self.dossier_id),
            format!("WERKDEEL: {} (revisie {})", self.work_part, self.revision),
            format!("RETOURKENMERK: {}", self.return_code),
            String::new(),
            format!("AFSPRAAK: {}", self.scope),
        ];
        if !self.exceptions.is_empty() {
            out.push("GRENZEN EN UITZONDERINGEN:".to_string());
            for ex in &self.exceptions {
                out.push(format!("  - {ex}"));
            }
        }
        if !self.open_assumptions.is_empty() {
            out.push("AANNAMES TER PLEKKE TE CONTROLEREN:".to_string());
            for a in &self.open_assumptions {
                out.push(format!("  - {a}"));
            }
        }
        out.push(String::new());
        out.push(format!("TERUGWEG / CONTACT: {}", self.contact));
        out.push(format!(
            "VANGNETKRING (OOK NA VERTREK MAKER): {}",
            self.backup_circle
        ));
        out.push(format!(
            "RECHT BIJ DE TWEEDE KEER: {}",
            self.second_time_rights
        ));
        out.push(String::new());
        out.join("\n")
    }
}

/// Geverifieerde begunstigde: GEEN `Deserialize` en `pub(crate)` constructor met echte ISO-13616 IBAN mod-97 check!
/// Alleen te verkrijgen via `BankNotary` na VoP-naamcheck + rekeningcontinuiteit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct VerifiedPayee {
    legal_name: String,
    iban: String,
}

impl VerifiedPayee {
    pub(crate) fn new_verified(
        legal_name: impl Into<String>,
        iban: impl Into<String>,
    ) -> Result<Self, MembraneError> {
        let legal_name = sanitize_single_line(&legal_name.into())?;
        let iban: String = iban
            .into()
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_uppercase();
        if legal_name.is_empty() || !is_valid_iban(&iban) {
            return Err(MembraneError::UnverifiedPayee);
        }
        Ok(Self { legal_name, iban })
    }

    pub fn legal_name(&self) -> &str {
        &self.legal_name
    }

    pub fn iban(&self) -> &str {
        &self.iban
    }
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Rendert een echt, minimaal inleesbaar UBL-2.1 XML-factuurfragment bij de Tweede-Keer-Strook.
/// Weigert niet-positieve bedragen (Codex Gate 2 P0!).
pub fn render_minimal_ubl_xml(
    blad: &Klasse1Blad,
    payee: &VerifiedPayee,
    euro_span: &EuroSpan,
) -> Result<String, MembraneError> {
    if euro_span.amount.0 <= 0 {
        return Err(MembraneError::InvalidAmount);
    }
    let abs = euro_span.amount.0 as u64;
    let amount_str = format!("{}.{:02}", abs / 100, abs % 100);
    Ok(format!(
        "<Invoice xmlns=\"urn:oasis:names:specification:ubl:schema:xsd:Invoice-2\" \
xmlns:cbc=\"urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2\" \
xmlns:cac=\"urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2\">\
<cbc:ID>{id}</cbc:ID>\
<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>\
<cac:AccountingSupplierParty><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>{name}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>\
<cac:PaymentMeans><cbc:PaymentMeansCode>30</cbc:PaymentMeansCode><cbc:PaymentID>{id}</cbc:PaymentID><cac:PayeeFinancialAccount><cbc:ID>{iban}</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>\
<cac:LegalMonetaryTotal><cbc:PayableAmount currencyID=\"EUR\">{amt}</cbc:PayableAmount></cac:LegalMonetaryTotal>\
</Invoice>",
        id = xml_escape(blad.return_code()),
        name = xml_escape(payee.legal_name()),
        iban = xml_escape(payee.iban()),
        amt = amount_str
    ))
}

/// Tweede-Keer-Strook met exact 4 vaste regels (werkt ook wettig zonder eurobedrag bij `euro_span: None`!).
pub fn render_tweede_keer_strook(
    blad: &Klasse1Blad,
    payee: Option<&VerifiedPayee>,
    euro_span: Option<&EuroSpan>,
) -> Result<String, MembraneError> {
    let line1 = match (euro_span, payee) {
        (Some(es), Some(p)) => {
            if es.amount.0 <= 0 {
                return Err(MembraneError::InvalidAmount);
            }
            format!(
                "1. BETALING & NAAMCHECK: {} overmaken naar {} t.n.v. {}. Controleer de naamcheck van uw bank. Ziet u een andere naam, betaal dan niet.",
                es.amount.format_eur(),
                p.iban(),
                p.legal_name()
            )
        }
        (Some(_), None) => return Err(MembraneError::UnverifiedPayee),
        (None, _) => {
            "1. SLUITING ZONDER EUROBEDRAG: directe uitwisseling of open kennis zonder geldstroom (eurospan wettig leeg)."
                .to_string()
        }
    };

    let line2 = match (euro_span, payee) {
        (Some(es), Some(p)) => format!(
            "2. INGEBEDDE UBL-2.1 XML: {}",
            render_minimal_ubl_xml(blad, p, es)?
        ),
        _ => format!(
            "2. OPEN OVERDRACHTSGEGEVENS: SUBSTRATE-OPEN | kenmerk={} | werkdeel={}",
            blad.return_code(),
            blad.work_part()
        ),
    };

    let line3 = format!(
        "3. RETOURKENMERK VOOR VRAGEN OF HEROPENING: noem code {} (ook zonder account, per mail, brief of pen).",
        blad.return_code()
    );
    let line4 = format!("4. DE TWEEDE KEER: {}", blad.second_time_rights);

    Ok([
        "TWEEDE-KEER-STROOK".to_string(),
        "------------------------------------------------".to_string(),
        line1,
        line2,
        line3,
        line4,
        String::new(),
    ]
    .join("\n"))
}

/// Offline reactie van een ontvanger zonder account (bijv. "Er staan twee appelbomen!").
/// Gate 1 fixes: controleert `dossier_id`, controleert `affected_assumption` tegen het blad,
/// legt auteur vast als `offline:<return_code>` en koppelt `parents` aan de actuele Open-koppen!
pub fn apply_offline_reopen_reply(
    dossier: &DossierRoot,
    blad: &Klasse1Blad,
    provided_code: &str,
    affected_assumption: &str,
    observation: &str,
) -> Result<Deed, Box<dyn std::error::Error>> {
    if blad.dossier_id() != dossier.dossier_id() {
        return Err(Box::new(MembraneError::InvalidReturnCode(
            "overdrachtsblad behoort tot een ander dossier".into(),
        )));
    }
    if provided_code.trim() != blad.return_code() {
        return Err(Box::new(MembraneError::InvalidReturnCode(
            provided_code.to_string(),
        )));
    }
    if !blad.open_assumptions().iter().any(|a| a == affected_assumption) {
        return Err(Box::new(MembraneError::UnknownAssumption(
            affected_assumption.to_string(),
        )));
    }
    let author = format!("offline:{}", blad.return_code());
    let next_seq = dossier
        .list_deeds()?
        .iter()
        .filter(|d| d.payload.author == author)
        .map(|d| d.payload.author_seq)
        .max()
        .unwrap_or(0)
        + 1;

    let deed = dossier.append_deed(DeedPayload {
        dossier_id: dossier.dossier_id().to_string(),
        author,
        author_seq: next_seq,
        membrane: MembraneClass::Gedeeld,
        kind: DeedKind::Heropen {
            work_part: blad.work_part().to_string(),
            affected_assumption: affected_assumption.to_string(),
            verdict: AssumptionVerdict::Weerlegd,
            summary: sanitize_single_line(observation)?,
        },
        span: None,
        relations: Vec::new(),
        euro_span: None,
        parents: blad.open_head_ids().iter().copied().collect(),
    })?;
    Ok(deed)
}

#[allow(clippy::too_many_arguments)]
pub fn export_klasse1_bytes(
    dossier: &DossierRoot,
    work_part: &str,
    revision: u32,
    contact: &str,
    backup_circle: &str,
    second_time_rights: &str,
    payee: Option<&VerifiedPayee>,
    euro_span: Option<&EuroSpan>,
) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    let blad = Klasse1Blad::build_from_dossier(
        dossier,
        work_part,
        revision,
        contact,
        backup_circle,
        second_time_rights,
    )?;
    let mut out = blad.render_overdrachtsblad_txt();
    out.push('\n');
    out.push_str(&render_tweede_keer_strook(&blad, payee, euro_span)?);
    Ok(out.into_bytes())
}
