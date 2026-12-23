import { API } from '../api.js';
import {
  ICONS,
  avatarChip,
  confirmDialog,
  esc,
  formatShortDate,
  resultPill,
  showToast,
  titleCase,
} from '../ui.js';

export function renderAdminDirectoryView(container, ctx) {
  const active = (ctx.cohort || []).map((s) => ({ kind: 'active', s }));
  const cancelled = (ctx.cancelledProfiles || []).map((s) => ({ kind: 'cancelled', s }));
  const all = active
    .concat(cancelled)
    .sort((a, b) => a.s.rollNo.localeCompare(b.s.rollNo, undefined, { numeric: true }));

  let query = '';

  container.innerHTML = `
    <div class="view-stack view-enter">
      <div class="page-head">
        <div class="page-head-copy">
          <span class="eyebrow">Student records</span>
          <h1>Directory</h1>
          <p>Select any active student to inspect their complete overview, semester marks, and target planner.</p>
        </div>
        <span class="pill pill-sage tabular">${all.length} profiles</span>
      </div>

      <section class="surface">
        <div class="filter-bar compact-bar" style="margin-bottom:1rem;">
          <div class="field search-field">
            <label for="dirSearch">Find Student</label>
            <input class="input" id="dirSearch" type="search" placeholder="Search by name, roll number, or enrollment…">
          </div>
          <span class="subtle" style="font-size:0.76rem;padding-bottom:0.55rem;white-space:nowrap;">Shortcut: <kbd>⌘K</kbd> / <kbd>Ctrl+K</kbd></span>
        </div>
        <div id="dirGridHost"></div>
      </section>
    </div>
  `;

  function paint() {
    const q = query.trim().toLowerCase();
    const list = all.filter(
      ({ s }) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.rollNo.toLowerCase().includes(q) ||
        (s.enrollmentNo || '').toLowerCase().includes(q)
    );

    const host = container.querySelector('#dirGridHost');
    if (!list.length) {
      host.innerHTML = `<div class="empty-state">No student matched "${esc(query)}".</div>`;
      return;
    }

    host.innerHTML = `
      <div class="directory-grid">
        ${list
          .map(({ kind, s }) => {
            const display = titleCase(s.name);
            if (kind === 'active') {
              return `
                <button type="button" class="dir-card" data-open-student="${esc(s.rollNo)}">
                  <span class="dir-left">
                    ${avatarChip(s.name, s.photoDataUrl, 'lg')}
                    <span class="dir-main">
                      <b title="${esc(display)}">${esc(display)}</b>
                      <span class="dir-meta-line">
                        <span>${esc(s.rollNo)}</span>
                        <span aria-hidden="true">·</span>
                        <span>${esc(s.resultStatus)}</span>
                        <span aria-hidden="true">·</span>
                        <span>#${s.rank}</span>
                      </span>
                    </span>
                  </span>
                  <span class="dir-right">
                    <strong>${s.percentage.toFixed(1)}%</strong>
                    <span class="subtle" style="font-size:0.7rem;">Open →</span>
                  </span>
                </button>
              `;
            }
            return `
              <div class="dir-card cancelled" aria-label="${esc(display)} cancelled admission">
                <span class="dir-left">
                  ${avatarChip(s.name, null, 'lg')}
                  <span class="dir-main">
                    <b title="${esc(display)}">${esc(display)}</b>
                    <span class="dir-meta-line" style="color:var(--rose-dark);opacity:0.85;">
                      <span>${esc(s.rollNo)}</span>
                    </span>
                  </span>
                </span>
                <span class="dir-right">
                  <span class="pill pill-cancelled" style="font-size:0.66rem;">Cancelled</span>
                </span>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    host.querySelectorAll('[data-open-student]').forEach((btn) => {
      btn.addEventListener('click', () => ctx.openAdminStudent(btn.dataset.openStudent));
    });
  }

  container.querySelector('#dirSearch').addEventListener('input', (e) => {
    query = e.target.value;
    paint();
  });

  paint();
}

