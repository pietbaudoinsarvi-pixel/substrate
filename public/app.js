// Substrate Quiet UI Controller: Unified Kernel + Modular System Tree

let appState = null;
let activeCompanyId = null;

const AUTONOMY_RUNGS = [
  { level: 0, title: 'Level 0: Filter & Suggest', desc: 'Quiet door filters noise; every external action requires your Yes.' },
  { level: 1, title: 'Level 1: Answer Availability (€0)', desc: 'Agent answers routine availability checks without financial commitment.' },
  { level: 2, title: 'Level 2: Repeat Partners (up to €5k)', desc: 'Auto-confirms recurring work with partners verified by 3+ paid deliveries.' },
  { level: 3, title: 'Level 3: Liquid Coalition Cap', desc: 'Contracts and settles within your monthly cap; 24h rollback always on.' },
];

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3600);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isModuleOn(id) {
  return Boolean(appState?.activeCompany?.installedModules?.includes(id));
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function refresh() {
  const qs = activeCompanyId ? `?companyId=${encodeURIComponent(activeCompanyId)}` : '';
  appState = await api(`/api/state${qs}`);
  activeCompanyId = appState.activeCompany?.id || null;
  renderAll();
}

function renderAll() {
  const c = appState.activeCompany;
  if (!c) return;

  const select = document.getElementById('companySelect');
  select.innerHTML = appState.companies
    .map((item) => `<option value="${item.id}" ${item.id === c.id ? 'selected' : ''}>${escapeHtml(item.name)}</option>`)
    .join('');

  const doorUrl = `${window.location.origin}/door/${c.slug}`;
  document.getElementById('openDoorBtn').href = `/door/${c.slug}`;
  document.getElementById('visitDoorLink').href = `/door/${c.slug}`;
  document.getElementById('exportGraphLink').href = `/api/companies/${c.id}/export`;
  document.getElementById('signatureSnippet').textContent =
    `No cold calls or sales emails. Talk to our Substrate agent: ${doorUrl}`;

  renderMorningView(c);
  renderSystemTree(c);
  renderOperations(c);
  renderMyceliumGraph();
  renderRepresentation(c);
  renderInboundLog();
}

function renderMorningView(c) {
  document.getElementById('morningGreeting').textContent = `Calm morning view for ${c.name}`;

  const q = appState.activeQuota;
  const p = appState.activeProofSummary;
  const filteredNoise = appState.inbound.filter((e) => e.internalVerdict !== 'surfaced_fit').length;
  const activeModCount = (c.installedModules || []).length;

  document.getElementById('statsRow').innerHTML = `
    <div class="stat">
      <div class="stat-label">Active Modules</div>
      <div class="stat-value">${activeModCount} / ${appState.modules.length}</div>
    </div>
    <div class="stat">
      <div class="stat-label">Verified Repeat Payers</div>
      <div class="stat-value">${p.repeatPayers}</div>
    </div>
    <div class="stat">
      <div class="stat-label">Earned Cold Quota (UBO)</div>
      <div class="stat-value">${q.remaining} / ${q.monthlyAllowance}</div>
    </div>
    <div class="stat">
      <div class="stat-label">Cold Noise Filtered</div>
      <div class="stat-value">${filteredNoise}</div>
    </div>
  `;

  const grid = document.getElementById('cardsGrid');
  if (appState.cards.length === 0) {
    grid.innerHTML = `
      <div class="card">
        <span class="badge">All clear</span>
        <h3>Nothing needs your attention today</h3>
        <p>A quiet screen is part of the product. Substrate keeps scanning the backend silently.</p>
      </div>
    `;
  } else {
    grid.innerHTML = appState.cards
      .map((card) => {
        const badgeClass =
          card.category === 'synergy'
            ? 'amber'
            : card.category === 'double_blind_match'
              ? 'plum'
              : '';
        return `
          <article class="card">
            <span class="badge ${badgeClass}">${escapeHtml(card.badge)}</span>
            <h3>${escapeHtml(card.title)}</h3>
            <p>${escapeHtml(card.body)}</p>
            <div class="source-line">Source: ${escapeHtml(card.sourceCitation)}</div>
            <div class="card-actions">
              <button class="primary" data-decide="yes" data-card-id="${escapeHtml(card.id)}">${escapeHtml(card.actionLabel || 'Yes')}</button>
              <button data-decide="no" data-card-id="${escapeHtml(card.id)}">No</button>
              <button class="ghost" data-decide="later" data-card-id="${escapeHtml(card.id)}">Later</button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  grid.querySelectorAll('button[data-decide]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cardId = btn.dataset.cardId;
      const decision = btn.dataset.decide;
      const card = appState.cards.find((x) => x.id === cardId);
      try {
        const res = await api(`/api/companies/${c.id}/cards/${encodeURIComponent(cardId)}/decide`, {
          method: 'POST',
          body: JSON.stringify({
            decision,
            title: card?.title,
            body: card?.body,
            targetCompanyId: card?.targetCompanyId,
            targetCompanyName: card?.targetCompanyName,
          }),
        });
        if (res.replyLink) {
          showToast('1-click partner reply link created below.');
        } else {
          showToast(decision === 'yes' ? 'Approved.' : decision === 'no' ? 'Dismissed quietly.' : 'Saved for later.');
        }
        await refresh();
      } catch (err) {
        showToast(err.message);
      }
    });
  });

  const rlBox = document.getElementById('replyLinksBox');
  const rlList = document.getElementById('replyLinksList');
  if (appState.replyLinks && appState.replyLinks.length > 0) {
    rlBox.style.display = 'block';
    rlList.innerHTML = appState.replyLinks
      .map((l) => `
        <div class="list-item" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <strong>To ${escapeHtml(l.toCompanyName)}: ${escapeHtml(l.subject)}</strong>
            <small>Status: ${escapeHtml(l.status)}${l.reply ? ` | Choice: ${escapeHtml(l.reply.choice)} (${escapeHtml(l.reply.note || 'no note')})` : ''}</small>
          </div>
          <a class="btn" href="/reply/${l.token}" target="_blank" rel="noopener">Open 1-Click Reply Page</a>
        </div>
      `)
      .join('');
  } else {
    rlBox.style.display = 'none';
  }

  const ladder = document.getElementById('autonomyLadder');
  ladder.innerHTML = AUTONOMY_RUNGS.map((r) => `
    <div class="rung ${c.autonomyLevel === r.level ? 'active' : ''}" data-level="${r.level}">
      <strong>${escapeHtml(r.title)}</strong>
      <span>${escapeHtml(r.desc)}</span>
    </div>
  `).join('');

  ladder.querySelectorAll('.rung').forEach((el) => {
    el.addEventListener('click', async () => {
      await api(`/api/companies/${c.id}/autonomy`, {
        method: 'POST',
        body: JSON.stringify({ level: Number(el.dataset.level) }),
      });
      showToast(`Autonomy set to Level ${el.dataset.level}.`);
      await refresh();
    });
  });
}

function renderSystemTree(c) {
  const grid = document.getElementById('moduleTreeGrid');
  grid.innerHTML = (appState.modules || [])
    .map((m) => `
      <article class="card">
        <span class="badge ${m.installed ? '' : 'amber'}">${m.installed ? 'Installed' : 'Available'} | ${escapeHtml(m.category)}</span>
        <h3>${escapeHtml(m.name)}</h3>
        <p>${escapeHtml(m.description)}</p>
        <div>
          ${(m.replaces || []).map((r) => `<span class="pill">Replaces ${escapeHtml(r)}</span>`).join('')}
        </div>
        ${(m.requires || []).length ? `<small style="color:var(--ink-muted);">Requires: ${escapeHtml(m.requires.join(', '))}</small>` : ''}
        <div class="card-actions">
          <button class="${m.installed ? '' : 'primary'}" data-mod-toggle="${escapeHtml(m.id)}" data-installed="${m.installed ? '1' : '0'}">
            ${m.installed ? 'Uninstall branch' : 'Install branch'}
          </button>
        </div>
      </article>
    `)
    .join('');

  grid.querySelectorAll('button[data-mod-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const moduleId = btn.dataset.modToggle;
      const installed = btn.dataset.installed === '1';
      try {
        await api(`/api/companies/${c.id}/modules/${installed ? 'uninstall' : 'install'}`, {
          method: 'POST',
          body: JSON.stringify({ moduleId }),
        });
        showToast(installed ? `Uninstalled "${moduleId}".` : `Installed "${moduleId}" (+ dependencies).`);
        await refresh();
      } catch (err) {
        showToast(err.message);
      }
    });
  });

  const evtList = document.getElementById('eventLogList');
  const events = appState.events || [];
  evtList.innerHTML = events.length
    ? events
        .map((e) => `
          <div class="list-item">
            <strong>${escapeHtml(e.summary)}</strong>
            <small>${escapeHtml(e.type)} | ${new Date(e.at).toLocaleString()}</small>
          </div>
        `)
        .join('')
    : '<p style="font-size:13.5px;color:var(--ink-muted);">No kernel events yet.</p>';
}

function renderOperations(c) {
  const workList = document.getElementById('workList');
  const workForm = document.getElementById('workForm');
  if (!isModuleOn('work')) {
    workList.innerHTML = '<p style="font-size:13.5px;color:var(--ink-muted);">Module "work" is uninstalled. Enable it in System Tree in one click.</p>';
    workForm.style.display = 'none';
  } else {
    workForm.style.display = 'flex';
    workList.innerHTML = (c.workItems || []).length
      ? c.workItems
          .map((w) => `
            <div class="list-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
              <div>
                <strong>${escapeHtml(w.title)}</strong>
                <small>${escapeHtml(w.clientName)} | ${w.hours}h @ €${w.hourlyRate}/h ${w.outOfScope ? '| out-of-scope' : ''} | ${escapeHtml(w.status)}</small>
              </div>
              ${w.status !== 'done' ? `<button class="primary" data-complete-work="${escapeHtml(w.id)}">Complete</button>` : '<span class="pill">Done</span>'}
            </div>
          `)
          .join('')
      : '<p style="font-size:13.5px;color:var(--ink-muted);">No work items yet.</p>';

    workList.querySelectorAll('button[data-complete-work]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await api(`/api/companies/${c.id}/work/${btn.dataset.completeWork}/complete`, { method: 'POST' });
          const ledgerEffect = (res.effects || []).find((e) => e.module === 'ledger');
          showToast(
            ledgerEffect
              ? `Work done -> Ledger auto-drafted €${ledgerEffect.amount} invoice!`
              : 'Work item completed.'
          );
          await refresh();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  const invList = document.getElementById('invoicesList');
  const invForm = document.getElementById('invoiceForm');
  if (!isModuleOn('ledger')) {
    invList.innerHTML = '<p style="font-size:13.5px;color:var(--ink-muted);">Module "ledger" is uninstalled. Enable it in System Tree.</p>';
    invForm.style.display = 'none';
  } else {
    invForm.style.display = 'flex';
    invList.innerHTML = (c.invoices || []).length
      ? c.invoices
          .map((inv) => `
            <div class="list-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
              <div>
                <strong>€${Number(inv.amount).toLocaleString('en-US')} | ${escapeHtml(inv.counterpartyName)}</strong>
                <small>${escapeHtml(inv.service)} | status: ${escapeHtml(inv.status)} | ${escapeHtml(inv.sourceRef || '')}</small>
              </div>
              ${!inv.bankReconciled ? `<button class="primary" data-reconcile-inv="${escapeHtml(inv.id)}">Bank Reconcile</button>` : '<span class="pill">Bank Verified</span>'}
            </div>
          `)
          .join('')
      : '<p style="font-size:13.5px;color:var(--ink-muted);">No invoices yet.</p>';

    invList.querySelectorAll('button[data-reconcile-inv]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await api(`/api/companies/${c.id}/invoices/${btn.dataset.reconcileInv}/reconcile`, { method: 'POST' });
          const netEffect = (res.effects || []).find((e) => e.module === 'network');
          showToast(
            netEffect
              ? 'Bank reconciled -> Verified proof & UBO quota updated in Network!'
              : 'Invoice reconciled.'
          );
          await refresh();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  const capList = document.getElementById('capacityList');
  const capForm = document.getElementById('capacityForm');
  if (!isModuleOn('capacity')) {
    capList.innerHTML = '<p style="font-size:13.5px;color:var(--ink-muted);">Module "capacity" is uninstalled. Enable it in System Tree.</p>';
    capForm.style.display = 'none';
  } else {
    capForm.style.display = 'flex';
    capList.innerHTML = (c.capacitySlots || []).length
      ? c.capacitySlots
          .map((s) => `
            <div class="list-item">
              <strong>[${escapeHtml(s.kind.toUpperCase())}] ${escapeHtml(s.resourceName)}: ${escapeHtml(s.title)}</strong>
              <small>${s.hours}h | W${s.weekStart}-W${s.weekEnd}</small>
            </div>
          `)
          .join('')
      : '<p style="font-size:13.5px;color:var(--ink-muted);">No capacity slots logged yet.</p>';
  }
}

function renderMyceliumGraph() {
  const svg = document.getElementById('myceliumSvg');
  const { nodes, edges } = appState.graph;
  const W = 900;
  const H = 410;
  const byId = new Map(nodes.map((n) => [n.id, { ...n, px: n.x * W, py: n.y * H }]));

  let markup = '';

  for (const edge of edges) {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    if (!a || !b) continue;
    const mx = (a.px + b.px) / 2;
    const my = (a.py + b.py) / 2 + (edge.kind === 'synergy' ? -34 : edge.kind === 'double_blind' ? 38 : 16);
    const stroke =
      edge.kind === 'double_blind' ? '#d09be0' : edge.kind === 'synergy' ? '#e9a84c' : '#74c69d';
    const dash = edge.kind === 'synergy' ? '6 5' : edge.kind === 'double_blind' ? '2 4' : '';
    const width = edge.kind === 'double_blind' ? 3 : 2.2;
    markup += `<path d="M ${a.px} ${a.py} Q ${mx} ${my} ${b.px} ${b.py}" fill="none" stroke="${stroke}" stroke-opacity="0.82" stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ''} />`;
  }

  for (const node of byId.values()) {
    const isActive = node.id === activeCompanyId;
    markup += `
      <g class="graph-node" data-node-id="${node.id}" style="cursor:pointer;">
        <circle cx="${node.px}" cy="${node.py}" r="${isActive ? 22 : 16}" fill="${isActive ? '#74c69d' : '#2a4d3c'}" fill-opacity="0.25" />
        <circle cx="${node.px}" cy="${node.py}" r="${isActive ? 11 : 8.5}" fill="${isActive ? '#a8e6c1' : '#f6f4ee'}" stroke="#14261e" stroke-width="2" />
        <text x="${node.px}" y="${node.py + 26}" text-anchor="middle" fill="#eef4f0" font-size="12.5" font-weight="${isActive ? '700' : '500'}">${escapeHtml(node.name)}</text>
        <text x="${node.px}" y="${node.py + 41}" text-anchor="middle" fill="#95b0a1" font-size="10.5">${escapeHtml(node.region)}</text>
      </g>
    `;
  }

  svg.innerHTML = markup;
  svg.querySelectorAll('.graph-node').forEach((g) => {
    g.addEventListener('click', () => {
      const id = g.dataset.nodeId;
      const comp = appState.companies.find((x) => x.id === id);
      const related = edges.filter((e) => e.from === id || e.to === id);
      document.getElementById('graphDetailTitle').textContent = `${comp.name} (${comp.sector})`;
      document.getElementById('graphDetailBody').textContent =
        `${comp.region} | ${comp.proofSummary.repeatPayers} verified repeat payers | ${comp.installedModules.length} installed modules | ${related.length} active backend connections.`;
    });
  });
}

function renderRepresentation(c) {
  const dList = document.getElementById('demandsList');
  const sList = document.getElementById('suppliesList');
  const mList = document.getElementById('ownMandatesList');

  dList.innerHTML = (c.demands || []).length
    ? c.demands
        .map((d) => `
          <div class="list-item">
            <strong>${escapeHtml(d.title)}</strong>
            <small>${escapeHtml(d.description)}</small>
            <div>
              <span class="pill">Window: W${d.weekStart || '?'}-W${d.weekEnd || '?'}</span>
              <span class="pill">Source: ${escapeHtml(d.sourceRef || 'footprint')}</span>
              ${(d.exclude || []).map((ex) => `<span class="pill warn">Exclude: ${escapeHtml(ex)}</span>`).join('')}
            </div>
          </div>
        `)
        .join('')
    : '<p style="font-size:13.5px;color:var(--ink-muted);">No open demands detected yet.</p>';

  const proofsHtml = (c.proofs || [])
    .slice(0, 6)
    .map((p) => `<span class="pill">Verified: ${escapeHtml(p.service)} (${p.invoiceCount} paid invoices)</span>`)
    .join('');

  sList.innerHTML =
    ((c.supplies || []).length
      ? c.supplies
          .map((s) => `
            <div class="list-item">
              <strong>${escapeHtml(s.title)}</strong>
              <small>${escapeHtml(s.description)}</small>
              <div>
                <span class="pill">Available: W${s.weekStart || '?'}-W${s.weekEnd || '?'}</span>
                <span class="pill">Source: ${escapeHtml(s.sourceRef || 'footprint')}</span>
              </div>
            </div>
          `)
          .join('')
      : '<p style="font-size:13.5px;color:var(--ink-muted);">No supplies detected yet.</p>') +
    (proofsHtml ? `<div style="margin-top:10px;">${proofsHtml}</div>` : '');

  mList.innerHTML = (appState.ownMandates || []).length
    ? appState.ownMandates
        .map((m) => `<div class="list-item"><strong>${escapeHtml(m.intent)}</strong><small>${escapeHtml(m.criteria)} (contact sealed until mutual match)</small></div>`)
        .join('')
    : '<small style="color:var(--ink-muted);">No active double-blind mandates.</small>';
}

function renderInboundLog() {
  const list = document.getElementById('inboundLogList');
  if (!appState.inbound || appState.inbound.length === 0) {
    list.innerHTML = '<p style="font-size:13.5px;color:var(--ink-muted);">No inbound messages yet.</p>';
    return;
  }
  list.innerHTML = appState.inbound
    .map((item) => `
      <div class="list-item">
        <strong>${escapeHtml(item.senderOrg)} (${escapeHtml(item.channel)})</strong>
        <small>${escapeHtml(item.proposal.slice(0, 140))}</small>
        <div>
          <span class="pill ${item.internalVerdict === 'surfaced_fit' ? '' : 'warn'}">${escapeHtml(item.internalVerdict)}</span>
          <span class="pill">Vector score: ${item.internalScore}</span>
          ${item.exclusionHit ? `<span class="pill warn">Blocked rule: no ${escapeHtml(item.exclusionHit)}</span>` : ''}
        </div>
      </div>
    `)
    .join('');
}

// Navigation tabs
document.querySelectorAll('nav.tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  });
});

document.getElementById('companySelect').addEventListener('change', (e) => {
  activeCompanyId = e.target.value;
  refresh();
});

document.getElementById('copySignatureBtn').addEventListener('click', async () => {
  const text = document.getElementById('signatureSnippet').textContent;
  await navigator.clipboard.writeText(text);
  showToast('Signature line copied.');
});

// Operations forms
document.getElementById('workForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api(`/api/companies/${activeCompanyId}/work`, {
      method: 'POST',
      body: JSON.stringify({
        title: document.getElementById('workTitle').value,
        clientName: document.getElementById('workClient').value,
        hours: Number(document.getElementById('workHours').value),
        hourlyRate: Number(document.getElementById('workRate').value),
        outOfScope: document.getElementById('workOutOfScope').checked,
      }),
    });
    document.getElementById('workTitle').value = '';
    showToast('Work item added to unified root.');
    await refresh();
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('invoiceForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api(`/api/companies/${activeCompanyId}/invoices`, {
      method: 'POST',
      body: JSON.stringify({
        counterpartyName: document.getElementById('invCounterparty').value,
        service: document.getElementById('invService').value,
        amount: Number(document.getElementById('invAmount').value),
      }),
    });
    document.getElementById('invCounterparty').value = '';
    document.getElementById('invService').value = '';
    showToast('Invoice created in Ledger.');
    await refresh();
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('capacityForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api(`/api/companies/${activeCompanyId}/capacity`, {
      method: 'POST',
      body: JSON.stringify({
        kind: document.getElementById('capKind').value,
        resourceName: document.getElementById('capResource').value,
        title: document.getElementById('capTitle').value,
        hours: Number(document.getElementById('capHours').value),
        weekStart: Number(document.getElementById('capWeekStart').value),
        weekEnd: Number(document.getElementById('capWeekEnd').value),
      }),
    });
    document.getElementById('capResource').value = '';
    document.getElementById('capTitle').value = '';
    showToast('Capacity synced into vector space and morning cards.');
    await refresh();
  } catch (err) {
    showToast(err.message);
  }
});

// Ingest raw footprint
document.getElementById('ingestForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawText = document.getElementById('ingestText').value.trim();
  const sourceType = document.getElementById('ingestSourceType').value;
  if (!rawText) return;
  try {
    const res = await api(`/api/companies/${activeCompanyId}/ingest`, {
      method: 'POST',
      body: JSON.stringify({ sourceType, rawText }),
    });
    document.getElementById('ingestText').value = '';
    showToast(`Extracted ${res.created.length} signal(s) and updated vector space.`);
    await refresh();
  } catch (err) {
    showToast(err.message);
  }
});

// Double-blind mandate
document.getElementById('mandateForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/mandates', {
      method: 'POST',
      body: JSON.stringify({
        companyId: activeCompanyId,
        intent: document.getElementById('mandateIntent').value,
        criteria: document.getElementById('mandateCriteria').value,
        releaseContact: document.getElementById('mandateContact').value,
      }),
    });
    document.getElementById('mandateCriteria').value = '';
    document.getElementById('mandateContact').value = '';
    showToast('Double-blind mandate sealed privately.');
    await refresh();
  } catch (err) {
    showToast(err.message);
  }
});

// Cold inbound test
document.getElementById('coldTestForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const slug = appState.activeCompany.slug;
  try {
    const receipt = await api(`/api/door/${slug}`, {
      method: 'POST',
      body: JSON.stringify({
        senderOrg: document.getElementById('coldOrg').value,
        senderEmail: document.getElementById('coldEmail').value,
        proposal: document.getElementById('coldProposal').value,
        channel: 'front_door',
      }),
    });
    document.getElementById('coldReceiptOut').innerHTML = `
      <div class="receipt-box">
        <strong>What the sender receives (always identical, zero bits leaked):</strong><br/>
        "${escapeHtml(receipt.message)}"<br/>
        <small>Ref: ${escapeHtml(receipt.reference)}</small>
      </div>
    `;
    document.getElementById('coldProposal').value = '';
    await refresh();
  } catch (err) {
    showToast(err.message);
  }
});

// Claim company modal
const modal = document.getElementById('claimModal');
document.getElementById('claimCompanyBtn').addEventListener('click', () => modal.classList.add('open'));
document.getElementById('closeModalBtn').addEventListener('click', () => modal.classList.remove('open'));

document.getElementById('claimForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api('/api/companies', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('claimName').value,
        sector: document.getElementById('claimSector').value,
        region: document.getElementById('claimRegion').value,
        initialFootprint: document.getElementById('claimFootprint').value,
      }),
    });
    activeCompanyId = res.company.id;
    modal.classList.remove('open');
    document.getElementById('claimForm').reset();
    showToast(`Substrate node created for ${res.company.name}.`);
    await refresh();
  } catch (err) {
    showToast(err.message);
  }
});

if (new URLSearchParams(window.location.search).get('claim') === '1') {
  modal.classList.add('open');
}

refresh();
