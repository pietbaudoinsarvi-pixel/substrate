// Modules: quiet-door, network, autonomy, and runtime assembler

import { EventBus, ensureCompanyCollections, makeId } from '../kernel/graph.js';
import { ModuleRegistry } from '../kernel/registry.js';
import { workModule } from './work.js';
import { ledgerModule } from './ledger.js';
import { capacityModule } from './capacity.js';
import { relationsModule } from './relations.js';
import { federationModule } from './federation.js';

export const quietDoorModule = {
  id: 'quiet-door',
  name: 'Quiet Front Door',
  category: 'inbound',
  replaces: ['Cold Email Filters', 'Receptionist Screening', 'Contact Forms', 'Lead Capture'],
  requires: [],
  description: 'Public front door (/door/:slug) for web, email, and phone transcripts. Always returns a constant zero-leak receipt to cold senders.',
  wire() {},
};

export const networkModule = {
  id: 'network',
  name: 'Mycelium Vector Network',
  category: 'network',
  replaces: ['B2B Marketplaces', 'Cold Outbound', 'M&A Brokers', 'Subcontracting Agencies'],
  requires: ['ledger', 'capacity'],
  description: '3-layer vector space matching (demand/supply, complementarity synergies, and double-blind mandates) powered by bank-verified repeat proof.',
  wire(bus) {
    // Bank-reconciled invoices automatically become verifiable repeat proof in the Network graph
    bus.on('ledger.payment_reconciled', ({ company, invoice }, ctx) => {
      if (!ctx.registry.isInstalled(company, 'network')) return null;
      ensureCompanyCollections(company);
      const proof = {
        id: makeId('prf'),
        counterpartyId: `ext_${invoice.counterpartyUbo}`,
        counterpartyUbo: invoice.counterpartyUbo,
        service: invoice.service,
        domain: company.sector || 'general',
        invoiceCount: 2,
        relationshipMonths: 6,
        bankReconciled: true,
        credited: false,
        paidAt: invoice.paidAt || new Date().toISOString(),
        sourceRef: `ledger:${invoice.id}`,
      };
      company.proofs.unshift(proof);
      return { module: 'network', action: 'recorded_verified_proof', proofId: proof.id, ubo: proof.counterpartyUbo };
    });
  },
};

export const autonomyModule = {
  id: 'autonomy',
  name: 'Calm Morning View & Autonomy',
  category: 'interface',
  replaces: ['BI Dashboards', 'Notification Feeds', 'Manual Approvals'],
  requires: [],
  description: 'Distills all active modules into at most 3 calm morning cards (Yes / No / Later) with an explicit earned autonomy ladder.',
  wire() {},
};

export function createSubstrateRuntime() {
  const bus = new EventBus();
  const registry = new ModuleRegistry();

  registry.register(quietDoorModule);
  registry.register(ledgerModule);
  registry.register(workModule);
  registry.register(capacityModule);
  registry.register(relationsModule);
  registry.register(networkModule);
  registry.register(federationModule);
  registry.register(autonomyModule);

  registry.wireAll(bus);

  return { bus, registry };
}
