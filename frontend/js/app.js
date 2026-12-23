/**
 * Cohort — Main Application Controller
 * Manages session lifecycle, RBAC routing, native dialogs, Cmd+K switcher & PWA SW.
 */
import { initA11yPolyfills } from './a11y.js';
import { API, getToken, setToken, setUnauthorizedHandler } from './api.js';
import { ICONS, esc, initialsOf, showToast, titleCase } from './ui.js';
import { renderAdminAccountsView, renderAdminDirectoryView } from './views/admin.js';
import { renderAnalyticsView } from './views/analytics.js';
import { renderAuthScreen } from './views/auth.js';
import { renderCompareView } from './views/compare.js';
import { renderCurriculumView } from './views/curriculum.js';
import { renderLeaderboardView } from './views/leaderboard.js';
import { renderOverviewView } from './views/overview.js';
import { renderResultsView } from './views/results.js';

const NAV_BY_ROLE = {
  student: [
    { id: 'overview', label: 'Overview', icon: ICONS.overview },
    { id: 'results', label: 'Results', icon: ICONS.results },
    { id: 'leaderboard', label: 'Rankings', icon: ICONS.leaderboard },
    { id: 'compare', label: 'Compare', icon: ICONS.compare },
    { id: 'curriculum', label: 'Curriculum', icon: ICONS.curriculum },
  ],
  faculty: [
    { id: 'analytics', label: 'Analytics', icon: ICONS.analytics },
    { id: 'leaderboard', label: 'Rankings', icon: ICONS.leaderboard },
    { id: 'compare', label: 'Compare', icon: ICONS.compare },
    { id: 'curriculum', label: 'Curriculum', icon: ICONS.curriculum },
  ],
  admin: [
    { id: 'analytics', label: 'Analytics', icon: ICONS.analytics },
    { id: 'directory', label: 'Directory', icon: ICONS.directory },
    { id: 'leaderboard', label: 'Rankings', icon: ICONS.leaderboard },
    { id: 'compare', label: 'Compare', icon: ICONS.compare },
    { id: 'curriculum', label: 'Curriculum', icon: ICONS.curriculum },
    { id: 'accounts', label: 'Accounts', icon: ICONS.accounts },
  ],
};

const authRoot = document.getElementById('authRoot');
const appShell = document.getElementById('appShell');
const appMain = document.getElementById('appMain');
const desktopNavList = document.getElementById('desktopNavList');
const mobileDock = document.getElementById('mobileDock');
const syllabusDialog = document.getElementById('syllabusDialog');

const state = {
  user: null,
  cohort: [],
  cancelledProfiles: [],
  specializations: [],
  subjects: [],
  analytics: null,
  accountStats: null,
  studentDetail: null,
  adminStudentIdx: 0,
  activeView: null,
  resultsSem: 1,
  compareRolls: [],
};

function showAuth() {
  appShell.hidden = true;
  authRoot.hidden = false;
  state.user = null;
  state.studentDetail = null;
  state.activeView = null;
  renderAuthScreen(authRoot, async (res) => {
    setToken(res.token);
    await enterPortal();
  });
}

function updateHeaderAvatar() {
  const dot = document.getElementById('userAvatarDot');
  if (!dot || !state.user) return;
  const photo = state.user.role === 'student' ? state.studentDetail?.photoDataUrl : null;
  if (photo) {
    dot.innerHTML = `<img src="${esc(photo)}" alt="${esc(titleCase(state.user.displayName))}">`;
  } else {
    dot.textContent = initialsOf(state.user.displayName);
  }
}

function syncStudentPhoto(rollNo, photoDataUrl) {
  const row = state.cohort.find((s) => s.rollNo === rollNo);
  if (row) row.photoDataUrl = photoDataUrl || null;
  if (state.analytics?.topScore?.rollNo === rollNo) {
    state.analytics.topScore.photoDataUrl = photoDataUrl || null;
  }
  for (const key of ['topOverall', 'topS1', 'topS2']) {
    const arr = state.analytics?.[key];
    if (Array.isArray(arr)) {
      const hit = arr.find((x) => x.rollNo === rollNo);
      if (hit) hit.photoDataUrl = photoDataUrl || null;
    }
  }
  if (state.studentDetail?.rollNo === rollNo) {
    state.studentDetail.photoDataUrl = photoDataUrl || null;
  }
  updateHeaderAvatar();
}

