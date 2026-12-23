import { makeInfoTip, wireTooltips } from '../a11y.js';
import { API } from '../api.js';
import { CONFIG } from '../config.js';
import { exportStudentReportPdf } from '../pdf.js';
import { ICONS, compressAvatarFile, esc, initialsOf, showToast, titleCase } from '../ui.js';

export function renderOverviewView(container, ctx) {
  const detail = ctx.studentDetail;
  const isAdminDrill = ctx.user.role === 'admin';
  if (!detail) {
    container.innerHTML = `<div class="empty-state"><strong>No profile loaded</strong>Select a student from the Directory to inspect their overview.</div>`;
    return;
  }

  const cohortRow = ctx.cohort.find((r) => r.rollNo === detail.rollNo);
  const sem1 = detail.semesters.find((s) => s.semesterNumber === 1) || { marksObtained: 0, sgpa: 0 };
  const sem2 = detail.semesters.find((s) => s.semesterNumber === 2) || { marksObtained: 0, sgpa: 0 };
  const sgpa1 = Number(sem1.sgpa || 0);
  const sgpa2 = Number(sem2.sgpa || 0);
  const cgpa = (sgpa1 + sgpa2) / 2;
  const delta = sgpa2 - sgpa1;
  const pct = detail.percentage ?? (detail.totalMarks ? detail.totalMarks / 20 : 0);
  const rankOverall = cohortRow?.rank ?? '—';
  const rankS1 = cohortRow?.rankS1 ?? '—';
  const rankS2 = cohortRow?.rankS2 ?? '—';
  const risk = detail.risk || cohortRow?.risk || 'Low';
  const riskCls = risk === 'High' ? 'rose' : risk === 'Medium' ? 'terracotta' : 'sage';
  const resultChipCls =
    detail.resultStatus === 'PCP' ? 'warn' : detail.resultStatus === 'PWG' ? 'danger' : '';

  const specNames = (detail.specializations || []).map((sp) => `${titleCase(sp.name)} (${sp.code})`);
  const displayName = titleCase(detail.name);
  const avatarHtml = detail.photoDataUrl
    ? `<img src="${esc(detail.photoDataUrl)}" alt="${esc(displayName)} profile photo">`
    : esc(initialsOf(detail.name));

  const focusHtml = detail.focusAreas?.length
    ? detail.focusAreas
        .slice(0, 4)
        .map((x) => {
          const dotCls =
            x.priority === 'Critical' ? 'critical' : x.priority === 'High' ? 'high' : 'medium';
          return `
            <div class="insight-row">
              <div class="insight-main">
                <span class="priority-dot ${dotCls}" aria-hidden="true"></span>
                <div class="insight-text">
                  <b>${esc(titleCase(x.name))}</b>
                  <small>${esc(x.code)} · Sem ${x.semester} · ${esc(x.priority)} priority</small>
                </div>
              </div>
              <div class="insight-score">${x.total}<span>/100</span></div>
              <button type="button" class="btn btn-secondary btn-sm" data-open-syllabus="${esc(x.code)}">Syllabus</button>
            </div>
          `;
        })
        .join('')
    : `<div class="empty-state" style="padding:1.25rem;">All theory subjects are at 70 or above.</div>`;

  const strongHtml = detail.strongAreas?.length
    ? detail.strongAreas
        .slice(0, 4)
        .map(
          (x) => `
            <div class="insight-row">
              <div class="insight-main">
                <span class="priority-dot strong" aria-hidden="true"></span>
                <div class="insight-text">
                  <b>${esc(titleCase(x.name))}</b>
                  <small>${esc(x.code)} · Sem ${x.semester}</small>
                </div>
              </div>
              <div class="insight-score">${x.total}<span>/100</span></div>
              <button type="button" class="btn btn-ghost btn-sm" data-open-syllabus="${esc(x.code)}">View</button>
            </div>
          `
        )
        .join('')
    : `<div class="empty-state" style="padding:1.25rem;">No theory subject has reached 70+ yet.</div>`;

  const adminBackBar = isAdminDrill
    ? `
      <div class="context-bar no-print">
        <button type="button" class="btn btn-secondary btn-sm" id="backToDirectoryBtn">${ICONS.arrowLeft} Directory</button>
        <div style="display:flex;align-items:center;gap:0.45rem;">
          <button type="button" class="btn btn-secondary btn-sm" id="prevStudentBtn">← Prev</button>
          <span class="eyebrow tabular">Student ${(ctx.adminStudentIdx ?? 0) + 1} of ${ctx.cohort.length}</span>
          <button type="button" class="btn btn-secondary btn-sm" id="nextStudentBtn">Next →</button>
        </div>
      </div>
    `
    : '';

  const copNotice =
    detail.resultStatus === 'PCP' && detail.cop
      ? `<div class="auth-banner auth-banner-warn" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
           <span><strong>Carry Over Papers (COP):</strong> ${esc(detail.cop)}</span>
           <button type="button" class="btn btn-secondary btn-sm" data-nav="results">Inspect Marks</button>
         </div>`
      : '';

  container.innerHTML = `
    <div class="view-stack view-enter">
      ${adminBackBar}

      <section class="student-hero">
        <div class="hero-left">
          <div class="avatar-shell">${avatarHtml}</div>
          <div class="hero-meta">
            <div class="hero-eyebrow">${isAdminDrill ? 'Student Academic Record' : 'Welcome back'}</div>
            <h1>${esc(displayName)}</h1>
            <div class="hero-badges">
              <span class="hero-chip tabular">Roll ${esc(detail.rollNo)}</span>
              ${detail.enrollmentNo ? `<span class="hero-chip tabular">Enr. ${esc(detail.enrollmentNo)}</span>` : ''}
              <span class="hero-chip ${resultChipCls}">${esc(detail.resultStatus)}</span>
              ${specNames.length ? `<span class="hero-chip">${esc(specNames.join(' · '))}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="hero-actions no-print">
          <button type="button" class="hero-btn" id="uploadPhotoBtn">${ICONS.camera} Photo</button>
          ${detail.photoDataUrl ? `<button type="button" class="hero-btn" id="removePhotoBtn">Remove</button>` : ''}
          <button type="button" class="hero-btn" id="copySummaryBtn">${ICONS.copy} Summary</button>
          <button type="button" class="hero-btn" id="exportStudentPdfBtn">${ICONS.pdf} Export PDF</button>
        </div>
      </section>

      <!-- Above-the-fold Primary KPIs -->
      <section class="kpi-grid" aria-label="Key academic metrics">
        <article class="kpi-card accent-sage">
          <div class="kpi-label">
            CGPA
            ${makeInfoTip('Calculated as the equal-weight average of Semester 1 and Semester 2 SGPA.', 'How CGPA is calculated')}
          </div>
          <div class="kpi-value sage">${cgpa.toFixed(2)}</div>
          <div class="kpi-sub">After 2 semesters</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Overall Score</div>
          <div class="kpi-value">${pct.toFixed(1)}%</div>
          <div class="kpi-sub tabular">${detail.totalMarks ?? 0} / ${detail.maxMarks} marks</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Class Rank</div>
          <div class="kpi-value">#${rankOverall}</div>
          <div class="kpi-sub">of ${ctx.cohort.length} active students</div>
        </article>
        <article class="kpi-card ${risk === 'High' ? 'accent-terracotta' : ''}">
          <div class="kpi-label">
            Academic Risk
            ${makeInfoTip(
              [
                { label: 'High', text: 'PWG, 3+ carry-over papers, or under 60%.' },
                { label: 'Medium', text: 'PCP or under 65%.' },
                { label: 'Low', text: 'PASS and 65% or higher.' },
              ],
              'Academic risk criteria'
            )}
          </div>
          <div class="kpi-value ${riskCls}">${esc(risk)}</div>
          <div class="kpi-sub">
            Result: ${esc(detail.resultStatus)}
            ${makeInfoTip(
              [
                { label: 'PASS', text: 'Cleared all papers.' },
                { label: 'PCP', text: 'Promoted with Carry Over Paper(s).' },
                { label: 'PWG', text: 'Passed With Grace.' },
              ],
              'Result status definitions'
            )}
          </div>
        </article>
      </section>

      ${copNotice}

      <!-- Semester Trajectory Snapshot -->
      <section class="surface">
        <div class="section-head">
          <div>
            <span class="eyebrow">Academic snapshot</span>
            <h2>Semester 1 vs Semester 2</h2>
          </div>
          <span class="pill ${delta >= 0 ? 'pill-pass' : 'pill-pcp'} tabular">
            ${delta >= 0 ? '+' : ''}${delta.toFixed(2)} SGPA
          </span>
        </div>
        <div class="grid-2-equal">
          <div class="sem-card s1">
            <div class="sem-top">
              <div>
                <span class="eyebrow">Semester 1</span>
                <div style="font-size:0.9rem;font-weight:620;margin-top:0.15rem;" class="tabular">${sem1.marksObtained ?? 0} / 1000</div>
              </div>
              <strong>${((sem1.marksObtained || 0) / 10).toFixed(1)}%</strong>
            </div>
            <div class="meter-track"><div class="meter-fill" style="width:${Math.min(100, (sem1.marksObtained || 0) / 10)}%"></div></div>
            <div class="sem-foot">
              <span>SGPA <b>${sgpa1.toFixed(2)}</b></span>
              <span>Rank <b>#${rankS1}</b></span>
            </div>
          </div>
          <div class="sem-card s2">
            <div class="sem-top">
              <div>
                <span class="eyebrow">Semester 2</span>
                <div style="font-size:0.9rem;font-weight:620;margin-top:0.15rem;" class="tabular">${sem2.marksObtained ?? 0} / 1000</div>
              </div>
              <strong>${((sem2.marksObtained || 0) / 10).toFixed(1)}%</strong>
            </div>
            <div class="meter-track"><div class="meter-fill terracotta" style="width:${Math.min(100, (sem2.marksObtained || 0) / 10)}%"></div></div>
            <div class="sem-foot">
              <span>SGPA <b>${sgpa2.toFixed(2)}</b></span>
              <span>Rank <b>#${rankS2}</b></span>
            </div>
          </div>
        </div>
      </section>

      <!-- Focus & Strengths -->
      <section class="grid-2-equal">
        <div class="surface">
          <div class="section-head">
            <div>
              <span class="eyebrow">Priority focus</span>
              <h2>Improvement areas</h2>
            </div>
            <button type="button" class="btn btn-ghost btn-sm no-print" data-nav="results">All marks →</button>
          </div>
          <div class="insight-list">${focusHtml}</div>
        </div>
        <div class="surface">
          <div class="section-head">
            <div>
              <span class="eyebrow">Strengths</span>
              <h2>Top theory subjects</h2>
            </div>
            <button type="button" class="btn btn-ghost btn-sm no-print" data-nav="leaderboard">Leaderboard →</button>
          </div>
          <div class="insight-list">${strongHtml}</div>
          <p class="subtle" style="font-size:0.72rem;margin-top:0.75rem;">Practical &amp; qualifying subjects are excluded from theory rankings.</p>
        </div>
      </section>

      <!-- Interactive CGPA Target Planner -->
      <section class="surface" id="plannerHost" aria-label="Semester 3 and 4 CGPA target planner"></section>

      ${detail.moocs?.length ? `
        <section class="surface">
          <div class="section-head">
            <div>
              <span class="eyebrow">Certifications</span>
              <h2>MOOCs Completed</h2>
            </div>
          </div>
          <div class="insight-list">
            ${detail.moocs
              .map(
                (m) => `
                  <div class="insight-row">
                    <div class="insight-text"><b>${esc(m.course_title)}</b><small>${esc(m.provider || '')}</small></div>
                    <span class="pill pill-sage">${m.credits_earned ? `${m.credits_earned} cr` : 'Completed'}</span>
                  </div>
                `
              )
              .join('')}
          </div>
        </section>
      ` : ''}
    </div>
  `;

  initPlanner(container.querySelector('#plannerHost'), detail, sgpa1, sgpa2);
  wireTooltips(container);

  // Event bindings
  container.querySelectorAll('[data-open-syllabus]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.openSyllabus(btn.dataset.openSyllabus));
  });
  container.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.navigate(btn.dataset.nav));
  });
  container.querySelector('#backToDirectoryBtn')?.addEventListener('click', () => ctx.navigate('directory'));
  container.querySelector('#prevStudentBtn')?.addEventListener('click', () => ctx.stepAdminStudent(-1));
  container.querySelector('#nextStudentBtn')?.addEventListener('click', () => ctx.stepAdminStudent(1));

  container.querySelector('#exportStudentPdfBtn')?.addEventListener('click', () => {
    exportStudentReportPdf(detail, cohortRow, ctx.cohort.length);
    showToast('PDF report downloaded.');
  });

  container.querySelector('#copySummaryBtn')?.addEventListener('click', () => {
    const weak = (detail.focusAreas || []).slice(0, 3);
    const text = [
      `${displayName} (Roll ${detail.rollNo})`,
      `Result: ${detail.resultStatus}${detail.cop ? ` (${detail.cop})` : ''}`,
      `Overall: ${detail.totalMarks}/2000 (${pct.toFixed(1)}%) · CGPA: ${cgpa.toFixed(2)}`,
      `Class Rank: #${rankOverall} of ${ctx.cohort.length} · Risk: ${risk}`,
      `Sem 1: ${sem1.marksObtained}/1000 (${sgpa1.toFixed(2)} SGPA) | Sem 2: ${sem2.marksObtained}/1000 (${sgpa2.toFixed(2)} SGPA)`,
      weak.length ? `Priority areas: ${weak.map((x) => `${titleCase(x.name)} ${x.total}/100`).join(', ')}` : 'All theory subjects at 70+.',
    ].join('\n');
    navigator.clipboard
      ?.writeText(text)
      .then(() => showToast('Academic summary copied to clipboard.'))
      .catch(() => showToast('Clipboard permission denied.'));
  });

  container.querySelector('#uploadPhotoBtn')?.addEventListener('click', () => {
    const input = document.getElementById('photoFileInput');
    if (!input) return;
    input.value = '';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const compressed = await compressAvatarFile(file, 192);
        if (isAdminDrill) {
          await API.updateStudentPhoto(detail.rollNo, compressed);
        } else {
          await API.updateMyPhoto(compressed);
        }
        detail.photoDataUrl = compressed;
        ctx.syncStudentPhoto?.(detail.rollNo, compressed);
        showToast('Profile photo updated for everyone.');
        renderOverviewView(container, ctx);
      } catch (err) {
        showToast(err.message || 'Could not upload photo.');
      }
    };
    input.click();
  });

  container.querySelector('#removePhotoBtn')?.addEventListener('click', async () => {
    try {
      if (isAdminDrill) {
        await API.updateStudentPhoto(detail.rollNo, null);
      } else {
        await API.deleteMyPhoto();
      }
      detail.photoDataUrl = null;
      ctx.syncStudentPhoto?.(detail.rollNo, null);
      showToast('Profile photo removed.');
      renderOverviewView(container, ctx);
    } catch (err) {
      showToast(err.message || 'Could not remove photo.');
    }
  });
}