export function renderAdminAccountsView(container, ctx) {
  let query = '';
  let statusFilter = 'all';
  let debounceTimer = null;

  container.innerHTML = `
    <div class="view-stack view-enter">
      <div class="page-head">
        <div class="page-head-copy">
          <span class="eyebrow">Administrator control</span>
          <h1>Student Accounts</h1>
          <p>Search by Roll Number or Name and reset registered accounts so students can sign up again.</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="refreshAcctBtn">${ICONS.reset} Refresh</button>
      </div>

      <section class="kpi-grid" id="acctKpis">
        <div class="skeleton"></div>
        <div class="skeleton"></div>
        <div class="skeleton"></div>
        <div class="skeleton"></div>
      </section>

      <section class="surface">
        <div class="filter-bar compact-bar">
          <div class="field search-field">
            <label for="acctSearch">Search Students</label>
            <input class="input" id="acctSearch" type="search" placeholder="Search by Roll Number or Name…">
          </div>
          <div class="chip-row" style="margin-top:0;padding-bottom:0.2rem;">
            ${[
              ['all', 'All'],
              ['registered', 'Registered'],
              ['unregistered', 'Unregistered'],
              ['cancelled', 'Cancelled'],
            ]
              .map(
                ([val, label]) =>
                  `<button type="button" class="chip-btn ${statusFilter === val ? 'active' : ''}" data-acct-status="${val}">${label}</button>`
              )
              .join('')}
          </div>
        </div>
        <div id="acctTableHost" style="margin-top:0.9rem;">
          <div class="skeleton" style="min-height:10rem;"></div>
        </div>
      </section>

      <section class="surface">
        <div class="section-head">
          <div>
            <span class="eyebrow">Security trail</span>
            <h2>Recent Activity</h2>
          </div>
        </div>
        <div id="auditHost"><div class="skeleton" style="min-height:5rem;"></div></div>
      </section>
    </div>
  `;

  async function loadAccounts() {
    const kpiHost = container.querySelector('#acctKpis');
    const tableHost = container.querySelector('#acctTableHost');
    try {
      const data = await API.adminStudents(query, statusFilter);
      const s = data.summary;
      if (ctx.accountStats) {
        ctx.accountStats.registeredCount = s.registered;
      }

      kpiHost.innerHTML = `
        <article class="kpi-card accent-sage">
          <div class="kpi-label">Active Students</div>
          <div class="kpi-value sage">${s.active}</div>
          <div class="kpi-sub">${s.cancelled} cancelled profile(s)</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Registered</div>
          <div class="kpi-value">${s.registered}</div>
          <div class="kpi-sub">${s.active ? ((s.registered / s.active) * 100).toFixed(0) : 0}% onboarded</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Not Yet Registered</div>
          <div class="kpi-value terracotta">${s.unregistered}</div>
          <div class="kpi-sub">Eligible for first-time sign up</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Total Directory</div>
          <div class="kpi-value">${s.total}</div>
          <div class="kpi-sub">Backed by Cloudflare D1</div>
        </article>
      `;

      if (!data.students.length) {
        tableHost.innerHTML = `<div class="empty-state">No students match this search or filter.</div>`;
        return;
      }

      tableHost.innerHTML = `
        <div class="table-wrap" role="region" aria-label="Student account management table" tabindex="0">
          <table class="data-table stack-mobile">
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Roll Number</th>
                <th scope="col">Academic</th>
                <th scope="col">Account Status</th>
                <th scope="col">Last Login</th>
                <th scope="col" class="num">Action</th>
              </tr>
            </thead>
            <tbody>
              ${data.students
                .map((st) => {
                  const isCancelled = st.admissionStatus !== 'ACTIVE';
                  const display = titleCase(st.name);
                  const acctPill = isCancelled
                    ? `<span class="pill pill-cancelled">Cancelled</span>`
                    : st.registered
                    ? `<span class="pill pill-pass"><span class="pill-dot"></span>Registered</span>`
                    : `<span class="pill pill-neutral">Not Registered</span>`;

                  const actionHtml = isCancelled
                    ? `<span class="subtle" style="font-size:0.74rem;">Inactive</span>`
                    : st.registered
                    ? `<button type="button" class="btn btn-danger-soft btn-sm" data-reset-roll="${esc(st.rollNo)}" data-reset-name="${esc(display)}">Reset Account</button>`
                    : `<span class="subtle" style="font-size:0.74rem;">Awaiting sign up</span>`;

                  return `
                    <tr>
                      <td class="cell-primary">
                        <div class="name-with-avatar">
                          ${avatarChip(st.name, st.photoDataUrl, 'sm')}
                          <strong style="font-weight:620;">${esc(display)}</strong>
                        </div>
                      </td>
                      <td data-label="Roll" class="mono" style="font-size:0.8rem;">${esc(st.rollNo)}</td>
                      <td data-label="Academic">${isCancelled ? resultPill('CANCELLED') : resultPill(st.resultStatus)}</td>
                      <td data-label="Account">${acctPill}</td>
                      <td data-label="Last Login" class="subtle" style="font-size:0.78rem;">${formatShortDate(st.lastLoginAt)}</td>
                      <td data-label="Action" class="num">${actionHtml}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `;

      tableHost.querySelectorAll('[data-reset-roll]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const roll = btn.dataset.resetRoll;
          const name = btn.dataset.resetName;
          const ok = await confirmDialog({
            title: 'Reset student account?',
            message: `This will clear the registered password for ${name} (${roll}) and immediately sign out any active sessions. They will need to complete First-Time Sign Up again.`,
            confirmLabel: 'Reset Account',
          });
          if (!ok) return;

          btn.disabled = true;
          try {
            const res = await API.adminResetStudent(roll);
            showToast(res.message);
            await Promise.all([loadAccounts(), loadLogs()]);
          } catch (err) {
            btn.disabled = false;
            showToast(err.message || 'Reset failed.');
          }
        });
      });
    } catch (err) {
      tableHost.innerHTML = `<div class="empty-state"><strong>Failed to load accounts</strong>${esc(err.message)}</div>`;
    }
  }

  async function loadLogs() {
    const auditHost = container.querySelector('#auditHost');
    try {
      const data = await API.adminAuditLogs(20);
      if (!data.logs.length) {
        auditHost.innerHTML = `<p class="subtle" style="font-size:0.82rem;">No audit events recorded yet.</p>`;
        return;
      }
      auditHost.innerHTML = data.logs
        .map(
          (log) => `
            <div class="audit-item">
              <div>
                <span class="pill pill-neutral" style="font-size:0.65rem;margin-right:0.4rem;">${esc(log.action.replace(/_/g, ' '))}</span>
                <strong>${esc(log.targetRollNo || log.actorRole)}</strong>
                ${log.details ? `<div class="muted" style="font-size:0.76rem;margin-top:0.15rem;">${esc(log.details)}</div>` : ''}
              </div>
              <time datetime="${esc(log.createdAt)}">${formatShortDate(log.createdAt)}</time>
            </div>
          `
        )
        .join('');
    } catch {
      auditHost.innerHTML = `<p class="subtle" style="font-size:0.82rem;">Audit trail unavailable.</p>`;
    }
  }

  container.querySelector('#acctSearch').addEventListener('input', (e) => {
    query = e.target.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(loadAccounts, 200);
  });

  container.querySelectorAll('[data-acct-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      statusFilter = btn.dataset.acctStatus;
      container.querySelectorAll('[data-acct-status]').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
      loadAccounts();
    });
  });

  container.querySelector('#refreshAcctBtn').addEventListener('click', () => {
    loadAccounts();
    loadLogs();
    showToast('Accounts refreshed.');
  });

  loadAccounts();
  loadLogs();
}
