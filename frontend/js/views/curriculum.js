import { avatarChip, esc, initialsOf, titleCase } from '../ui.js';

export function renderCurriculumView(container, ctx) {
  const specs = ctx.specializations || [];
  const subjects = ctx.subjects || [];
  const cohort = ctx.cohort || [];
  const isStudent = ctx.user.role === 'student';
  const mySpecs = isStudent
    ? (ctx.studentDetail?.specializations || []).map((x) => x.code)
    : [];

  // Students strictly see ONLY their assigned specialization tracks (never All Tracks)
  const visibleSpecs = isStudent
    ? specs.filter((sp) => mySpecs.includes(sp.code))
    : specs;

  const sem3Core = subjects.filter((s) => s.semester === 3 && s.isCompulsory);
  const sem4Core = subjects.filter((s) => s.semester === 4 && s.isCompulsory);

  const specCards = visibleSpecs
    .map((sp) => {
      const assigned = cohort.filter((st) => (st.specs || []).includes(sp.code));
      const isMine = mySpecs.includes(sp.code);
      return `
        <article class="spec-card" style="${isMine ? 'border-top-color:#465E4A;' : ''}">
          <div class="spec-card-head">
            <span class="pill ${isMine ? 'pill-pass' : 'pill-sage'}">${esc(sp.code)}${isMine ? ' · Assigned' : ''}</span>
            <span class="subtle tabular" style="font-size:0.74rem;font-weight:600;">${assigned.length} student${assigned.length === 1 ? '' : 's'}</span>
          </div>
          <h3 style="font-size:1.05rem;">${esc(titleCase(sp.name))}</h3>
          <div class="spec-faculty-box">
            <div class="spec-faculty-initials">${esc(initialsOf(sp.facultyName || 'Faculty'))}</div>
            <div>
              <div class="eyebrow">Faculty expert</div>
              <strong style="font-size:0.86rem;color:var(--sage-ink);">${esc(sp.facultyName || 'Not assigned')}</strong>
            </div>
          </div>
          ${assigned.length
            ? `<div class="spec-student-chips">${assigned
                .map(
                  (st) =>
                    `<span class="spec-student-chip">${avatarChip(st.name, st.photoDataUrl, 'xs')}${esc(titleCase(st.name))}</span>`
                )
                .join('')}</div>`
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
              <strong><span class="mono" style="font-size:0.8rem;">${esc(sub.code)}</span> · ${esc(titleCase(sub.name))}</strong>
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
                <strong style="font-size:0.9rem;">${esc(titleCase(sp.name))}</strong>
                <span class="pill pill-sage" style="margin-left:0.4rem;font-size:0.66rem;">${esc(sp.code)}</span>
              </div>
              <span class="subtle" style="font-size:0.75rem;">Expert: ${esc(sp.facultyName || '—')}</span>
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
        ${blocks || `<div class="empty-state">No specialization electives assigned yet.</div>`}
      </section>
    `;
  };

  container.innerHTML = `
    <div class="view-stack view-enter">
      <div class="page-head">
        <div class="page-head-copy">
          <span class="eyebrow">${isStudent ? 'Your academic tracks' : 'Academic structure'}</span>
          <h1>${isStudent ? 'My Specialization & Syllabus' : 'Curriculum & Faculty'}</h1>
          <p>${isStudent
            ? 'Your assigned dual specializations, faculty experts, compulsory core papers, and complete syllabi.'
            : 'Explore all dual specializations, assigned faculty experts, compulsory core papers, and full syllabi.'}</p>
        </div>
      </div>

      <section>
        <div class="section-head">
          <div>
            <span class="eyebrow">Faculty directory</span>
            <h2>${isStudent ? 'My Track Faculty Experts' : 'Specialization Experts'}</h2>
          </div>
        </div>
        ${specCards
          ? `<div class="${isStudent ? 'grid-2-equal' : 'grid-3'}">${specCards}</div>`
          : `<div class="empty-state">No specialization assigned to your profile yet.</div>`}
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
}