async function enterPortal() {
  authRoot.hidden = true;
  authRoot.innerHTML = '';
  appShell.hidden = false;
  appMain.innerHTML = `<div class="view-stack"><div class="skeleton" style="min-height:8rem;"></div><div class="kpi-grid"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></div>`;

  try {
    const data = await API.bootstrap();
    state.user = data.user;
    state.cohort = data.cohort || [];
    state.cancelledProfiles = data.cancelledProfiles || [];
    state.specializations = data.specializations || [];
    state.subjects = data.subjects || [];
    state.analytics = data.analytics || null;
    state.accountStats = data.accountStats || null;
    state.studentDetail = data.myDetail || null;
    state.compareRolls = [];
    state.resultsSem = 1;

    updateHeaderAvatar();
    document.getElementById('userPillName').textContent = titleCase(state.user.displayName);
    document.getElementById('userPillRole').textContent = state.user.role;

    const defaultView = state.user.role === 'student' ? 'overview' : 'analytics';
    renderNavigation(defaultView);
    navigate(defaultView);
  } catch (err) {
    if (err.status === 401) {
      setToken('');
      showAuth();
      return;
    }
    appMain.innerHTML = `
      <div class="empty-state">
        <strong>Could not load Cohort</strong>
        <p style="margin:0.4rem 0 1rem;">${esc(err.message)}</p>
        <button type="button" class="btn btn-primary btn-sm" id="retryBootBtn">Retry</button>
        <button type="button" class="btn btn-secondary btn-sm" id="signOutBootBtn" style="margin-left:0.4rem;">Sign out</button>
      </div>
    `;
    document.getElementById('retryBootBtn')?.addEventListener('click', enterPortal);
    document.getElementById('signOutBootBtn')?.addEventListener('click', logout);
  }
}

function renderNavigation(activeId) {
  const items = NAV_BY_ROLE[state.user?.role] || [];
  const navHighlight = activeId === 'overview' || activeId === 'results' ? (state.user.role === 'admin' ? 'directory' : activeId) : activeId;

  desktopNavList.innerHTML = items
    .map(
      (item) => `
        <li class="${item.id === navHighlight ? 'is-active' : ''}" role="presentation">
          <button type="button" role="tab" class="nav-tab-btn" data-view="${item.id}" aria-selected="${item.id === navHighlight}">
            ${item.icon}<span>${esc(item.label)}</span>
          </button>
        </li>
      `
    )
    .join('');

  mobileDock.innerHTML = items
    .map(
      (item) => `
        <button type="button" class="dock-btn" data-view="${item.id}" aria-selected="${item.id === navHighlight}">
          ${item.icon}<span>${esc(item.label)}</span>
        </button>
      `
    )
    .join('');

  const bindNav = (root) => {
    root.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.dataset.view));
    });
  };
  bindNav(desktopNavList);
  bindNav(mobileDock);
}

async function openAdminStudent(rollNo) {
  if (state.user?.role !== 'admin') return;
  const foundIdx = state.cohort.findIndex((s) => s.rollNo === rollNo);
  if (foundIdx >= 0) state.adminStudentIdx = foundIdx;

  appMain.innerHTML = `<div class="view-stack"><div class="skeleton" style="min-height:9rem;"></div><div class="kpi-grid"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></div>`;
  try {
    state.studentDetail = await API.studentDetail(rollNo);
    navigate('overview');
  } catch (err) {
    showToast(err.message || 'Could not load student record.');
    navigate('directory');
  }
}

async function stepAdminStudent(delta) {
  if (state.user?.role !== 'admin' || !state.cohort.length) return;
  const nextIdx = (state.adminStudentIdx + delta + state.cohort.length) % state.cohort.length;
  await openAdminStudent(state.cohort[nextIdx].rollNo);
}

