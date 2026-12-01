// Substrate Kernel: Unified Event Bus & Entity Graph Helpers
// The single root underneath every business module (Work, Capacity, Ledger, Relations, Quiet Door, Network, Autonomy).

import crypto from 'node:crypto';
import { ensureSafetyGuard } from './deadman.js';

export function makeId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export class EventBus {
  constructor() {
    this.handlers = new Map();
  }

  on(eventType, handler) {
    if (!this.handlers.has(eventType)) {
      this.handlers.set(eventType, []);
    }
    this.handlers.get(eventType).push(handler);
  }

  emit(eventType, payload, ctx) {
    const record = {
      id: makeId('evt'),
      type: eventType,
      companyId: payload?.companyId || null,
      at: new Date().toISOString(),
      summary: payload?.summary || eventType,
    };

    if (ctx?.state) {
      ctx.state.eventLog = ctx.state.eventLog || [];
      ctx.state.eventLog.unshift(record);
      if (ctx.state.eventLog.length > 200) {
        ctx.state.eventLog.length = 200;
      }
    }

    const specific = this.handlers.get(eventType) || [];
    const wildcard = this.handlers.get('*') || [];
    const triggered = [];

    for (const fn of [...specific, ...wildcard]) {
      const res = fn(payload, ctx);
      if (res) triggered.push(res);
    }

    return { event: record, effects: triggered };
  }
}

export function ensureCompanyCollections(company) {
  company.installedModules = company.installedModules || [
    'quiet-door',
    'ledger',
    'work',
    'capacity',
    'relations',
    'network',
    'federation',
    'autonomy',
  ];
  company.demands = company.demands || [];
  company.supplies = company.supplies || [];
  company.spends = company.spends || [];
  company.proofs = company.proofs || [];
  company.internalAlerts = company.internalAlerts || [];
  company.privateTruths = company.privateTruths || [];
  company.dismissedCardIds = company.dismissedCardIds || [];
  company.workItems = company.workItems || [];
  company.invoices = company.invoices || [];
  company.capacitySlots = company.capacitySlots || [];
  company.contacts = company.contacts || [];
  company.savedViews = company.savedViews || [];
  company.intentHistory = company.intentHistory || [];
  ensureSafetyGuard(company);
  return company;
}
