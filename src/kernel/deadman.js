// Substrate Kernel: Deadman Switch & Technical Safety Bounds (inspired by OpenOS)
// Any autonomous run or outbound action stops unless explicitly permitted and within hard daily bounds.

export function ensureSafetyGuard(company) {
  const today = new Date().toISOString().slice(0, 10);
  if (!company.safetyGuard) {
    company.safetyGuard = {
      halted: false,
      haltReason: null,
      haltedAt: null,
      maxDailyActions: 25,
      maxDailyEuroCap: 5000,
      actionsToday: 0,
      eurosToday: 0,
      dayKey: today,
    };
  }
  if (company.safetyGuard.dayKey !== today) {
    company.safetyGuard.dayKey = today;
    company.safetyGuard.actionsToday = 0;
    company.safetyGuard.eurosToday = 0;
  }
  return company.safetyGuard;
}

export function triggerDeadmanStop(company, reason = 'Manual emergency stop', { bus, state, registry } = {}) {
  const guard = ensureSafetyGuard(company);
  guard.halted = true;
  guard.haltReason = String(reason || 'Manual emergency stop');
  guard.haltedAt = new Date().toISOString();
  company.autonomyLevel = 0;

  if (bus && state) {
    bus.emit(
      'kernel.deadman_triggered',
      {
        companyId: company.id,
        summary: `Deadman stop engaged: ${guard.haltReason} (autonomy forced to Level 0)`,
      },
      { state, registry }
    );
  }
  return guard;
}

export function resumeFromDeadman(company, { bus, state, registry } = {}) {
  const guard = ensureSafetyGuard(company);
  guard.halted = false;
  guard.haltReason = null;
  guard.haltedAt = null;
  company.autonomyLevel = 0; // Always resumes safely at Level 0 until human raises it

  if (bus && state) {
    bus.emit(
      'kernel.deadman_resumed',
      {
        companyId: company.id,
        summary: 'Deadman stop cleared by human (resumed safely at Autonomy Level 0)',
      },
      { state, registry }
    );
  }
  return guard;
}

export function assertActionAllowed(company, { euroAmount = 0, autonomous = false } = {}) {
  const guard = ensureSafetyGuard(company);
  if (guard.halted) {
    throw new Error(`Deadman stop is active: ${guard.haltReason || 'operations halted'}`);
  }
  if (autonomous) {
    if (guard.actionsToday + 1 > guard.maxDailyActions) {
      throw new Error(`Daily autonomous action limit reached (${guard.maxDailyActions})`);
    }
    if (guard.eurosToday + euroAmount > guard.maxDailyEuroCap) {
      throw new Error(`Daily autonomous euro cap exceeded (€${guard.maxDailyEuroCap})`);
    }
  }
  return guard;
}

export function recordGuardedAction(company, { euroAmount = 0 } = {}) {
  const guard = ensureSafetyGuard(company);
  guard.actionsToday += 1;
  guard.eurosToday += Math.max(0, Number(euroAmount || 0));
  return guard;
}
