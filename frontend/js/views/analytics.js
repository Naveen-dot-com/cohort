import { makeInfoTip, wireTooltips } from '../a11y.js';
import { renderResultDonutChart, renderScoreHistogram, renderSubjectBarChart } from '../charts.js';
import { exportAnalyticsPdf } from '../pdf.js';
import { ICONS, avatarChip, buildPhotoMap, esc, exportCsv, showToast, titleCase } from '../ui.js';

export function renderAnalyticsView(container, ctx) {
  const a = ctx.analytics;
  if (!a) {
    container.innerHTML = `<div class="empty-state">Analytics unavailable.</div>`;
    return;
  }

  let semChartFilter = 'ALL';
  const isAdmin = ctx.user.role === 'admin';
  const regStats = ctx.accountStats;
  const photos = buildPhotoMap(ctx.cohort);

  // Derive topOverall cleanly even if cached API payload omits it
  const topOverall =
    a.topOverall && a.topOverall.length
      ? a.topOverall
      : (ctx.cohort || [])
          .slice()
          .sort((x, y) => y.totalMarks - x.totalMarks)
          .slice(0, 3)
          .map((s) => ({
            rollNo: s.rollNo,
            name: s.name,
            marks: s.totalMarks,
            percentage: s.percentage,
            cgpa: s.cgpa,
            photoDataUrl: s.photoDataUrl,
          }));

  const normalizedAnalytics = { ...a, topOverall };

  const subjectRows = (list) =>
    list
      .map(
        (sub) => `
          <tr>
            <td class="cell-primary">
              <button type="button" class="syllabus-link mono" style="font-size:0.8rem;" data-open-syllabus="${esc(sub.code)}">${esc(sub.code)}</button>
              <div class="muted" style="font-size:0.78rem;margin-top:0.12rem;">${esc(titleCase(sub.name))}</div>
            </td>
            <td data-label="Type"><span class="pill ${sub.type === 'Practical' ? 'pill-sage' : 'pill-neutral'}">${esc(sub.type)}</span></td>
            <td data-label="Class Avg" class="num tabular"><strong>${sub.average.toFixed(1)}</strong></td>
            <td data-label="Range" class="num tabular subtle">${sub.min}–${sub.max}</td>
            <td data-label="Top 3 Scorers">
              <div class="top-scorers-stack">
                ${sub.top3
                  .map(
                    (p, idx) => `
                      <div class="scorer-row">
                        <span class="scorer-rank">#${idx + 1}</span>
                        ${avatarChip(p.name, photos.get(p.rollNo) || null, 'xs')}
                        <span class="scorer-name">${esc(titleCase(p.name))}</span>
                        <span class="scorer-score">${p.total}</span>
                      </div>
                    `
                  )
                  .join('')}
              </div>
            </td>
          </tr>
        `
      )
      .join('');

  const top3Card = (title, list, formatMetric) => `
    <article class="surface">
      <div class="section-head" style="margin-bottom:0.7rem;">
        <div>
          <span class="eyebrow">Top performers</span>
          <h3 style="font-size:1.02rem;margin-top:0.12rem;">${esc(title)}</h3>
        </div>
      </div>
      <div class="top3-list">
        ${list
          .map(
            (s, i) => `
              <div class="top3-row">
                <div class="top3-left">
                  <span class="rank-medal r${i + 1}">${i + 1}</span>
                  ${avatarChip(s.name, s.photoDataUrl || photos.get(s.rollNo) || null, 'sm')}
                  <span class="top3-name">${esc(titleCase(s.name))}</span>
                </div>
                <div class="top3-score">
                  <strong>${s.marks}</strong>
                  <div class="subtle" style="font-size:0.68rem;">${formatMetric(s)}</div>
                </div>
              </div>
            `
          )
          .join('')}
      </div>
    </article>
  `;

  const totalN = Math.max(1, a.classSize || 0);
  const riskHigh = a.riskCounts?.High ?? 0;
  const riskMid = a.riskCounts?.Medium ?? 0;
  const riskLow = a.riskCounts?.Low ?? 0;

  container.innerHTML = `
    <div class="view-stack view-enter">
      <div class="page-head">
        <div class="page-head-copy">
          <span class="eyebrow">Cohort intelligence</span>
          <h1>Class Analytics</h1>
          <p>At-a-glance academic standing, subject averages, and grade distribution.</p>
        </div>
        <div class="page-head-actions no-print">
          ${isAdmin && regStats ? `<button type="button" class="btn btn-secondary btn-sm" id="jumpAccountsBtn">${ICONS.accounts} ${regStats.registeredCount}/${regStats.activeStudents} Registered</button>` : ''}
          <button type="button" class="btn btn-secondary btn-sm" id="exportAnalyticsPdfBtn">${ICONS.pdf} Export PDF</button>
          <button type="button" class="btn btn-secondary btn-sm" id="exportAnalyticsBtn">${ICONS.download} Export CSV</button>
        </div>
      </div>

      <!-- Above-the-fold Cohort KPI Strip -->
      <section class="kpi-grid cols-5" aria-label="Cohort key metrics">
        <article class="kpi-card accent-sage">
          <div class="kpi-label">Class Strength</div>
          <div class="kpi-value sage">${a.classSize}</div>
          <div class="kpi-sub">Active student records</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Cohort Average</div>
          <div class="kpi-value">${a.avgOverallPct.toFixed(1)}%</div>
          <div class="kpi-sub tabular">${Math.round(a.avgOverallMarks)} / 2000 · ${a.avgCgpa.toFixed(2)} CGPA</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">
            Pass Rate
            ${makeInfoTip('Share of active students with standing status PASS (zero open carry-over papers and no grace pass).', 'Pass rate calculation')}
          </div>
          <div class="kpi-value sage">${a.passRate.toFixed(1)}%</div>
          <div class="kpi-sub">${a.resultCounts.PASS} of ${a.classSize} PASS</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Top Score</div>
          <div class="kpi-value">${a.topScore?.totalMarks ?? 0}</div>
          <div class="kpi-sub">
            ${a.topScore ? avatarChip(a.topScore.name, a.topScore.photoDataUrl || photos.get(a.topScore.rollNo) || null, 'xs') : ''}
            <span>${esc(titleCase(a.topScore?.name || '—'))}</span>
          </div>
        </article>
        <article class="kpi-card ${a.attentionCount ? 'accent-terracotta' : ''}">
          <div class="kpi-label">Needs Attention</div>
          <div class="kpi-value terracotta">${a.attentionCount}</div>
          <div class="kpi-sub">${a.resultCounts.PCP} PCP · ${a.resultCounts.PWG} PWG</div>
        </article>
      </section>

      <!-- Main Chart Grid -->
      <section class="grid-2">
        <article class="surface" style="min-width:0;">
          <div class="section-head" style="align-items:center;flex-wrap:wrap;">
            <div>
              <span class="eyebrow">Mean marks out of 100</span>
              <h2>Subject-wise Class Average</h2>
            </div>
            <div class="segmented no-print" role="tablist" aria-label="Filter chart by semester">
              <button type="button" role="tab" class="seg-btn" data-chart-sem="ALL" aria-selected="true">All</button>
              <button type="button" role="tab" class="seg-btn" data-chart-sem="1" aria-selected="false">Sem 1</button>
              <button type="button" role="tab" class="seg-btn" data-chart-sem="2" aria-selected="false">Sem 2</button>
            </div>
          </div>
          <div id="analyticsBarHost" class="chart-stage"></div>
        </article>

        <article class="surface">
          <div class="section-head">
            <div>
              <span class="eyebrow">Standing status</span>
              <h2>Result Distribution</h2>
            </div>
          </div>
          <div id="analyticsDonutHost" class="chart-stage"></div>
        </article>
      </section>

      <!-- Top 3 Performers: Overall + Semester 1 + Semester 2 -->
      <section class="grid-3" aria-label="Top 3 performers">
        ${top3Card('Overall · Top 3', topOverall, (s) => `${Number(s.percentage || 0).toFixed(1)}% · ${Number(s.cgpa || 0).toFixed(2)} CGPA`)}
        ${top3Card('Semester 1 · Top 3', a.topS1, (s) => `${Number(s.sgpa || 0).toFixed(2)} SGPA`)}
        ${top3Card('Semester 2 · Top 3', a.topS2, (s) => `${Number(s.sgpa || 0).toFixed(2)} SGPA`)}
      </section>

      <!-- Balanced 2-Column Distribution Row -->
      <section class="grid-2-equal">
        <article class="surface">
          <div class="section-head" style="margin-bottom:0.4rem;">
            <div>
              <span class="eyebrow">Overall % bands</span>
              <h3 style="font-size:1.02rem;margin-top:0.1rem;">Score Distribution</h3>
            </div>
          </div>
          <div id="analyticsHistHost"></div>
        </article>

        <article class="surface" style="display:flex;flex-direction:column;">
          <div class="section-head" style="margin-bottom:0.4rem;">
            <div>
              <span class="eyebrow">Academic risk</span>
              <h3 style="font-size:1.02rem;margin-top:0.1rem;">Support Priority Breakdown</h3>
            </div>
          </div>
          <div class="risk-bars">
            <div class="risk-bar-item">
              <div class="risk-bar-head"><span><strong>High risk</strong> <span class="subtle">(PWG, 3+ COP, or under 60%)</span></span><b>${riskHigh} · ${((riskHigh / totalN) * 100).toFixed(0)}%</b></div>
              <div class="meter-track"><div class="meter-fill risk-bar-fill-rose" style="width:${(riskHigh / totalN) * 100}%"></div></div>
            </div>
            <div class="risk-bar-item">
              <div class="risk-bar-head"><span><strong>Medium risk</strong> <span class="subtle">(PCP or under 65%)</span></span><b>${riskMid} · ${((riskMid / totalN) * 100).toFixed(0)}%</b></div>
              <div class="meter-track"><div class="meter-fill risk-bar-fill-terracotta" style="width:${(riskMid / totalN) * 100}%"></div></div>
            </div>
            <div class="risk-bar-item">
              <div class="risk-bar-head"><span><strong>Low risk</strong> <span class="subtle">(PASS and 65%+)</span></span><b>${riskLow} · ${((riskLow / totalN) * 100).toFixed(0)}%</b></div>
              <div class="meter-track"><div class="meter-fill risk-bar-fill-sage" style="width:${(riskLow / totalN) * 100}%"></div></div>
            </div>
          </div>
        </article>
      </section>

      <!-- Subject Breakdown Tables -->
      <section class="surface">
        <div class="section-head">
          <div>
            <span class="eyebrow">Semester 1 average ${a.avgS1Marks.toFixed(1)} / 1000</span>
            <h2>Semester 1 Subject Breakdown</h2>
          </div>
        </div>
        <div class="table-wrap" role="region" aria-label="Semester 1 subject analytics" tabindex="0">
          <table class="data-table stack-mobile">
            <thead>
              <tr>
                <th scope="col">Subject</th>
                <th scope="col">Type</th>
                <th scope="col" class="num">Avg.</th>
                <th scope="col" class="num">Range</th>
                <th scope="col">Top 3 Scorers</th>
              </tr>
            </thead>
            <tbody>${subjectRows(a.sem1Subjects)}</tbody>
          </table>
        </div>
      </section>

      <section class="surface">
        <div class="section-head">
          <div>
            <span class="eyebrow">Semester 2 average ${a.avgS2Marks.toFixed(1)} / 1000</span>
            <h2>Semester 2 Subject Breakdown</h2>
          </div>
        </div>
        <div class="table-wrap" role="region" aria-label="Semester 2 subject analytics" tabindex="0">
          <table class="data-table stack-mobile">
            <thead>
              <tr>
                <th scope="col">Subject</th>
                <th scope="col">Type</th>
                <th scope="col" class="num">Avg.</th>
                <th scope="col" class="num">Range</th>
                <th scope="col">Top 3 Scorers</th>
              </tr>
            </thead>
            <tbody>${subjectRows(a.sem2Subjects)}</tbody>
          </table>
        </div>
      </section>
    </div>
  `;

  wireTooltips(container);

  const paintBars = () => {
    const items =
      semChartFilter === '1'
        ? a.sem1Subjects
        : semChartFilter === '2'
        ? a.sem2Subjects
        : [...a.sem1Subjects, ...a.sem2Subjects];
    renderSubjectBarChart(container.querySelector('#analyticsBarHost'), items);
  };

  paintBars();
  renderResultDonutChart(container.querySelector('#analyticsDonutHost'), a.resultCounts);
  renderScoreHistogram(container.querySelector('#analyticsHistHost'), a.histogram);

  container.querySelectorAll('[data-chart-sem]').forEach((btn) => {
    btn.addEventListener('click', () => {
      semChartFilter = btn.dataset.chartSem;
      container.querySelectorAll('[data-chart-sem]').forEach((b) =>
        b.setAttribute('aria-selected', String(b === btn))
      );
      paintBars();
    });
  });

  container.querySelectorAll('[data-open-syllabus]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.openSyllabus(btn.dataset.openSyllabus));
  });

  container.querySelector('#jumpAccountsBtn')?.addEventListener('click', () => ctx.navigate('accounts'));

  container.querySelector('#exportAnalyticsPdfBtn')?.addEventListener('click', () => {
    exportAnalyticsPdf(normalizedAnalytics);
    showToast('Class analytics PDF downloaded.');
  });

  container.querySelector('#exportAnalyticsBtn')?.addEventListener('click', () => {
    const rows = [
      ['Semester', 'Code', 'Subject', 'Type', 'Class Average', 'Min', 'Max', 'COP Count'],
      ...[...a.sem1Subjects, ...a.sem2Subjects].map((s) => [
        s.semester,
        s.code,
        s.name,
        s.type,
        s.average.toFixed(2),
        s.min,
        s.max,
        s.failCount,
      ]),
    ];
    exportCsv('cohort-subject-analytics.csv', rows);
    showToast('Subject analytics exported to CSV.');
  });
}