function initPlanner(root, detail, sgpa1, sgpa2) {
  if (!root) return;
  const base = sgpa1 + sgpa2;
  const cur = base / 2;
  const maxAll = (base + 20) / 4;
  const MIN = 5;
  const MAX = 9.05;
  const CAP = 10;
  const TOP_LO = 8.8;
  const storageKey = `${CONFIG.TARGET_CGPA_PREFIX}${detail.rollNo}`;

  let saved = NaN;
  try {
    saved = parseFloat(localStorage.getItem(storageKey));
  } catch {
    /* ignore */
  }
  let target = Number.isFinite(saved) && saved >= MIN && saved <= MAX
    ? saved
    : Math.min(MAX, Math.max(MIN, (Math.floor(cur * 2) + 1) / 2));
  let sem3 = null;

  const pctPos = (v) => (v - MIN) / (MAX - MIN);

  root.innerHTML = `
    <div class="view-stack" style="gap:1rem;">
      <div class="planner-head">
        <div>
          <span class="eyebrow">
            Target planner
            ${makeInfoTip('Assumes equal weight across all 4 semesters: Final CGPA = (Sem 1 + Sem 2 + Sem 3 + Sem 4) ÷ 4.', 'Target planner formula')}
          </span>
          <h2>Semester 3 &amp; 4 required SGPA</h2>
        </div>
        <div class="planner-target-readout">
          <strong id="tpVal">${target.toFixed(2)}</strong>
          <small>Target CGPA</small>
        </div>
      </div>

      <div>
        <label for="tpTarget" class="eyebrow" style="display:block;margin-bottom:0.35rem;">Desired CGPA after Semester 4</label>
        <div class="slider-wrap">
          <input type="range" class="cohort-range" id="tpTarget" min="${MIN}" max="${MAX}" step="0.05" value="${target}">
          <span class="slider-band" aria-hidden="true" style="left:calc(10px + (100% - 20px) * ${pctPos(TOP_LO).toFixed(4)});right:0;"></span>
        </div>
        <div class="slider-scale">
          <span>${MIN.toFixed(1)}</span>
          <span>Current: <b>${cur.toFixed(2)} CGPA</b></span>
          <span class="pill pill-pcp" style="font-size:0.68rem;">Topper band 8.80–9.05</span>
        </div>
        <div class="chip-row" id="tpChips">
          ${[7, 7.5, 8, 8.5, 9].map((v) => `<button type="button" class="chip-btn" data-v="${v}">${v.toFixed(1)}</button>`).join('')}
        </div>
      </div>

      <div class="planner-verdict" id="tpVerdict" aria-live="polite"></div>

      <div class="planner-split-grid">
        <div class="sem-card s1">
          <div class="sem-top">
            <div><span class="eyebrow">Semester 3</span><div class="muted" style="font-size:0.78rem;">SGPA needed</div></div>
            <strong id="tpS3">—</strong>
          </div>
          <div class="meter-track"><div class="meter-fill" id="tpBar3" style="width:0%"></div></div>
          <div class="sem-foot" id="tpDelta3"></div>
        </div>
        <div class="sem-card s2">
          <div class="sem-top">
            <div><span class="eyebrow">Semester 4</span><div class="muted" style="font-size:0.78rem;">SGPA needed</div></div>
            <strong id="tpS4">—</strong>
          </div>
          <div class="meter-track"><div class="meter-fill terracotta" id="tpBar4" style="width:0%"></div></div>
          <div class="sem-foot" id="tpDelta4"></div>
        </div>
      </div>

      <div class="planner-balance">
        <label for="tpBal" class="eyebrow" style="display:block;margin-bottom:0.35rem;">Balance effort between Semester 3 &amp; 4</label>
        <input type="range" class="cohort-range" id="tpBal" step="any">
        <div class="slider-scale">
          <span>← Focus Sem 4</span>
          <span>Even split</span>
          <span>Focus Sem 3 →</span>
        </div>
      </div>
    </div>
  `;

  const tIn = root.querySelector('#tpTarget');
  const bIn = root.querySelector('#tpBal');
  const valEl = root.querySelector('#tpVal');
  const s3El = root.querySelector('#tpS3');
  const s4El = root.querySelector('#tpS4');
  const bar3 = root.querySelector('#tpBar3');
  const bar4 = root.querySelector('#tpBar4');
  const d3El = root.querySelector('#tpDelta3');
  const d4El = root.querySelector('#tpDelta4');
  const verdictEl = root.querySelector('#tpVerdict');
  const chips = root.querySelectorAll('.chip-btn');

  const fillRange = (el) => {
    const mn = Number(el.min);
    const mx = Number(el.max);
    const pct = mx > mn ? ((Number(el.value) - mn) / (mx - mn)) * 100 : 0;
    el.style.setProperty('--p', `${pct}%`);
  };

  const paint = () => {
    target = Math.round(target * 100) / 100;
    const R = (target * 4 - base) / 2;
    let mode = 'ok';
    let lo = 0;
    let hi = 0;
    let v3 = 0;
    let v4 = 0;

    if (R <= 0) {
      mode = 'secured';
    } else if (R > CAP) {
      mode = 'impossible';
    } else {
      lo = Math.max(0, 2 * R - CAP);
      hi = Math.min(CAP, 2 * R);
      if (sem3 === null || sem3 < lo || sem3 > hi) sem3 = Math.min(Math.max(R, lo), hi);
      v3 = sem3;
      v4 = 2 * R - v3;
    }

    tIn.value = target;
    fillRange(tIn);
    valEl.textContent = target.toFixed(2);
    chips.forEach((c) => c.classList.toggle('active', Math.abs(Number(c.dataset.v) - target) < 0.001));

    if (mode === 'ok' && hi - lo > 0.005) {
      bIn.disabled = false;
      bIn.min = lo;
      bIn.max = hi;
      bIn.value = v3;
    } else {
      bIn.disabled = true;
      bIn.min = 0;
      bIn.max = 1;
      bIn.value = 0.5;
    }
    fillRange(bIn);

    s3El.textContent = mode === 'ok' ? v3.toFixed(2) : '—';
    s4El.textContent = mode === 'ok' ? v4.toFixed(2) : '—';
    bar3.style.width = `${mode === 'ok' ? Math.min(100, v3 * 10) : 0}%`;
    bar4.style.width = `${mode === 'ok' ? Math.min(100, v4 * 10) : 0}%`;

    const fmtDelta = (v) => {
      const diff = v - sgpa2;
      return `<span><b>${diff >= 0 ? '+' : ''}${diff.toFixed(2)}</b> vs Sem 2 (${sgpa2.toFixed(2)})</span>`;
    };
    d3El.innerHTML = mode === 'secured' ? '<span>Already secured</span>' : mode === 'impossible' ? '<span>Unreachable</span>' : fmtDelta(v3);
    d4El.innerHTML = mode === 'secured' ? '<span>Already secured</span>' : mode === 'impossible' ? '<span>Unreachable</span>' : fmtDelta(v4);

    let pillCls = 'pill-pass';
    let tag = 'On track';
    let msg = '';
    if (mode === 'secured') {
      tag = 'Secured';
      msg = `Your current record already secures a CGPA of <b>${target.toFixed(2)}</b>.`;
    } else if (mode === 'impossible') {
      pillCls = 'pill-pwg';
      tag = 'Out of range';
      msg = `Even 10.00 SGPA in both semesters caps final CGPA at <b>${maxAll.toFixed(2)}</b>.`;
    } else {
      const diff = R - cur;
      if (diff <= 0) {
        pillCls = 'pill-pass';
        tag = 'On track';
      } else if (diff <= 0.5) {
        pillCls = 'pill-sage';
        tag = 'Achievable';
      } else if (diff <= 1.0) {
        pillCls = 'pill-pcp';
        tag = 'Stretch';
      } else {
        pillCls = 'pill-pwg';
        tag = 'Demanding';
      }
      msg = `To graduate at <b>${target.toFixed(2)} CGPA</b>, average <b>${R.toFixed(2)} SGPA</b> across Semesters 3 &amp; 4 (${Math.abs(diff).toFixed(2)} ${diff <= 0 ? 'below' : 'above'} current CGPA). Max possible: ${maxAll.toFixed(2)}.`;
    }
    verdictEl.innerHTML = `<span class="pill ${pillCls}">${tag}</span><span>${msg}</span>`;

    try {
      localStorage.setItem(storageKey, String(target));
    } catch {
      /* ignore */
    }
  };

  chips.forEach((c) => {
    c.addEventListener('click', () => {
      target = Number(c.dataset.v);
      sem3 = null;
      paint();
    });
  });
  tIn.addEventListener('input', () => {
    target = parseFloat(tIn.value);
    sem3 = null;
    paint();
  });
  bIn.addEventListener('input', () => {
    sem3 = parseFloat(bIn.value);
    paint();
  });
  paint();
}
