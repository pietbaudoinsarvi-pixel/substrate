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

  renderSafetyAndPins(c);
  renderMorningView(c);
  renderSystemTree(c);
  renderOperations(c);
  renderMyceliumGraph();
  renderFederation(c);
  renderRepresentation(c);
  renderInboundLog();
}

function renderSafetyAndPins(c) {
  const guard = appState.safetyGuard || { halted: false, actionsToday: 0, maxDailyActions: 25, eurosToday: 0, maxDailyEuroCap: 5000 };
  const banner = document.getElementById('haltBanner');
  const deadmanBtn = document.getElementById('deadmanBtn');

  if (guard.halted) {
    banner.style.display = 'flex';
    document.getElementById('haltBannerText').textContent =
      `Deadman Stop is active (${guard.haltReason || 'manual halt'}). Autonomy forced to Level 0.`;
    deadmanBtn.style.display = 'none';
  } else {
    banner.style.display = 'none';
    deadmanBtn.style.display = 'inline-flex';
  }

  const pins = appState.savedViews || [];
  const pinHost = document.getElementById('pinnedViewsChips');
  pinHost.innerHTML = pins
    .map((v) => `<button type="button" class="chip pinned" data-pin-intent="${escapeHtml(v.intent)}">Pinned: ${escapeHtml(v.title)}</button>`)
    .join('');

  pinHost.querySelectorAll('button[data-pin-intent]').forEach((btn) => {
    btn.addEventListener('click', () => runIntentSynthesis(btn.dataset.pinIntent));
  });
}

async function runIntentSynthesis(intentText) {
  const text = String(intentText || '').trim();
  if (!text) return;
  document.getElementById('intentInput').value = text;
  try {
    const { view } = await api(`/api/companies/${activeCompanyId}/intent`, {
      method: 'POST',
      body: JSON.stringify({ intent: text }),
    });
    renderSynthesizedView(view);
  } catch (err) {
    showToast(err.message);
  }
}

