// Substrate Persistent Store & Realistic Ecosystem Seed Data
// Atomic JSON persistence (fully exportable in open schema; drop-in replaceable by Postgres + pgvector).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DATA_PATH = path.resolve(__dirname, '../data/substrate.json');

export function createSeedState() {
  const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
  const daysFromNow = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString();

  return {
    version: '0.1.0',
    companies: [
      {
        id: 'cmp_nordic_cloud',
        slug: 'veluwe-cloud',
        name: 'Veluwe Cloud & Workplace',
        uboGroup: 'ubo_veluwe',
        sector: 'IT Managed Services & Cloud Workplace',
        customerProfile: 'Dutch healthcare clinics and mid-sized municipalities',
        region: 'Gelderland / NL',
        certifications: ['ISO-27001', 'NEN-7510'],
        autonomyLevel: 0,
        approvedActions: 4,
        coldQuotaUsed: 0,
        dismissedCardIds: [],
        demands: [
          {
            id: 'dem_vc_1',
            title: '24/7 SOC monitoring and NIS2 incident response partner',
            description: 'Need certified SOC monitoring and SIEM response for healthcare and municipality clients in weeks 11 to 16. No WordPress agencies.',
            skills: ['soc', 'siem', 'cybersecurity', 'nis2', 'monitoring', 'healthcare'],
            exclude: ['WordPress', 'marketing'],
            requiredCerts: ['ISO-27001'],
            weekStart: 11,
            weekEnd: 16,
            region: 'NL',
            remoteOk: true,
            sourceRef: 'email:thread-8821 (Municipality Deventer RFP)',
            observedAt: daysAgo(2),
            expiresAt: daysFromNow(30),
            status: 'hypothesis',
          },
        ],
        supplies: [
          {
            id: 'sup_vc_1',
            title: 'Microsoft 365 & Intune workplace migration engineers (2 FTE)',
            description: 'Certified cloud workplace engineers for M365 and Intune migrations in healthcare and public sector.',
            skills: ['m365', 'intune', 'azure', 'workplace', 'migration', 'healthcare'],
            weekStart: 10,
            weekEnd: 18,
            region: 'Gelderland / NL',
            remoteOk: true,
            sourceRef: 'planning:q1-roster',
            observedAt: daysAgo(1),
            expiresAt: daysFromNow(40),
            status: 'confirmed',
          },
        ],
        spends: [
          { id: 'sp_1', supplierId: 'cmp_ijssel_sec', category: 'Security audits', bankReconciled: true },
        ],
        proofs: [
          { id: 'pr_vc_1', counterpartyId: 'ext_zorg_oost', counterpartyUbo: 'ubo_zorg_oost', service: 'M365 Workplace', domain: 'healthcare', invoiceCount: 28, relationshipMonths: 28, bankReconciled: true, credited: false, paidAt: daysAgo(12) },
          { id: 'pr_vc_2', counterpartyId: 'ext_gem_apel', counterpartyUbo: 'ubo_gem_apel', service: 'Intune Migration', domain: 'municipality', invoiceCount: 14, relationshipMonths: 14, bankReconciled: true, credited: false, paidAt: daysAgo(19) },
          { id: 'pr_vc_3', counterpartyId: 'ext_kliniek_rijn', counterpartyUbo: 'ubo_kliniek_rijn', service: 'Cloud Workplace', domain: 'healthcare', invoiceCount: 22, relationshipMonths: 22, bankReconciled: true, credited: false, paidAt: daysAgo(25) },
          { id: 'pr_vc_4', counterpartyId: 'ext_zorg_noord', counterpartyUbo: 'ubo_zorg_noord', service: 'Azure Hosting', domain: 'healthcare', invoiceCount: 18, relationshipMonths: 18, bankReconciled: true, credited: false, paidAt: daysAgo(31) },
        ],
        internalAlerts: [
          {
            id: 'al_vc_1',
            title: '€4,800 in out-of-scope support tickets never invoiced',
            detail: 'Zorggroep Oost opened 31 out-of-contract Intune tickets since August based on your own ticket log and ledger.',
            sourceRef: 'own_ledger:moneybird + tickets:aug-nov',
            actionLabel: 'Prepare draft invoice',
          },
        ],
        privateTruths: [
          {
            id: 'pt_vc_1',
            text: 'We keep losing combined workplace + security tenders because we do not run our own 24/7 SOC.',
            sourceRef: 'owner_note:initial',
            observedAt: daysAgo(3),
            visibility: 'private_only',
          },
        ],
      },
      {
        id: 'cmp_ijssel_sec',
        slug: 'ijssel-cyber',
        name: 'IJssel Cyber Defense',
        uboGroup: 'ubo_ijssel',
        sector: 'Cybersecurity & 24/7 SOC Operations',
        customerProfile: 'Dutch healthcare clinics, municipalities, and critical infrastructure',
        region: 'Overijssel / NL',
        certifications: ['ISO-27001', 'SOC2'],
        autonomyLevel: 1,
        approvedActions: 12,
        coldQuotaUsed: 0,
        dismissedCardIds: [],
        demands: [
          {
            id: 'dem_ic_1',
            title: 'Intune & M365 endpoint hardening rollout partner',
            description: 'Need 2 experienced M365 Intune engineers to remediate endpoint findings for a healthcare client in weeks 11 to 15.',
            skills: ['intune', 'm365', 'workplace', 'azure', 'healthcare'],
            exclude: ['WordPress'],
            requiredCerts: ['ISO-27001'],
            weekStart: 11,
            weekEnd: 15,
            region: 'NL',
            remoteOk: true,
            sourceRef: 'project:remediation-402',
            observedAt: daysAgo(1),
            expiresAt: daysFromNow(30),
            status: 'confirmed',
          },
        ],
        supplies: [
          {
            id: 'sup_ic_1',
            title: '24/7 Managed SOC, SIEM monitoring & NIS2 incident response',
            description: 'Open onboarding capacity in weeks 11 to 17 for healthcare and municipality SOC/SIEM monitoring.',
            skills: ['soc', 'siem', 'cybersecurity', 'nis2', 'monitoring', 'incident'],
            weekStart: 11,
            weekEnd: 17,
            region: 'Overijssel / NL',
            remoteOk: true,
            sourceRef: 'capacity:soc-tier2',
            observedAt: daysAgo(1),
            expiresAt: daysFromNow(45),
            status: 'confirmed',
          },
        ],
        spends: [],
        proofs: [
          { id: 'pr_ic_1', counterpartyId: 'ext_hosp_1', counterpartyUbo: 'ubo_hosp_1', service: '24/7 SOC', domain: 'healthcare', invoiceCount: 30, relationshipMonths: 30, bankReconciled: true, credited: false, paidAt: daysAgo(8) },
          { id: 'pr_ic_2', counterpartyId: 'ext_gem_zwolle', counterpartyUbo: 'ubo_gem_zwolle', service: 'NIS2 SIEM', domain: 'municipality', invoiceCount: 16, relationshipMonths: 16, bankReconciled: true, credited: false, paidAt: daysAgo(15) },
          { id: 'pr_ic_3', counterpartyId: 'ext_water_nl', counterpartyUbo: 'ubo_water_nl', service: 'SOC Monitoring', domain: 'public', invoiceCount: 24, relationshipMonths: 24, bankReconciled: true, credited: false, paidAt: daysAgo(21) },
          { id: 'pr_ic_4', counterpartyId: 'cmp_nordic_cloud', counterpartyUbo: 'ubo_veluwe', service: 'Security Audit', domain: 'healthcare', invoiceCount: 5, relationshipMonths: 14, bankReconciled: true, credited: false, paidAt: daysAgo(30) },
          { id: 'pr_ic_5', counterpartyId: 'ext_care_west', counterpartyUbo: 'ubo_care_west', service: 'SOC Monitoring', domain: 'healthcare', invoiceCount: 12, relationshipMonths: 12, bankReconciled: true, credited: false, paidAt: daysAgo(40) },
          { id: 'pr_ic_6', counterpartyId: 'ext_infra_bv', counterpartyUbo: 'ubo_infra_bv', service: 'Incident Response', domain: 'public', invoiceCount: 9, relationshipMonths: 15, bankReconciled: true, credited: false, paidAt: daysAgo(45) },
        ],
        internalAlerts: [
          {
            id: 'al_ic_1',
            title: 'Two overlapping SIEM log-storage subscriptions detected',
            detail: 'Your own invoices show €1,140/month paid to a legacy log archive unused since September.',
            sourceRef: 'own_ledger:exact-online',
            actionLabel: 'Flag for cancellation',
          },
        ],
        privateTruths: [],
      },
      {
        id: 'cmp_twente_rvs',
        slug: 'twente-precisie',
        name: 'Twente Precisie Metaal',
        uboGroup: 'ubo_twente_rvs',
        sector: 'Hygienic Stainless Steel & CNC Machining',
        customerProfile: 'European food, dairy, and pharma equipment builders',
        region: 'Twente / NL',
        certifications: ['ISO-9001', 'HACCP-Compliant'],
        autonomyLevel: 0,
        approvedActions: 2,
        coldQuotaUsed: 0,
        dismissedCardIds: [],
        demands: [
          {
            id: 'dem_tr_1',
            title: 'Temperature-controlled return freight to Northern Germany',
            description: 'Need reliable weekly pallet transport from Twente to Hamburg and Bremen in weeks 11 to 16.',
            skills: ['logistics', 'transport', 'pallet', 'freight', 'distribution'],
            exclude: [],
            requiredCerts: [],
            weekStart: 11,
            weekEnd: 16,
            region: 'NL',
            remoteOk: true,
            sourceRef: 'shipping:monthly-log',
            observedAt: daysAgo(4),
            expiresAt: daysFromNow(30),
            status: 'hypothesis',
          },
        ],
        supplies: [
          {
            id: 'sup_tr_1',
            title: 'Idle night-shift 5-axis CNC & hygienic stainless welding (120 hrs/wk)',
            description: 'Cleanroom-grade RVS stainless steel welding and precision CNC machining for food and dairy machinery, open weeks 10 to 16.',
            skills: ['stainless', 'rvs', 'welding', 'lassen', 'cnc', 'machining', 'dairy', 'food', 'hygienic'],
            weekStart: 10,
            weekEnd: 16,
            region: 'Twente / NL',
            remoteOk: false,
            sourceRef: 'erp:machine-schedule',
            observedAt: daysAgo(1),
            expiresAt: daysFromNow(30),
            status: 'confirmed',
          },
        ],
        spends: [],
        proofs: [
          { id: 'pr_tr_1', counterpartyId: 'ext_food_1', counterpartyUbo: 'ubo_food_1', service: 'Hygienic RVS Welding', domain: 'food', invoiceCount: 34, relationshipMonths: 36, bankReconciled: true, credited: false, paidAt: daysAgo(10) },
          { id: 'pr_tr_2', counterpartyId: 'ext_pharma_1', counterpartyUbo: 'ubo_pharma_1', service: 'CNC Precision Parts', domain: 'pharma', invoiceCount: 19, relationshipMonths: 20, bankReconciled: true, credited: false, paidAt: daysAgo(22) },
        ],
        internalAlerts: [],
        privateTruths: [
          {
            id: 'pt_tr_1',
            text: 'Owner is 64 and quietly open to a strategic successor or merger with an engineering builder in food machinery.',
            sourceRef: 'owner_note:confidential',
            observedAt: daysAgo(5),
            visibility: 'private_only',
          },
        ],
      },
      {
        id: 'cmp_brabant_dairy',
        slug: 'brabant-zuiveltech',
        name: 'Brabant Zuivel Machinebouw',
        uboGroup: 'ubo_brabant_zuivel',
        sector: 'Dairy & Food Processing Machinery',
        customerProfile: 'European food, dairy, and pharma equipment operators',
        region: 'Noord-Brabant / NL',
        certifications: ['ISO-9001', 'CE-Machinery'],
        autonomyLevel: 0,
        approvedActions: 3,
        coldQuotaUsed: 0,
        dismissedCardIds: [],
        demands: [
          {
            id: 'dem_bd_1',
            title: 'Hygienic stainless steel welding & CNC sub-assemblies',
            description: 'Shortage on precision RVS welding for two dairy production lines delivering in weeks 11 to 15.',
            skills: ['hygienic', 'stainless', 'rvs', 'welding', 'cnc', 'dairy', 'food'],
            exclude: ['plastic'],
            requiredCerts: ['ISO-9001'],
            weekStart: 11,
            weekEnd: 15,
            region: 'NL',
            remoteOk: true,
            sourceRef: 'erp:bom-shortage-204',
            observedAt: daysAgo(1),
            expiresAt: daysFromNow(25),
            status: 'confirmed',
          },
        ],
        supplies: [
          {
            id: 'sup_bd_1',
            title: 'Turnkey dairy line engineering & PLC industrial automation',
            description: 'Complete food processing line design, PLC automation, and commissioning across Europe.',
            skills: ['dairy', 'food', 'manufacturing', 'automation', 'plc', 'machine'],
            weekStart: 10,
            weekEnd: 20,
            region: 'Noord-Brabant / NL',
            remoteOk: true,
            sourceRef: 'sales:delivered-projects',
            observedAt: daysAgo(2),
            expiresAt: daysFromNow(60),
            status: 'confirmed',
          },
        ],
        spends: [],
        proofs: [
          { id: 'pr_bd_1', counterpartyId: 'ext_dairy_eu', counterpartyUbo: 'ubo_dairy_eu', service: 'Dairy Line Automation', domain: 'dairy', invoiceCount: 12, relationshipMonths: 26, bankReconciled: true, credited: false, paidAt: daysAgo(14) },
          { id: 'pr_bd_2', counterpartyId: 'ext_cheese_nl', counterpartyUbo: 'ubo_cheese_nl', service: 'PLC Line Upgrade', domain: 'food', invoiceCount: 8, relationshipMonths: 18, bankReconciled: true, credited: false, paidAt: daysAgo(28) },
        ],
        internalAlerts: [],
        privateTruths: [],
      },
      {
        id: 'cmp_rijn_logistics',
        slug: 'rijn-koellogistiek',
        name: 'Rijn Koellogistiek',
        uboGroup: 'ubo_rijn_log',
        sector: 'Cold-Chain & Industrial Freight',
        customerProfile: 'Food, dairy, and manufacturing shippers in Benelux and Germany',
        region: 'Gelderland / NL',
        certifications: ['GDP-ColdChain', 'ISO-9001'],
        autonomyLevel: 1,
        approvedActions: 8,
        coldQuotaUsed: 0,
        dismissedCardIds: [],
        demands: [],
        supplies: [
          {
            id: 'sup_rl_1',
            title: 'Empty return freight capacity NL to Hamburg & Bremen (18 pallets/wk)',
            description: 'Weekly temperature-controlled and dry industrial return freight from Eastern NL to Northern Germany, weeks 10 to 18.',
            skills: ['logistics', 'transport', 'freight', 'pallet', 'coldchain', 'distribution'],
            weekStart: 10,
            weekEnd: 18,
            region: 'NL',
            remoteOk: true,
            sourceRef: 'tms:empty-leg-monitor',
            observedAt: daysAgo(1),
            expiresAt: daysFromNow(30),
            status: 'confirmed',
          },
        ],
        spends: [],
        proofs: [
          { id: 'pr_rl_1', counterpartyId: 'ext_agro_1', counterpartyUbo: 'ubo_agro_1', service: 'Cold Freight DE', domain: 'logistics', invoiceCount: 48, relationshipMonths: 36, bankReconciled: true, credited: false, paidAt: daysAgo(6) },
          { id: 'pr_rl_2', counterpartyId: 'ext_fresh_2', counterpartyUbo: 'ubo_fresh_2', service: 'Pallet Line NL-DE', domain: 'food', invoiceCount: 36, relationshipMonths: 24, bankReconciled: true, credited: false, paidAt: daysAgo(13) },
        ],
        internalAlerts: [],
        privateTruths: [],
      },
    ],
    mandates: [
      {
        id: 'mnd_1',
        companyId: 'cmp_twente_rvs',
        intent: 'sell_or_succession',
        criteria: 'hygienic stainless steel cnc food dairy machinery manufacturing NL succession',
        releaseContact: 'directie@twenteprecisie.nl',
        status: 'active',
        createdAt: daysAgo(4),
      },
      {
        id: 'mnd_2',
        companyId: 'cmp_brabant_dairy',
        intent: 'acquire_or_merge',
        criteria: 'precision stainless steel rvs cnc fabrication food dairy machinery builder NL',
        releaseContact: 'ma@brabantzuiveltech.nl',
        status: 'active',
        createdAt: daysAgo(2),
      },
    ],
    inboundLog: [
      {
        id: 'inb_seed_1',
        messageId: 'seed_msg_1',
        targetId: 'cmp_nordic_cloud',
        senderOrg: 'GrowthRocket Agency',
        senderEmail: 'sales@growthrocket.example',
        channel: 'email_door',
        proposal: 'Hi! Can we book 15 minutes to 10x your LinkedIn lead generation and WordPress funnel?',
        receivedAt: daysAgo(1),
        internalScore: 0.04,
        internalVerdict: 'filtered_exclusion',
        matchedDemandTitle: null,
        exclusionHit: 'WordPress',
      },
      {
        id: 'inb_seed_2',
        messageId: 'seed_msg_2',
        targetId: 'cmp_nordic_cloud',
        senderOrg: 'QuickSEO Blast',
        senderEmail: 'hello@quickseo.example',
        channel: 'phone_transcript',
        proposal: 'Calling to offer guaranteed #1 Google rankings for your website this quarter.',
        receivedAt: daysAgo(2),
        internalScore: 0.02,
        internalVerdict: 'filtered_noise',
        matchedDemandTitle: null,
        exclusionHit: null,
      },
    ],
    replyLinks: [],
  };
}

export function loadState(dataPath = DEFAULT_DATA_PATH) {
  try {
    if (fs.existsSync(dataPath)) {
      const raw = fs.readFileSync(dataPath, 'utf8');
      return JSON.parse(raw);
    }
  } catch {
    // Fall through to clean seed state if file is unreadable
  }
  const seed = createSeedState();
  saveState(seed, dataPath);
  return seed;
}

export function saveState(state, dataPath = DEFAULT_DATA_PATH) {
  const dir = path.dirname(dataPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${dataPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, dataPath);
}
