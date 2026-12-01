// Module: relations (Replaces CRM, HubSpot, Quoting Tools without Sales Theater)
// Manages real business relationships and account-free 1-click partner requests.

import { ensureCompanyCollections, makeId } from '../kernel/graph.js';

export const relationsModule = {
  id: 'relations',
  name: 'Relations & 1-Click Quotes',
  category: 'commerce',
  replaces: ['CRM', 'HubSpot', 'Salesforce', 'Quote PDFs'],
  requires: [],
  description: 'Verified customers and partners plus account-free 1-click request links that turn replies directly into active work.',
  wire() {},
};

export function addRelation(company, payload, { registry }) {
  if (!registry.isInstalled(company, 'relations')) {
    throw new Error('Module "relations" is not installed for this company');
  }
  ensureCompanyCollections(company);
  const contact = {
    id: makeId('rel'),
    name: String(payload.name || 'Partner').trim(),
    email: String(payload.email || '').trim(),
    role: String(payload.role || 'partner').trim(),
    notes: String(payload.notes || '').trim(),
    createdAt: new Date().toISOString(),
  };
  company.contacts.unshift(contact);
  return { contact };
}
