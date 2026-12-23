import { makeInfoTip, wireTooltips } from '../a11y.js';
import { exportStudentReportPdf } from '../pdf.js';
import { ICONS, esc, resultPill, showToast, titleCase } from '../ui.js';

export function renderResultsView(container, ctx) {
  const detail = ctx.studentDetail;
  if (!detail) {
    container.innerHTML = `<div class="empty-state"><strong>No student selected</strong>Choose a student from the Directory to view semester marks.</div>`;
    return;
  }

  let activeSem = ctx.resultsSem || 1;
  let typeFilter = 'ALL';

  function draw() {
    const sem = detail.semesters.find((s) => s.semesterNumber === activeSem) || detail.semesters[0];
    if (!sem) {
      container.innerHTML = `<div class="empty-state"><strong>Results pending</strong>No semester marks recorded yet.</div>`;
      return;
    }

    const cohortRow = ctx.cohort.find((r) => r.rollNo === detail.rollNo);
    const semRank = sem.semesterNumber === 1 ? cohortRow?.rankS1 : cohortRow?.rankS2;
    const filtered = sem.subjects.filter((sub) => typeFilter === 'ALL' || sub.type === typeFilter);
    const hasAbsent = filtered.some((s) => s.isInternalAbsent || s.isExternalAbsent);
    const hasGrace = filtered.some((s) => s.isGracePass);
    const hasBackPaper = filtered.some((s) => s.backPaperMarks !== null);

    const rowsHtml = filtered
      .map((sub) => {
        const isAbs = sub.isInternalAbsent || sub.isExternalAbsent;
        const intText = sub.isInternalAbsent ? 'ABS' : sub.internal ?? '—';
        const extText = sub.isExternalAbsent ? 'ABS' : sub.external ?? '—';
        const totText = isAbs ? 'ABSENT' : sub.total ?? '—';
        const rowCls = sub.isCopFailed ? 'row-fail' : '';
        const gradeDisplay = sub.isQualifying ? '–' : esc(sub.grade || '—');
        const extraTag = sub.isGracePass
          ? ' <span class="pill pill-sand" style="font-size:0.65rem;">Grace</span>'
          : sub.isCopFailed
          ? ' <span class="pill pill-pwg" style="font-size:0.65rem;">COP</span>'
          : '';
        return `
          <tr class="${rowCls}">
            <td data-label="Code" class="cell-primary">
              <strong class="mono" style="font-size:0.8rem;">${esc(sub.code)}</strong>
              <span class="subtle" style="margin-left:0.4rem;font-size:0.72rem;">${sub.credits} cr</span>
            </td>
            <td data-label="Subject">
              <button type="button" class="syllabus-link" data-open-syllabus="${esc(sub.code)}">${esc(titleCase(sub.name))}</button>
              ${extraTag}
            </td>
            <td data-label="Type"><span class="pill pill-neutral">${esc(sub.type)}</span></td>
            <td data-label="Internal" class="num tabular">${intText}</td>
            <td data-label="External" class="num tabular">${extText}</td>
            ${hasBackPaper ? `<td data-label="Back Paper" class="num tabular">${sub.backPaperMarks ?? '—'}</td>` : ''}
            <td data-label="Total" class="num tabular"><strong>${totText}</strong></td>
            <td data-label="Grade" class="center"><strong>${gradeDisplay}</strong></td>
          </tr>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="view-stack view-enter">
        <div class="page-head">
          <div class="page-head-copy">
            <span class="eyebrow">${esc(titleCase(detail.name))} · Roll ${esc(detail.rollNo)}</span>
            <h1>Academic Results</h1>
            <p>Click any subject title to read its complete unit-wise syllabus.</p>
          </div>
          <div class="page-head-actions no-print">
            <button type="button" class="btn btn-secondary btn-sm" id="resultsPdfBtn">${ICONS.pdf} Export PDF</button>
            <div class="segmented" style="min-width:13.5rem;" role="tablist" aria-label="Choose semester">
              ${detail.semesters
                .map(
                  (s) =>
                    `<button type="button" role="tab" class="seg-btn" data-sem="${s.semesterNumber}" aria-selected="${s.semesterNumber === sem.semesterNumber}">Semester ${s.semesterNumber}</button>`
                )
                .join('')}
            </div>
          </div>
        </div>

        <section class="kpi-grid cols-5" aria-label="Semester ${sem.semesterNumber} summary">
          <article class="kpi-card accent-sage">
            <div class="kpi-label">Semester Rank</div>
            <div class="kpi-value sage">#${semRank ?? '—'}</div>
            <div class="kpi-sub">${esc(sem.parity)} semester</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-label">Marks</div>
            <div class="kpi-value">${sem.marksObtained ?? 0}</div>
            <div class="kpi-sub">of ${sem.maxMarks} total</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-label">SGPA</div>
            <div class="kpi-value">${Number(sem.sgpa || 0).toFixed(2)}</div>
            <div class="kpi-sub">Semester grade avg.</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-label">Percentage</div>
            <div class="kpi-value">${((sem.marksObtained || 0) / 10).toFixed(1)}%</div>
            <div class="kpi-sub">${sem.totalSubjects} subjects</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-label">Result</div>
            <div style="margin-top:0.35rem;">${resultPill(sem.resultStatus || detail.resultStatus)}</div>
            <div class="kpi-sub">${sem.declaredOn ? `Declared ${esc(sem.declaredOn)}` : 'Standing status'}</div>
          </article>
        </section>

        <section class="surface">
          <div class="section-head" style="align-items:center;flex-wrap:wrap;">
            <div>
              <h2>Semester ${sem.semesterNumber} Subject Marks</h2>
              <p>
                ${sem.theorySubjects} theory · ${sem.practicalSubjects} practical
                ${hasAbsent ? makeInfoTip('Subjects marked ABS in external exams count internal marks (25) toward the semester total in the source dataset.', 'Absent marks calculation') : ''}
                ${hasGrace ? makeInfoTip('Marked with Grace when passed with grace marks (future PDF format).', 'Grace marks note') : ''}
              </p>
            </div>
            <div class="chip-row no-print" style="margin-top:0;">
              ${['ALL', 'Theory', 'Practical']
                .map(
                  (t) =>
                    `<button type="button" class="chip-btn ${typeFilter === t ? 'active' : ''}" data-type-filter="${t}">${t === 'ALL' ? 'All' : t}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="table-wrap" role="region" aria-label="Semester ${sem.semesterNumber} marks table" tabindex="0">
            <table class="data-table stack-mobile">
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Subject</th>
                  <th scope="col">Type</th>
                  <th scope="col" class="num">Internal</th>
                  <th scope="col" class="num">External</th>
                  ${hasBackPaper ? '<th scope="col" class="num">Back Paper</th>' : ''}
                  <th scope="col" class="num">Total</th>
                  <th scope="col" class="center">Grade</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
          ${ctx.user.role === 'admin' ? `
            <div style="margin-top:0.85rem;display:flex;justify-content:flex-start;" class="no-print">
              <button type="button" class="btn btn-secondary btn-sm" id="backOverviewBtn">${ICONS.arrowLeft} Back to Student Overview</button>
            </div>
          ` : ''}
        </section>
      </div>
    `;

    wireTooltips(container);
    container.querySelectorAll('[data-sem]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSem = Number(btn.dataset.sem);
        ctx.resultsSem = activeSem;
        draw();
      });
    });
    container.querySelectorAll('[data-type-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        typeFilter = btn.dataset.typeFilter;
        draw();
      });
    });
    container.querySelectorAll('[data-open-syllabus]').forEach((btn) => {
      btn.addEventListener('click', () => ctx.openSyllabus(btn.dataset.openSyllabus));
    });
    container.querySelector('#backOverviewBtn')?.addEventListener('click', () => ctx.navigate('overview'));
    container.querySelector('#resultsPdfBtn')?.addEventListener('click', () => {
      exportStudentReportPdf(detail, cohortRow, ctx.cohort.length);
      showToast('PDF report downloaded.');
    });
  }

  draw();
}
