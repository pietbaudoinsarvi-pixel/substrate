// Module: ledger (Replaces Moneybird, Exact Online, Invoicing & Spend Analytics)
// Drafts invoices from completed out-of-scope work and emits verified payment proofs upon bank reconciliation.

import { ensureCompanyCollections, makeId } from '../kernel/graph.js';

export const ledgerModule = {
  id: 'ledger',
  name: 'Ledger & Payment Graph',
  category: 'finance',
  replaces: ['Moneybird', 'Exact Online', 'Invoicing', 'Spend Tracking'],
  requires: [],
  description: 'Invoices, bank reconciliation, own-data revenue leak alerts, and verifiable payment history without exposing third-party prices.',
  wire(bus) {
    // Automatically draft an invoice and own-data alert when billable work finishes
    bus.on('work.billable_completed', ({ company, workItem }, ctx) => {
      if (!ctx.registry.isInstalled(company, 'ledger')) return null;
      ensureCompanyCollections(company);
      const amount = Math.round(workItem.hours * (workItem.hourlyRate || 110));
      const invoice = {
        id: makeId('inv'),
        counterpartyName: workItem.clientName,
        counterpartyUbo: workItem.clientUbo || `ubo_${workItem.clientName.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
        service: workItem.service || workItem.title,
        amount,
        status: 'draft',
        bankReconciled: false,
        credited: false,
        sourceRef: `work:${workItem.id}`,
        createdAt: new Date().toISOString(),
        paidAt: null,
      };
      company.invoices.unshift(invoice);

      company.internalAlerts.unshift({
        id: makeId('al'),
        title: `€${amount.toLocaleString('en-US')} ready to invoice for "${workItem.title}"`,
        detail: `${workItem.hours} out-of-scope hours completed for ${workItem.clientName}. Draft invoice ${invoice.id} was created automatically from your Work module.`,
        sourceRef: `ledger:${invoice.id} <- work:${workItem.id}`,
        actionLabel: 'Review draft invoice',
      });

      return { module: 'ledger', action: 'drafted_invoice', invoiceId: invoice.id, amount };
    });
  },
};

export function createInvoice(company, payload, { registry }) {
  if (!registry.isInstalled(company, 'ledger')) {
    throw new Error('Module "ledger" is not installed for this company');
  }
  ensureCompanyCollections(company);
  const counterpartyName = String(payload.counterpartyName || 'Client').trim();
  const invoice = {
    id: makeId('inv'),
    counterpartyName,
    counterpartyUbo: payload.counterpartyUbo || `ubo_${counterpartyName.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    service: String(payload.service || company.sector || 'Service').trim(),
    amount: Math.max(0, Number(payload.amount || 0)),
    status: 'sent',
    bankReconciled: false,
    credited: false,
    sourceRef: payload.sourceRef || 'ledger:manual',
    createdAt: new Date().toISOString(),
    paidAt: null,
  };
  company.invoices.unshift(invoice);
  return { invoice };
}

export function reconcileInvoice(company, invoiceId, { bus, state, registry }) {
  if (!registry.isInstalled(company, 'ledger')) {
    throw new Error('Module "ledger" is not installed for this company');
  }
  ensureCompanyCollections(company);
  const invoice = company.invoices.find((inv) => inv.id === invoiceId);
  if (!invoice) throw new Error('Invoice not found');
  if (invoice.bankReconciled) return { invoice, effects: [] };

  invoice.status = 'paid';
  invoice.bankReconciled = true;
  invoice.paidAt = new Date().toISOString();

  const cascade = bus.emit(
    'ledger.payment_reconciled',
    {
      companyId: company.id,
      company,
      invoice,
      summary: `Bank-reconciled payment €${invoice.amount} from ${invoice.counterpartyName}`,
    },
    { state, registry }
  );

  return { invoice, effects: cascade.effects };
}
