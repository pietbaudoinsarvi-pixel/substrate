// Module: capacity (Replaces Resource Planning, Rosters, Machine Schedules, Spreadsheets)
// Logging idle capacity or an upcoming shortage immediately updates the company's demand/supply signals in the root graph.

import { ensureCompanyCollections, makeId } from '../kernel/graph.js';
import { tokenize } from '../vector.js';

export const capacityModule = {
  id: 'capacity',
  name: 'Capacity & Assets',
  category: 'operations',
  replaces: ['Resource Planning', 'Shift Rosters', 'Machine Scheduling', 'Excel Capacity Sheets'],
  requires: [],
  description: 'Tracks people, teams, and physical machines across time windows. Automatically turns shortages and idle hours into live matching signals.',
  wire() {},
};

export function logCapacitySlot(company, payload, { bus, state, registry }) {
  if (!registry.isInstalled(company, 'capacity')) {
    throw new Error('Module "capacity" is not installed for this company');
  }
  ensureCompanyCollections(company);

  const kind = payload.kind === 'shortage' ? 'shortage' : 'surplus';
  const title = String(payload.title || '').trim();
  if (!title) throw new Error('Capacity slot title is required');

  const slot = {
    id: makeId('cap'),
    kind, // 'surplus' (idle hours/machine) or 'shortage' (upcoming gap)
    resourceName: String(payload.resourceName || 'Team / Asset').trim(),
    title,
    hours: Math.max(1, Number(payload.hours || 40)),
    weekStart: Number(payload.weekStart || 12),
    weekEnd: Number(payload.weekEnd || 15),
    remoteOk: payload.remoteOk !== false,
    exclude: Array.isArray(payload.exclude) ? payload.exclude : [],
    createdAt: new Date().toISOString(),
  };
  company.capacitySlots.unshift(slot);

  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  // Mirror directly into the unified root graph so Vector Space & Network see it with zero double entry
  if (kind === 'surplus') {
    company.supplies.unshift({
      id: makeId('sup'),
      title: `${slot.title} (${slot.hours}h/wk)`,
      description: `${slot.resourceName}: ${slot.title} available W${slot.weekStart}-W${slot.weekEnd}`,
      skills: tokenize(`${slot.title} ${slot.resourceName}`).slice(0, 8),
      weekStart: slot.weekStart,
      weekEnd: slot.weekEnd,
      region: company.region || 'NL',
      remoteOk: slot.remoteOk,
      sourceRef: `capacity:${slot.id}`,
      observedAt: nowIso,
      expiresAt,
      status: 'confirmed',
    });
  } else {
    company.demands.unshift({
      id: makeId('dem'),
      title: `${slot.title} (${slot.hours}h shortage)`,
      description: `${slot.resourceName} shortage: ${slot.title} needed W${slot.weekStart}-W${slot.weekEnd}`,
      skills: tokenize(`${slot.title} ${slot.resourceName}`).slice(0, 8),
      exclude: slot.exclude,
      requiredCerts: [],
      weekStart: slot.weekStart,
      weekEnd: slot.weekEnd,
      region: company.region || 'NL',
      remoteOk: slot.remoteOk,
      sourceRef: `capacity:${slot.id}`,
      observedAt: nowIso,
      expiresAt,
      status: 'confirmed',
    });
  }

  const cascade = bus.emit(
    'capacity.updated',
    {
      companyId: company.id,
      company,
      slot,
      summary: `Capacity ${kind} logged: ${slot.title} (W${slot.weekStart}-W${slot.weekEnd})`,
    },
    { state, registry }
  );

  return { slot, effects: cascade.effects };
}
