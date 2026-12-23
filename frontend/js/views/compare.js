import { API } from '../api.js';
import { renderCompareGroupedChart } from '../charts.js';
import { exportComparePdf } from '../pdf.js';
import { ICONS, avatarChip, esc, showToast, titleCase } from '../ui.js';

export function renderCompareView(container, ctx) {
  const cohort = ctx.cohort || [];
  if (cohort.length < 2) {
    container.innerHTML = `<div class="empty-state"><strong>Comparison unavailable</strong>At least 2 active students are needed.</div>`;
    return;
  }

  if (!Array.isArray(ctx.compareRolls) || ctx.compareRolls.length < 2) {
    const sortedByRank = cohort.slice().sort((a, b) => a.rank - b.rank);
    const seed = [];
    if (ctx.user.rollNo && cohort.some((c) => c.rollNo === ctx.user.rollNo)) {
      seed.push(ctx.user.rollNo);
    }
    for (const s of sortedByRank) {
      if (seed.length >= 2) break;
      if (!seed.includes(s.rollNo)) seed.push(s.rollNo);
    }
    ctx.compareRolls = seed;
  }

  let latestReq = 0;
  let lastData = null;

  container.innerHTML = `
    <div class="view-stack view-enter">
      <div class="page-head">
        <div class="page-head-copy">
          <span class="eyebrow">Side-by-side analysis</span>
          <h1>Student Comparison</h1>
          <p>Select 2 to 4 students to compare semester totals and theory subject performance.</p>
        </div>
        <div class="page-head-actions no-print">
          <span class="pill pill-sage tabular" id="cmpCountPill">${ctx.compareRolls.length} / 4 selected</span>
          <button type="button" class="btn btn-secondary btn-sm" id="exportComparePdfBtn" disabled>${ICONS.pdf} Export PDF</button>
        </div>
      </div>

      <section class="surface no-print">
        <div class="compare-picker" id="cmpPicker">
          ${cohort
            .map((s) => {
              const checked = ctx.compareRolls.includes(s.rollNo);
              return `
                <label class="compare-option ${checked ? 'selected' : ''}">
                  <input type="checkbox" value="${esc(s.rollNo)}" ${checked ? 'checked' : ''}>
                  ${avatarChip(s.name, s.photoDataUrl, 'xs')}
                  <span class="compare-option-meta">
                    <span>${esc(titleCase(s.name))}</span>
                    <small>#${s.rank} · ${s.percentage.toFixed(1)}%</small>
                  </span>
                </label>
              `;
            })
            .join('')}
        </div>
      </section>

      <div id="cmpOutput" class="view-stack">
        <div class="skeleton" style="min-height:14rem;"></div>
      </div>
    </div>
  `;

  const pdfBtn = container.querySelector('#exportComparePdfBtn');
  pdfBtn.addEventListener('click', () => {
    if (!lastData) return;
    exportComparePdf(lastData);
    showToast('Comparison PDF downloaded.');
  });

  async function loadComparison() {
    const out = container.querySelector('#cmpOutput');
    const pill = container.querySelector('#cmpCountPill');
    pill.textContent = `${ctx.compareRolls.length} / 4 selected`;

    if (ctx.compareRolls.length < 2) {
      lastData = null;
      pdfBtn.disabled = true;
      out.innerHTML = `<div class="empty-state"><strong>Select at least 2 students</strong>Choose one more student above to generate the comparison.</div>`;
      return;
    }

    const reqId = ++latestReq;
    out.innerHTML = `<div class="skeleton" style="min-height:14rem;"></div>`;
    try {
      const data = await API.compare(ctx.compareRolls);
      if (reqId !== latestReq) return;
      lastData = data;
      pdfBtn.disabled = false;

      const buildTable = (sem, rows) => {
        const key = sem === 1 ? 's1Marks' : 's2Marks';
        const headerCols = data.students
          .map((st) => {
            const first = titleCase(st.name.split(' ')[0]);
            const photo = st.photoDataUrl || cohort.find((c) => c.rollNo === st.rollNo)?.photoDataUrl;
            return `<th scope="col" class="num"><span style="display:inline-flex;align-items:center;gap:0.35rem;">${avatarChip(st.name, photo, 'xs')}${esc(first)}</span></th>`;
          })
          .join('');
        const bodyRows = rows
          .map((r) => {
            const bestNames = data.students
              .filter((st) => r.bestRolls.includes(st.rollNo))
              .map((st) => titleCase(st.name.split(' ')[0]))
              .join(', ');
            const scoreCells = r.scores
              .map((v) => {
                const isBest = v !== null && r.bestScore !== null && v === r.bestScore;
                return `<td data-label="Score" class="num tabular ${isBest ? 'best-cell' : ''}">${v ?? '—'}</td>`;
              })
              .join('');
            return `
              <tr>
                <td class="cell-primary">
                  <strong class="mono" style="font-size:0.78rem;">${esc(r.code)}</strong>
                  <div class="muted" style="font-size:0.75rem;">${esc(titleCase(r.name))}</div>
                </td>
                ${scoreCells}
                <td data-label="Best">${r.bestScore !== null ? `<strong>${esc(bestNames)}</strong> · ${r.bestScore}` : '—'}</td>
              </tr>
            `;
          })
          .join('');

        return `
          <section class="surface">
            <div class="section-head">
              <div>
                <span class="eyebrow">Theory breakdown</span>
                <h2>Semester ${sem} Subjects</h2>
              </div>
            </div>
            <div class="table-wrap" role="region" aria-label="Semester ${sem} comparison table" tabindex="0">
              <table class="data-table">
                <thead>
                  <tr>
                    <th scope="col">Subject</th>
                    ${headerCols}
                    <th scope="col">Best</th>
                  </tr>
                </thead>
                <tbody>
                  ${bodyRows}
                  <tr class="row-total">
                    <td>Semester ${sem} Total</td>
                    ${data.students.map((st) => `<td class="num tabular">${st[key]}<span class="subtle" style="font-weight:400;font-size:0.72rem;"> /1000</span></td>`).join('')}
                    <td>—</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        `;
      };

      out.innerHTML = `
        <section class="surface">
          <div class="section-head">
            <div>
              <span class="eyebrow">Visual overview</span>
              <h2>Percentage Comparison</h2>
            </div>
          </div>
          <div id="cmpChartHost" class="chart-stage"></div>
        </section>
        ${buildTable(1, data.sem1Subjects)}
        ${buildTable(2, data.sem2Subjects)}
      `;

      renderCompareGroupedChart(out.querySelector('#cmpChartHost'), data.students);
    } catch (err) {
      if (reqId !== latestReq) return;
      lastData = null;
      pdfBtn.disabled = true;
      out.innerHTML = `<div class="empty-state"><strong>Could not load comparison</strong>${esc(err.message)}</div>`;
    }
  }

  container.querySelector('#cmpPicker').addEventListener('change', (e) => {
    const input = e.target;
    if (!(input instanceof HTMLInputElement)) return;
    const roll = input.value;
    if (input.checked) {
      if (ctx.compareRolls.length >= 4) {
        input.checked = false;
        showToast('You can compare up to 4 students at once.');
        return;
      }
      if (!ctx.compareRolls.includes(roll)) ctx.compareRolls.push(roll);
    } else {
      ctx.compareRolls = ctx.compareRolls.filter((r) => r !== roll);
    }
    input.closest('.compare-option')?.classList.toggle('selected', input.checked);
    loadComparison();
  });

  loadComparison();
}
