import { makeInfoTip, wireTooltips } from '../a11y.js';
import { exportLeaderboardPdf } from '../pdf.js';
import {
  ICONS,
  attachSortableTable,
  avatarChip,
  esc,
  exportCsv,
  resultPill,
  riskPill,
  showToast,
  titleCase,
} from '../ui.js';

export function renderLeaderboardView(container, ctx) {
  const filters = {
    q: '',
    status: 'ALL',
    risk: 'ALL',
    minPct: 0,
    maxPct: 100,
    minTotal: 0,
  };

  const isAdmin = ctx.user.role === 'admin';
  const myRoll = ctx.user.rollNo;
  const cohort = ctx.cohort || [];
  const highRisk = cohort.filter((s) => s.risk === 'High').length;
  const midRisk = cohort.filter((s) => s.risk === 'Medium').length;
  const lowRisk = cohort.filter((s) => s.risk === 'Low').length;
  const myRow = myRoll ? cohort.find((s) => s.rollNo === myRoll) : null;

  container.innerHTML = `
    <div class="view-stack view-enter">
      <div class="page-head">
        <div class="page-head-copy">
          <span class="eyebrow">Cohort rankings</span>
          <h1>Class Leaderboard</h1>
          <p>Filter, sort, and export active cohort standings across Semesters 1 and 2.</p>
        </div>
        <div class="page-head-actions no-print">
          <button type="button" class="btn btn-secondary btn-sm" id="exportLeaderboardPdfBtn">${ICONS.pdf} Export PDF</button>
          <button type="button" class="btn btn-secondary btn-sm" id="exportLeaderboardBtn">${ICONS.download} Export CSV</button>
        </div>
      </div>

      <section class="kpi-grid" aria-label="Leaderboard summary">
        <article class="kpi-card accent-sage">
          <div class="kpi-label">Class Strength</div>
          <div class="kpi-value sage">${cohort.length}</div>
          <div class="kpi-sub">Active student profiles</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Highest Total</div>
          <div class="kpi-value">${ctx.analytics.topScore?.totalMarks ?? 0}</div>
          <div class="kpi-sub">
            ${ctx.analytics.topScore ? avatarChip(ctx.analytics.topScore.name, ctx.analytics.topScore.photoDataUrl, 'xs') : ''}
            <span>${esc(titleCase(ctx.analytics.topScore?.name || '—'))}</span>
          </div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">${myRow ? 'Your Rank' : 'Class Average'}</div>
          <div class="kpi-value sage">${myRow ? `#${myRow.rank}` : `${ctx.analytics.avgOverallPct.toFixed(1)}%`}</div>
          <div class="kpi-sub">${myRow ? `${myRow.percentage.toFixed(1)}% overall` : `${Math.round(ctx.analytics.avgOverallMarks)} / 2000 marks`}</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">
            Risk Breakdown
            ${makeInfoTip(
              [
                { label: 'High', text: 'PWG, 3+ carry-over papers, or under 60%.' },
                { label: 'Medium', text: 'PCP or under 65%.' },
                { label: 'Low', text: 'PASS and 65% or higher.' },
              ],
              'Risk classification rules'
            )}
          </div>
          <div style="display:flex;gap:0.4rem;flex-wrap:wrap;margin-top:0.25rem;">
            <span class="pill pill-pwg">${highRisk} High</span>
            <span class="pill pill-pcp">${midRisk} Mid</span>
            <span class="pill pill-pass">${lowRisk} Low</span>
          </div>
        </article>
      </section>

      <section class="surface">
        <div class="filter-bar no-print" role="search" aria-label="Filter leaderboard">
          <div class="field search-field">
            <label for="lbSearch">Search</label>
            <input class="input" id="lbSearch" type="search" placeholder="Name or roll number…">
          </div>
          <div class="field">
            <label for="lbStatus">Status</label>
            <select class="select" id="lbStatus">
              <option value="ALL">All statuses</option>
              <option value="PASS">PASS</option>
              <option value="PCP">PCP</option>
              <option value="PWG">PWG</option>
            </select>
          </div>
          <div class="field">
            <label for="lbRisk">Risk</label>
            <select class="select" id="lbRisk">
              <option value="ALL">All levels</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>
          <div class="field">
            <label for="lbMinPct">Min %</label>
            <input class="input tabular" id="lbMinPct" type="number" min="0" max="100" value="0">
          </div>
          <div class="field">
            <label for="lbMaxPct">Max %</label>
            <input class="input tabular" id="lbMaxPct" type="number" min="0" max="100" value="100">
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="lbResetBtn" style="min-height:2.3rem;">Reset</button>
        </div>

        <div id="lbTableHost" style="margin-top:0.9rem;"></div>
        <div id="lbSortStatus" class="visually-hidden" role="status" aria-live="polite"></div>
      </section>
    </div>
  `;

  wireTooltips(container);

  function getFiltered() {
    const q = filters.q.toLowerCase().trim();
    return cohort
      .filter((s) => {
        if (q && !s.name.toLowerCase().includes(q) && !s.rollNo.toLowerCase().includes(q)) return false;
        if (filters.status !== 'ALL' && s.resultStatus !== filters.status) return false;
        if (filters.risk !== 'ALL' && s.risk !== filters.risk) return false;
        if (s.percentage < filters.minPct || s.percentage > filters.maxPct) return false;
        if (s.totalMarks < filters.minTotal) return false;
        return true;
      })
      .sort((a, b) => a.rank - b.rank || a.rollNo.localeCompare(b.rollNo));
  }

  function renderTable() {
    const list = getFiltered();
    const host = container.querySelector('#lbTableHost');
    if (!list.length) {
      host.innerHTML = `<div class="empty-state"><strong>No matching students</strong>Try clearing or broadening your filter criteria.</div>`;
      return;
    }

    const rows = list
      .map((s) => {
        const isMe = myRoll && s.rollNo === myRoll;
        const display = titleCase(s.name);
        const nameEl = isAdmin
          ? `<button type="button" class="syllabus-link" data-open-student="${esc(s.rollNo)}">${esc(display)}</button>`
          : `<strong style="font-weight:620;color:var(--charcoal);">${esc(display)}</strong>`;
        return `
          <tr class="${isMe ? 'row-me' : ''}">
            <td data-label="Rank" data-value="${s.rank}" class="tabular"><strong>#${s.rank}</strong></td>
            <td data-label="Student" class="cell-primary" data-value="${esc(display)}">
              <div class="name-with-avatar">
                ${avatarChip(s.name, s.photoDataUrl, 'sm')}
                <div class="name-with-avatar-copy">
                  ${nameEl}
                  <span class="subtle tabular" style="font-size:0.72rem;">${esc(s.rollNo)}</span>
                </div>
              </div>
            </td>
            <td data-label="Sem 1" data-value="${s.s1Marks}" class="num tabular">${s.s1Marks}</td>
            <td data-label="Sem 2" data-value="${s.s2Marks}" class="num tabular">${s.s2Marks}</td>
            <td data-label="Total" data-value="${s.totalMarks}" class="num tabular"><strong>${s.totalMarks}</strong></td>
            <td data-label="%" data-value="${s.percentage}" class="num tabular">${s.percentage.toFixed(1)}%</td>
            <td data-label="CGPA" data-value="${s.cgpa}" class="num tabular">${s.cgpa.toFixed(2)}</td>
            <td data-label="Result" data-value="${esc(s.resultStatus)}">${resultPill(s.resultStatus)}</td>
            <td data-label="Risk" data-value="${esc(s.risk)}">${riskPill(s.risk)}</td>
          </tr>
        `;
      })
      .join('');

    host.innerHTML = `
      <div class="table-wrap" role="region" aria-label="Sortable class leaderboard" tabindex="0">
        <table class="data-table stack-mobile" id="lbTable">
          <caption class="visually-hidden">Class leaderboard (${list.length} students)</caption>
          <thead>
            <tr>
              <th scope="col" data-type="number" aria-sort="ascending"><button type="button" class="sort-btn" commandfor="lbTable" command="--sort" aria-description="Sortable">Rank ${ICONS.sortArrow}</button></th>
              <th scope="col" data-type="text"><button type="button" class="sort-btn" commandfor="lbTable" command="--sort" aria-description="Sortable">Student ${ICONS.sortArrow}</button></th>
              <th scope="col" class="num" data-type="number"><button type="button" class="sort-btn" commandfor="lbTable" command="--sort" aria-description="Sortable">Sem 1 ${ICONS.sortArrow}</button></th>
              <th scope="col" class="num" data-type="number"><button type="button" class="sort-btn" commandfor="lbTable" command="--sort" aria-description="Sortable">Sem 2 ${ICONS.sortArrow}</button></th>
              <th scope="col" class="num" data-type="number"><button type="button" class="sort-btn" commandfor="lbTable" command="--sort" aria-description="Sortable">Total ${ICONS.sortArrow}</button></th>
              <th scope="col" class="num" data-type="number"><button type="button" class="sort-btn" commandfor="lbTable" command="--sort" aria-description="Sortable">% ${ICONS.sortArrow}</button></th>
              <th scope="col" class="num" data-type="number"><button type="button" class="sort-btn" commandfor="lbTable" command="--sort" aria-description="Sortable">CGPA ${ICONS.sortArrow}</button></th>
              <th scope="col" data-type="text"><button type="button" class="sort-btn" commandfor="lbTable" command="--sort" aria-description="Sortable">Result ${ICONS.sortArrow}</button></th>
              <th scope="col" data-type="text"><button type="button" class="sort-btn" commandfor="lbTable" command="--sort" aria-description="Sortable">Risk ${ICONS.sortArrow}</button></th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;

    attachSortableTable(host.querySelector('#lbTable'), container.querySelector('#lbSortStatus'));
    host.querySelectorAll('[data-open-student]').forEach((btn) => {
      btn.addEventListener('click', () => ctx.openAdminStudent(btn.dataset.openStudent));
    });
  }

  container.querySelector('#lbSearch').addEventListener('input', (e) => {
    filters.q = e.target.value;
    renderTable();
  });
  container.querySelector('#lbStatus').addEventListener('change', (e) => {
    filters.status = e.target.value;
    renderTable();
  });
  container.querySelector('#lbRisk').addEventListener('change', (e) => {
    filters.risk = e.target.value;
    renderTable();
  });
  container.querySelector('#lbMinPct').addEventListener('input', (e) => {
    filters.minPct = Number(e.target.value) || 0;
    renderTable();
  });
  container.querySelector('#lbMaxPct').addEventListener('input', (e) => {
    filters.maxPct = e.target.value === '' ? 100 : Number(e.target.value);
    renderTable();
  });
  container.querySelector('#lbResetBtn').addEventListener('click', () => {
    filters.q = '';
    filters.status = 'ALL';
    filters.risk = 'ALL';
    filters.minPct = 0;
    filters.maxPct = 100;
    container.querySelector('#lbSearch').value = '';
    container.querySelector('#lbStatus').value = 'ALL';
    container.querySelector('#lbRisk').value = 'ALL';
    container.querySelector('#lbMinPct').value = '0';
    container.querySelector('#lbMaxPct').value = '100';
    renderTable();
  });
  container.querySelector('#exportLeaderboardPdfBtn').addEventListener('click', () => {
    const list = getFiltered();
    const parts = [];
    if (filters.status !== 'ALL') parts.push(`Status: ${filters.status}`);
    if (filters.risk !== 'ALL') parts.push(`Risk: ${filters.risk}`);
    if (filters.minPct > 0 || filters.maxPct < 100) parts.push(`${filters.minPct}%–${filters.maxPct}%`);
    if (filters.q.trim()) parts.push(`Search: "${filters.q.trim()}"`);
    exportLeaderboardPdf(list, ctx.analytics, parts.length ? parts.join(' · ') : 'All active students');
    showToast(`Exported ${list.length} records to PDF.`);
  });
  container.querySelector('#exportLeaderboardBtn').addEventListener('click', () => {
    const list = getFiltered();
    const rows = [
      ['Rank', 'Name', 'Roll No', 'Sem 1', 'Sem 2', 'Total', 'Percentage', 'CGPA', 'Result', 'Risk'],
      ...list.map((s) => [
        s.rank,
        s.name,
        s.rollNo,
        s.s1Marks,
        s.s2Marks,
        s.totalMarks,
        s.percentage.toFixed(1),
        s.cgpa.toFixed(2),
        s.resultStatus,
        s.risk,
      ]),
    ];
    exportCsv('cohort-leaderboard.csv', rows);
    showToast(`Exported ${list.length} records to CSV.`);
  });

  renderTable();
}