function renderSynthesizedView(view) {
  const stage = document.getElementById('synthStage');
  stage.style.display = 'block';

  const widgetsHtml = (view.widgets || [])
    .map((w) => {
      if (w.kind === 'metrics') {
        return `
          <div style="margin-top:12px;">
            <strong style="font-size:13.5px;">${escapeHtml(w.title)}</strong>
            <div class="stats-row" style="margin-top:8px;margin-bottom:8px;">
              ${(w.items || []).map((m) => `<div class="stat"><div class="stat-label">${escapeHtml(m.label)}</div><div class="stat-value">${escapeHtml(m.value)}</div></div>`).join('')}
            </div>
          </div>
        `;
      }
      return `
        <div style="margin-top:12px;">
          <strong style="font-size:13.5px;">${escapeHtml(w.title)}</strong>
          <div>
            ${(w.items || []).length
              ? w.items
                  .map((it, idx) => `
                    <div class="list-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                      <div>
                        <strong>${escapeHtml(it.title)}</strong>
                        <small>${escapeHtml(it.meta || '')}</small>
                      </div>
                      ${it.action ? `<button class="primary" data-synth-action="${idx}" data-widget-title="${escapeHtml(w.title)}">${escapeHtml(it.action.label || 'Run')}</button>` : ''}
                    </div>
                  `)
                  .join('')
              : '<p style="font-size:13px;color:var(--ink-muted);margin:6px 0;">No items in this flow right now.</p>'}
          </div>
        </div>
      `;
    })
    .join('');

  stage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
      <div>
        <span class="badge">OpenOS Synthesized View</span>
        <h3 class="serif" style="margin:6px 0 0;">${escapeHtml(view.title)}</h3>
      </div>
      <div style="display:flex;gap:8px;">
        <button id="pinViewBtn" class="primary">Pin View</button>
        <button id="closeSynthBtn" class="ghost">Close</button>
      </div>
    </div>
    ${widgetsHtml}
  `;

  document.getElementById('closeSynthBtn').addEventListener('click', () => {
    stage.style.display = 'none';
  });

  document.getElementById('pinViewBtn').addEventListener('click', async () => {
    try {
      await api(`/api/companies/${activeCompanyId}/views`, {
        method: 'POST',
        body: JSON.stringify({ title: view.title, intent: view.intent }),
      });
      showToast('View pinned to your top bar for continuity.');
      await refresh();
    } catch (err) {
      showToast(err.message);
    }
  });

  stage.querySelectorAll('button[data-synth-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const w = view.widgets.find((x) => x.title === btn.dataset.widgetTitle);
      const item = w?.items?.[Number(btn.dataset.synthAction)];
      const act = item?.action;
      if (!act) return;
      try {
        if (act.type === 'reconcile_invoice') {
          await api(`/api/companies/${activeCompanyId}/invoices/${act.id}/reconcile`, { method: 'POST' });
          showToast('Invoice bank-reconciled -> Network proof updated!');
        } else if (act.type === 'complete_work') {
          await api(`/api/companies/${activeCompanyId}/work/${act.id}/complete`, { method: 'POST' });
          showToast('Work completed -> Draft invoice created in Ledger!');
        } else if (act.type === 'send_reply_link') {
          await api(`/api/companies/${activeCompanyId}/cards/synth_${Date.now()}/decide`, {
            method: 'POST',
            body: JSON.stringify({
              decision: 'yes',
              title: act.subject,
              body: act.summary,
              targetCompanyId: act.targetCompanyId,
              targetCompanyName: act.targetCompanyName,
            }),
          });
          showToast('1-click partner request created in Morning View.');
        } else if (act.type === 'federated_handshake') {
          await api(`/api/companies/${activeCompanyId}/peers/handshake`, {
            method: 'POST',
            body: JSON.stringify({
              peerUrl: act.peerUrl,
              targetSlug: act.targetSlug,
              proposal: `Structured capability inquiry from ${appState.activeCompany.name} regarding: ${view.intent}`,
            }),
          });
          showToast('Federated HTTP handshake sent (zero-leak receipt received).');
        }
        await refresh();
        await runIntentSynthesis(view.intent);
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

function renderFederation(c) {
  const peersList = document.getElementById('peersList');
  const matchesList = document.getElementById('peerMatchesList');
  if (!isModuleOn('federation')) {
    peersList.innerHTML = '<p style="font-size:13.5px;color:var(--ink-muted);">Module "federation" is uninstalled. Enable it in System Tree.</p>';
    matchesList.innerHTML = '';
    return;
  }

  const peers = appState.peers || [];
  peersList.innerHTML = peers.length
    ? peers
        .map((p) => `
          <div class="list-item">
            <strong>${escapeHtml(p.url)} (${escapeHtml(p.protocol)})</strong>
            <small>${(p.doors || []).length} public door(s) mirrored | Synced ${new Date(p.syncedAt).toLocaleTimeString()}</small>
            <div>${(p.doors || []).map((d) => `<span class="pill">${escapeHtml(d.name)}</span>`).join('')}</div>
          </div>
        `)
        .join('')
    : '<p style="font-size:13.5px;color:var(--ink-muted);">No peer nodes connected yet. Start a second local node on port 3142 and enter http://localhost:3142 above.</p>';

  const pm = appState.peerMatches || [];
  matchesList.innerHTML = pm.length
    ? pm
        .map((m, idx) => `
          <div class="list-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
            <div>
              <strong>${escapeHtml(m.targetName)}: ${escapeHtml(m.capabilityTitle)}</strong>
              <small>Matches "${escapeHtml(m.demandTitle)}" | Vector score ${Math.round(m.score * 100)}% | ${escapeHtml(m.peerUrl)}</small>
            </div>
            <button class="primary" data-peer-hs="${idx}">Send HTTP Handshake</button>
          </div>
        `)
        .join('')
    : '<p style="font-size:13.5px;color:var(--ink-muted);">No remote matches yet. Discover a peer node to run private local vector matching.</p>';

  matchesList.querySelectorAll('button[data-peer-hs]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const m = pm[Number(btn.dataset.peerHs)];
      try {
        const res = await api(`/api/companies/${c.id}/peers/handshake`, {
          method: 'POST',
          body: JSON.stringify({
            peerUrl: m.peerUrl,
            targetSlug: m.targetSlug,
            proposal: `Inquiry for "${m.demandTitle}" matching your public capability "${m.capabilityTitle}".`,
          }),
        });
        showToast(`Federated handshake sent! Ref: ${res.receipt.reference}`);
        await refresh();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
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

// OpenOS Intent Bar & Example Chips
document.getElementById('intentForm').addEventListener('submit', (e) => {
  e.preventDefault();
  runIntentSynthesis(document.getElementById('intentInput').value);
});

document.querySelectorAll('#intentChips button[data-intent]').forEach((btn) => {
  btn.addEventListener('click', () => runIntentSynthesis(btn.dataset.intent));
});

// OpenOS Deadman Switch
document.getElementById('deadmanBtn').addEventListener('click', async () => {
  try {
    await api(`/api/companies/${activeCompanyId}/deadman/stop`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Operator pressed Emergency Stop' }),
    });
    showToast('Deadman stop engaged. Autonomy forced to Level 0.');
    await refresh();
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('resumeDeadmanBtn').addEventListener('click', async () => {
  try {
    await api(`/api/companies/${activeCompanyId}/deadman/resume`, { method: 'POST' });
    showToast('Resumed safely at Autonomy Level 0.');
    await refresh();
  } catch (err) {
    showToast(err.message);
  }
});

// Open Federation Peer Discovery
document.getElementById('peerDiscoverForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const peerUrl = document.getElementById('peerUrlInput').value.trim();
  if (!peerUrl) return;
  try {
    const res = await api('/api/peers/discover', {
      method: 'POST',
      body: JSON.stringify({ peerUrl }),
    });
    document.getElementById('peerUrlInput').value = '';
    showToast(`Discovered peer ${res.peer.url} (${res.peer.doors.length} public door(s)).`);
    await refresh();
  } catch (err) {
    showToast(err.message);
  }
});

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

async function refreshLlmStatus() {
  try {
    const st = await api('/api/llm/status');
    const pill = document.getElementById('llmStatusPill');
    if (!pill) return;
    pill.textContent =
      st.mode === 'ollama_local'
        ? `100% Local Ollama (${st.chatModel})`
        : '100% Local-Only (Deterministic)';
  } catch {
    // Keep default local-only badge
  }
}

if (new URLSearchParams(window.location.search).get('claim') === '1') {
  modal.classList.add('open');
}

refresh();
refreshLlmStatus();

// ============================================================================
// SPORT 1: DE STILLE WERKBANK (XSS-safe DOM rendering)
// ============================================================================

let activeWerkbankId = null;

function wbEl(tag, attrs = {}, text = null) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else if (k === 'style') node.setAttribute('style', v);
    else node.setAttribute(k, v);
  }
  if (text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

async function initWerkbank() {
  const chips = document.getElementById('wbDemoChips');
  if (!chips) return;
  try {
    const data = await api('/api/werkbank/dossiers');
    chips.textContent = '';
    for (const demo of data.demos || []) {
      const btn = wbEl('button', { type: 'button', className: 'chip' }, demo.title);
      btn.addEventListener('click', () => loadWerkbankDemo(demo.id));
      chips.appendChild(btn);
    }
    if (!activeWerkbankId && data.demos && data.demos.length > 0) {
      await loadWerkbankDemo(data.demos[0].id, true);
    }
  } catch (err) {
    console.error('Werkbank init error:', err);
  }
}

async function loadWerkbankDemo(demoId, silent = false) {
  try {
    await api(`/api/werkbank/demos/${encodeURIComponent(demoId)}`, { method: 'POST' });
    activeWerkbankId = demoId;
    document.getElementById('wbVerifyBanner').style.display = 'none';
    document.getElementById('wbSheetBox').style.display = 'none';
    const reopenAssumption = document.getElementById('wbReopenAssumption');
    if (demoId === 'hovenier-achtertuin') {
      reopenAssumption.value = 'achterste grens voorbij de appelboom is eenduidig';
      document.getElementById('wbReopenObs').value = 'Er staan twee appelbomen: een halverwege en een bij de schuur!';
    } else {
      reopenAssumption.value = '';
      document.getElementById('wbReopenObs').value = '';
    }
    await refreshWerkbank();
    if (!silent) showToast(`Proefdossier geladen: ${demoId}`);
  } catch (err) {
    showToast(err.message);
  }
}

async function refreshWerkbank(query = '') {
  if (!activeWerkbankId) return;
  const qs = query ? `?q=${encodeURIComponent(query)}` : '';
  const data = await api(`/api/werkbank/dossiers/${encodeURIComponent(activeWerkbankId)}${qs}`);
  renderWerkbank(data);
}

function renderWerkbank(data) {
  const { analysis, reconstruct, manifest } = data;
  const meta = document.getElementById('wbMetaBar');
  meta.textContent =
    `Dossier: ${data.dossierId} | Stukken: ${analysis.stukkenCount} | Bron: ${reconstruct.bronnen.length} | ` +
    `Mandaat: ${reconstruct.mandaten.length} | Gevolg: ${reconstruct.gevolgen.length} | ` +
    `Rosetta-cel: ${analysis.rosetta.cell} (kalibratie ${analysis.rosetta.calibrationPassed ? 'geslaagd' : 'let op'}) | ` +
    `manifest.sha256: ${manifest.valid ? `geldig (${manifest.checked} bestanden)` : 'let op'}`;

  // 1. Findings or Calm Empty Screen
  const grid = document.getElementById('wbFindingsContainer');
  grid.textContent = '';
  if (analysis.calm) {
    const calmCard = wbEl('div', { className: 'box', style: 'grid-column:1 / -1;border-left:4px solid #2e7d32;' });
    calmCard.appendChild(wbEl('h3', { className: 'serif', style: 'margin:0 0 6px;' }, 'Eerlijk leeg, rustig scherm'));
    calmCard.appendChild(wbEl('p', { style: 'margin:0;color:var(--ink-muted);' }, analysis.calmMessage));
    grid.appendChild(calmCard);
  } else {
    for (const f of analysis.findings) {
      const card = wbEl('div', { className: 'box' });
      const badge = wbEl('span', { className: 'pill', style: 'margin-bottom:6px;display:inline-block;' }, `${f.kind} · ${f.status}`);
      card.appendChild(badge);
      card.appendChild(wbEl('h3', { className: 'serif', style: 'margin:4px 0 6px;font-size:17px;' }, f.title));
      card.appendChild(wbEl('p', { style: 'margin:0 0 10px;font-size:13.5px;color:var(--ink-muted);' }, f.explanation));
      for (const ev of f.evidence || []) {
        if (ev.literalQuote) {
          const quoteBox = wbEl('div', { className: 'code-snippet', style: 'margin-top:6px;font-size:12px;' });
          const loc = ev.sourceFile ? `${ev.sourceFile} (regel ${ev.line}, tekens ${ev.spanStart}..${ev.spanEnd})` : ev.author || 'bron';
          quoteBox.appendChild(wbEl('strong', {}, `${loc}: `));
          quoteBox.appendChild(wbEl('span', {}, `"${ev.literalQuote}"`));
          card.appendChild(quoteBox);
        }
      }
      grid.appendChild(card);
    }
  }

  // 2. Query hits
  const hitsBox = document.getElementById('wbQueryHitsBox');
  const hitsList = document.getElementById('wbQueryHitsList');
  hitsList.textContent = '';
  if (analysis.queryHits && analysis.queryHits.length > 0) {
    hitsBox.style.display = 'block';
    for (const h of analysis.queryHits) {
      const row = wbEl('div', { className: 'code-snippet', style: 'margin-bottom:6px;font-size:12.5px;' });
      row.appendChild(wbEl('strong', {}, `${h.sourceFile}:${h.line} (tekens ${h.spanStart}..${h.spanEnd}, score ${h.score}): `));
      row.appendChild(wbEl('span', {}, `"${h.literalQuote}"`));
      hitsList.appendChild(row);
    }
  } else {
    hitsBox.style.display = 'none';
  }

  // 3. Three Books
  const books = document.getElementById('wbBooksView');
  books.textContent = '';
  const appendSection = (title, items, formatFn) => {
    books.appendChild(wbEl('strong', { style: 'display:block;margin:10px 0 4px;font-size:13px;' }, `${title} (${items.length})`));
    if (!items.length) {
      books.appendChild(wbEl('p', { style: 'margin:0 0 6px;font-size:12.5px;color:var(--ink-muted);' }, 'Nog leeg.'));
      return;
    }
    for (const item of items) {
      books.appendChild(wbEl('div', { className: 'code-snippet', style: 'margin-bottom:5px;font-size:12px;' }, formatFn(item)));
    }
  };
  appendSection('Bron/', reconstruct.bronnen, (b) =>
    `[${b.membrane}] ${b.title}: "${b.literalQuote}" (${b.sourceFile ? `${b.sourceFile}:${b.line}` : b.author})`
  );
  appendSection('Mandaat/', reconstruct.mandaten, (m) =>
    `[${m.status.toUpperCase()}] ${m.workPart} (rev ${m.revision}): ${m.title}` +
    (m.exceptions?.length ? ` | Uitzondering: ${m.exceptions.join('; ')}` : '')
  );
  appendSection('Gevolg/', reconstruct.gevolgen, (g) =>
    `[${g.action}] ${g.workPart}: ${g.title}` + (g.summary ? ` (${g.summary})` : '')
  );

  // 4. Open Start-Humus
  const humus = document.getElementById('wbHumusView');
  humus.textContent = '';
  if (!analysis.startHumus || analysis.startHumus.length === 0) {
    humus.appendChild(wbEl('p', { style: 'margin:0;font-size:13px;color:var(--ink-muted);' }, 'Geen publieke contrastkaart getriggerd (alleen bij passende open aanname).'));
  } else {
    for (const h of analysis.startHumus) {
      const box = wbEl('div', { className: 'code-snippet', style: 'margin-bottom:8px;font-size:12.5px;' });
      box.appendChild(wbEl('strong', {}, h.title));
      box.appendChild(wbEl('div', { style: 'margin-top:4px;color:var(--ink-muted);' }, `Bron: ${h.publicSource}`));
      box.appendChild(wbEl('div', { style: 'margin-top:4px;' }, `Lokale proef: ${h.localTestQuestion}`));
      humus.appendChild(box);
    }
  }
}

document.getElementById('wbQueryForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  await refreshWerkbank(document.getElementById('wbQueryInput').value);
});

document.getElementById('wbNoteForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeWerkbankId) return;
  try {
    await api(`/api/werkbank/dossiers/${encodeURIComponent(activeWerkbankId)}/note`, {
      method: 'POST',
      body: JSON.stringify({
        author: document.getElementById('wbNoteAuthor').value,
        text: document.getElementById('wbNoteText').value,
        membrane: 'gedeeld',
      }),
    });
    document.getElementById('wbNoteText').value = '';
    showToast('Waarneming vastgelegd in Bron/.');
    await refreshWerkbank();
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('wbReopenForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeWerkbankId) return;
  try {
    await api(`/api/werkbank/dossiers/${encodeURIComponent(activeWerkbankId)}/reopen`, {
      method: 'POST',
      body: JSON.stringify({
        assumption: document.getElementById('wbReopenAssumption').value,
        observation: document.getElementById('wbReopenObs').value,
        workPart: 'achtervak-grondwerk',
        verdict: 'weerlegd',
      }),
    });
    showToast('Alleen het geraakte werkdeel is heropend; onafhankelijk werk blijft staan.');
    await refreshWerkbank();
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('wbSheetBtn')?.addEventListener('click', async () => {
  if (!activeWerkbankId) return;
  try {
    const res = await api(`/api/werkbank/dossiers/${encodeURIComponent(activeWerkbankId)}/overdrachtsblad`, {
      method: 'POST',
      body: JSON.stringify({ includeStrook: true }),
    });
    const box = document.getElementById('wbSheetBox');
    const pre = document.getElementById('wbSheetPre');
    pre.textContent = `${res.blad.text}\n${res.strook ? res.strook.text : ''}`;
    box.style.display = 'block';
    showToast(`Overdrachtsblad gegenereerd (membraan schoon: ${res.blad.membraneVerified ? 'JA' : 'NEE'}).`);
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('wbVerifyDeleteBtn')?.addEventListener('click', async () => {
  if (!activeWerkbankId) return;
  try {
    const res = await api(`/api/werkbank/dossiers/${encodeURIComponent(activeWerkbankId)}/verwijderproef`, {
      method: 'POST',
    });
    const banner = document.getElementById('wbVerifyBanner');
    banner.style.display = 'block';
    banner.textContent =
      `VERWIJDERPROEF ${res.passed ? 'GESLAAGD' : 'GEZAKT'}: .substrate-cache gewist (${res.cacheDeleted}), ` +
      `manifest.sha256 geldig (${res.manifest.valid}, ${res.manifest.checked} bestanden), ` +
      `offline gereconstrueerd: ${res.reconstructed.bronnen.length} Bron / ` +
      `${res.reconstructed.mandaten.length} Mandaat / ${res.reconstructed.gevolgen.length} Gevolg.`;
    showToast('Verwijderproef geslaagd: alle boeken kloppen 100% zonder cache of AI-model.');
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('wbAddStukForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeWerkbankId) return;
  try {
    await api(`/api/werkbank/dossiers/${encodeURIComponent(activeWerkbankId)}/stuk`, {
      method: 'POST',
      body: JSON.stringify({
        filename: document.getElementById('wbStukName').value,
        content: document.getElementById('wbStukContent').value,
      }),
    });
    document.getElementById('wbStukName').value = '';
    document.getElementById('wbStukContent').value = '';
    showToast('Stuk toegevoegd aan Stukken/ en opnieuw geanalyseerd.');
    await refreshWerkbank();
  } catch (err) {
    showToast(err.message);
  }
});

initWerkbank();