async function openSyllabus(code) {
  document.getElementById('syllabusDialogCode').textContent = code;
  document.getElementById('syllabusDialogTitle').textContent = 'Loading syllabus…';
  document.getElementById('syllabusDialogMeta').textContent = '';
  document.getElementById('syllabusDialogBody').innerHTML = `<div class="skeleton" style="min-height:12rem;"></div>`;
  if (!syllabusDialog.open) syllabusDialog.showModal();

  try {
    const data = await API.syllabus(code);
    document.getElementById('syllabusDialogCode').textContent = data.code;
    document.getElementById('syllabusDialogTitle').textContent = data.syllabusTitle || data.name;
    const metaParts = [`Semester ${data.semester}`, `${data.credits} credits`, data.type];
    if (data.specialization) metaParts.push(`${data.specialization.name} (${data.specialization.code})`);
    document.getElementById('syllabusDialogMeta').textContent = metaParts.join(' · ');

    const body = document.getElementById('syllabusDialogBody');
    if (!data.units?.length) {
      body.innerHTML = `<div class="empty-state"><strong>Syllabus not published</strong>No unit-wise syllabus is attached to this subject yet.</div>`;
    } else {
      body.innerHTML = data.units
        .map(
          (u) => `
            <article class="unit-card">
              <div class="unit-card-head">${esc(u.heading)}</div>
              <div class="unit-card-body">${esc(u.content)}</div>
            </article>
          `
        )
        .join('');
    }
  } catch (err) {
    document.getElementById('syllabusDialogTitle').textContent = 'Unavailable';
    document.getElementById('syllabusDialogBody').innerHTML = `<div class="empty-state">${esc(err.message)}</div>`;
  }
}

function makeCtx() {
  return {
    user: state.user,
    cohort: state.cohort,
    cancelledProfiles: state.cancelledProfiles,
    specializations: state.specializations,
    subjects: state.subjects,
    analytics: state.analytics,
    accountStats: state.accountStats,
    studentDetail: state.studentDetail,
    adminStudentIdx: state.adminStudentIdx,
    resultsSem: state.resultsSem,
    compareRolls: state.compareRolls,
    navigate,
    openSyllabus,
    openAdminStudent,
    stepAdminStudent,
    syncStudentPhoto,
  };
}

function navigate(viewId) {
  const role = state.user?.role;
  const allowed = (NAV_BY_ROLE[role] || []).map((x) => x.id);
  const adminDrillAllowed = role === 'admin' && (viewId === 'overview' || viewId === 'results');

  if (!allowed.includes(viewId) && !adminDrillAllowed) {
    viewId = role === 'student' ? 'overview' : 'analytics';
  }

  state.activeView = viewId;
  renderNavigation(viewId);
  const ctx = makeCtx();

  switch (viewId) {
    case 'overview':
      renderOverviewView(appMain, ctx);
      break;
    case 'results':
      renderResultsView(appMain, ctx);
      break;
    case 'leaderboard':
      renderLeaderboardView(appMain, ctx);
      break;
    case 'compare':
      renderCompareView(appMain, ctx);
      break;
    case 'curriculum':
      renderCurriculumView(appMain, ctx);
      break;
    case 'analytics':
      renderAnalyticsView(appMain, ctx);
      break;
    case 'directory':
      renderAdminDirectoryView(appMain, ctx);
      break;
    case 'accounts':
      renderAdminAccountsView(appMain, ctx);
      break;
    default:
      renderAnalyticsView(appMain, ctx);
  }

  window.scrollTo({ top: 0, behavior: 'auto' });
}

async function logout() {
  try {
    await API.logout();
  } catch {
    /* ignore */
  }
  setToken('');
  showAuth();
  showToast('Signed out of Cohort.');
}

// Global event wiring
document.getElementById('logoutBtn')?.addEventListener('click', logout);
document.getElementById('syllabusDialogClose')?.addEventListener('click', () => syllabusDialog.close());

// Keyboard shortcut: Cmd/Ctrl + K focuses search input in active view
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    const search = appMain.querySelector('input[type="search"]');
    if (search) {
      e.preventDefault();
      search.focus();
      search.select();
    } else if (state.user?.role === 'admin') {
      e.preventDefault();
      navigate('directory');
      requestAnimationFrame(() => document.getElementById('dirSearch')?.focus());
    }
  }
});

// Handle expired/revoked bearer tokens globally
setUnauthorizedHandler(() => {
  setToken('');
  showAuth();
  showToast('Your session expired. Please sign in again.');
});

// Register PWA Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* fail silently on unsupported dev environments */
    });
  });
}

// Boot
initA11yPolyfills();
if (getToken()) {
  enterPortal();
} else {
  showAuth();
}
