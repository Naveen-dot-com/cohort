import { esc, initialsOf } from '../ui.js';

export function renderCurriculumView(container, ctx) {
  const specs = ctx.specializations || [];
  const subjects = ctx.subjects || [];
  const cohort = ctx.cohort || [];
  const isStudent = ctx.user.role === 'student';
  const mySpecs = isStudent
    ? (ctx.studentDetail?.specializations || []).map((x) => x.code)
    : [];

  let scopeMode = isStudent ? 'mine' : 'all';

  function renderSub() {
    const visibleSpecs =
      scopeMode === 'mine' && mySpecs.length
        ? specs.filter((sp) => mySpecs.includes(sp.code))
        : specs;

    const sem3Core = subjects.filter((s) => s.semester === 3 && s.isCompulsory);
    const sem4Core = subjects.filter((s) => s.semester === 4 && s.isCompulsory);

    const specCards = specs
      .map((sp) => {
        const assigned = cohort.filter((st) => (st.specs || []).includes(sp.code));
        const isMine = mySpecs.includes(sp.code);
        return `
          <article class="spec-card" style="${isMine ? 'border-top-color:#465E4A;' : ''}">
            <div class="spec-card-head">
              <span class="pill ${isMine ? 'pill-pass' : 'pill-sage'}">${esc(sp.code)}${isMine ? ' · Assigned' : ''}</span>
              <span class="subtle tabular" style="font-size:0.74rem;font-weight:600;">${assigned.length} student${assigned.length === 1 ? '' : 's'}</span>
            </div>
            <h3 style="font-size:1.06rem;">${esc(sp.name)}</h3>
            <div class="spec-faculty-box">
              <div class="spec-faculty-initials">${esc(initialsOf(sp.facultyName || 'Faculty'))}</div>
              <div>
                <div class="eyebrow">Faculty expert</div>
                <strong style="font-size:0.86rem;color:var(--sage-ink);">${esc(sp.facultyName || 'Not assigned')}</strong>
              </div>
            </div>
            ${assigned.length
              ? `<div class="spec-student-chips">${assigned.map((st) => `<span class="spec-student-chip">${esc(st.name)}</span>`).join('')}</div>`
              : `<p class="subtle" style="font-size:0.78rem;">No students assigned yet.</p>`}
          </article>
        `;
      })
      .join('');

    const coreList = (list) =>
      list
        .map(
          (sub) => `
            <div class="subject-row">
              <div class="subject-row-main">
                <strong>${esc(sub.code)} · ${esc(sub.name)}</strong>
                <small>${sub.credits} credits · ${esc(sub.type)}</small>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-open-syllabus="${esc(sub.code)}">Syllabus</button>
            </div>
          `
        )
        .join('');

    const electiveSemesterBlock = (semNum) => {
      const blocks = visibleSpecs
        .map((sp) => {
          const electives = subjects.filter((s) => s.semester === semNum && s.specCode === sp.code);
          if (!electives.length) return '';
          return `
            <div class="surface-sunken" style="padding:0.9rem 1rem;margin-top:0.75rem;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.4rem;margin-bottom:0.6rem;">
                <div>
                  <strong style="font-size:0.88rem;">${esc(sp.name)}</strong>
                  <span class="pill pill-sage" style="margin-left:0.4rem;font-size:0.66rem;">${esc(sp.code)}</span>
                </div>
                <span class="subtle" style="font-size:0.74rem;">Expert: ${esc(sp.facultyName || '—')}</span>
              </div>
              ${coreList(electives)}
            </div>
          `;
        })
        .filter(Boolean)
        .join('');

      return `
        <section class="surface">
          <div class="section-head">
            <div>
              <span class="eyebrow">Academic term</span>
              <h2>Semester ${semNum} Specialization Electives</h2>
            </div>
          </div>
          ${blocks || `<div class="empty-state">No specialization electives in this filter.</div>`}
        </section>
      `;
    };

    container.innerHTML = `
      <div class="view-stack view-enter">
        <div class="page-head">
          <div class="page-head-copy">
            <span class="eyebrow">Academic structure</span>
            <h1>Curriculum &amp; Faculty</h1>
            <p>Explore dual specializations, assigned faculty experts, compulsory core papers, and full syllabi.</p>
          </div>
          ${isStudent && mySpecs.length ? `
            <div class="segmented no-print" role="tablist" aria-label="Syllabus filter">
              <button type="button" role="tab" class="seg-btn" data-scope="mine" aria-selected="${scopeMode === 'mine'}">My Tracks</button>
              <button type="button" role="tab" class="seg-btn" data-scope="all" aria-selected="${scopeMode === 'all'}">All Tracks</button>
            </div>
          ` : ''}
        </div>

        <section>
          <div class="section-head">
            <div>
              <span class="eyebrow">Faculty directory</span>
              <h2>Specialization Experts</h2>
            </div>
          </div>
          <div class="grid-3">${specCards}</div>
        </section>

        <section class="grid-2-equal">
          <div class="surface">
            <div class="section-head">
              <div>
                <span class="eyebrow">Compulsory for all</span>
                <h2>Semester 3 Core</h2>
              </div>
              <span class="pill pill-sage">Core</span>
            </div>
            ${coreList(sem3Core)}
          </div>
          <div class="surface">
            <div class="section-head">
              <div>
                <span class="eyebrow">Compulsory for all</span>
                <h2>Semester 4 Core</h2>
              </div>
              <span class="pill pill-sage">Core</span>
            </div>
            ${coreList(sem4Core)}
          </div>
        </section>

        ${electiveSemesterBlock(3)}
        ${electiveSemesterBlock(4)}
      </div>
    `;

    container.querySelectorAll('[data-open-syllabus]').forEach((btn) => {
      btn.addEventListener('click', () => ctx.openSyllabus(btn.dataset.openSyllabus));
    });
    container.querySelectorAll('[data-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        scopeMode = btn.dataset.scope;
        renderSub();
      });
    });
  }

  renderSub();
}
