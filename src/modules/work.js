// Module: work (Replaces Jira, Linear, Asana, Support Ticketing)
// Completing an out-of-scope billable work item automatically notifies Ledger through the Kernel Event Bus.

import { ensureCompanyCollections, makeId } from '../kernel/graph.js';

export const workModule = {
  id: 'work',
  name: 'Work & Execution',
  category: 'operations',
  replaces: ['Jira', 'Linear', 'Asana', 'Helpdesk'],
  requires: [],
  description: 'Projects, client deliverables, and tickets on the unified graph. Automatically detects unbilled out-of-scope hours.',
  wire(bus) {
    // When a partner confirms a 1-click reply, automatically draft an active project in Work if installed
    bus.on('relations.partner_confirmed', ({ company, link }, ctx) => {
      if (!ctx.registry.isInstalled(company, 'work')) return null;
      ensureCompanyCollections(company);
      const item = {
        id: makeId('wrk'),
        title: `Joint delivery: ${link.subject}`,
        clientName: link.toCompanyName,
        hours: 16,
        hourlyRate: 0,
        outOfScope: false,
        status: 'open',
        sourceRef: `relations:reply-${link.token}`,
        createdAt: new Date().toISOString(),
      };
      company.workItems.unshift(item);
      return { module: 'work', action: 'created_joint_project', workItemId: item.id };
    });
  },
};

export function createWorkItem(company, payload, { bus, state, registry }) {
  if (!registry.isInstalled(company, 'work')) {
    throw new Error('Module "work" is not installed for this company');
  }
  ensureCompanyCollections(company);
  const item = {
    id: makeId('wrk'),
    title: String(payload.title || 'Untitled work item').trim(),
    clientName: String(payload.clientName || 'Internal').trim(),
    clientUbo: payload.clientUbo || `ubo_${String(payload.clientName || 'client').toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    service: String(payload.service || company.sector || 'Service').trim(),
    hours: Math.max(0, Number(payload.hours || 0)),
    hourlyRate: Math.max(0, Number(payload.hourlyRate || 110)),
    outOfScope: Boolean(payload.outOfScope),
    status: payload.status === 'done' ? 'done' : 'open',
    sourceRef: payload.sourceRef || 'work:manual',
    createdAt: new Date().toISOString(),
    completedAt: payload.status === 'done' ? new Date().toISOString() : null,
  };
  company.workItems.unshift(item);

  let cascade = { effects: [] };
  if (item.status === 'done' && item.outOfScope && item.hours > 0) {
    cascade = bus.emit(
      'work.billable_completed',
      {
        companyId: company.id,
        company,
        workItem: item,
        summary: `Out-of-scope work completed: ${item.title} (${item.hours}h)`,
      },
      { state, registry }
    );
  }
  return { item, effects: cascade.effects };
}

export function completeWorkItem(company, workItemId, { bus, state, registry }) {
  if (!registry.isInstalled(company, 'work')) {
    throw new Error('Module "work" is not installed for this company');
  }
  ensureCompanyCollections(company);
  const item = company.workItems.find((w) => w.id === workItemId);
  if (!item) throw new Error('Work item not found');
  if (item.status === 'done') return { item, effects: [] };

  item.status = 'done';
  item.completedAt = new Date().toISOString();

  let cascade = { effects: [] };
  if (item.outOfScope && item.hours > 0) {
    cascade = bus.emit(
      'work.billable_completed',
      {
        companyId: company.id,
        company,
        workItem: item,
        summary: `Out-of-scope work completed: ${item.title} (${item.hours}h)`,
      },
      { state, registry }
    );
  }
  return { item, effects: cascade.effects };
}
