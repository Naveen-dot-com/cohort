import { API } from '../api.js';
import { ICONS, esc } from '../ui.js';

const BRAND_SVG = `
  <svg viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M 91.9 40.6 A 36.5 36.5 0 1 0 91.9 87.4" stroke="#FFFDF9" stroke-width="11" stroke-linecap="round"/>
    <circle cx="97.5" cy="64" r="8.5" fill="#C28E76"/>
  </svg>
`;

export function renderAuthScreen(root, onAuthenticated) {
  const state = {
    role: 'student',       // 'student' | 'faculty' | 'admin'
    studentMode: 'login',  // 'login' | 'signup'
    lookup: null,          // { rollNo, name } | null
    busy: false,
    banner: null,          // { kind: 'error'|'warn'|'info', text: string }
    showPassword: false,
  };

  function passwordField(id, label, autocomplete, placeholder = 'Enter password') {
    const type = state.showPassword ? 'text' : 'password';
    return `
      <div class="field">
        <label for="${id}">${esc(label)}</label>
        <div class="password-wrap">
          <input class="input" id="${id}" type="${type}" autocomplete="${autocomplete}" placeholder="${esc(placeholder)}" required minlength="6" maxlength="128">
          <button type="button" class="pw-toggle" data-toggle-pw aria-label="${state.showPassword ? 'Hide password' : 'Show password'}">
            ${state.showPassword ? ICONS.eyeOff : ICONS.eye}
          </button>
        </div>
      </div>
    `;
  }

  function render() {
    const bannerHtml = state.banner
      ? `<div class="auth-banner auth-banner-${state.banner.kind}" role="alert">${esc(state.banner.text)}</div>`
      : '';

    let bodyHtml = '';

    if (state.role === 'student') {
      const modeToggle = `
        <div class="auth-mode-switch" role="group" aria-label="Student account mode">
          <button type="button" class="auth-mode-btn ${state.studentMode === 'login' ? 'active' : ''}" data-student-mode="login">Sign In</button>
          <button type="button" class="auth-mode-btn ${state.studentMode === 'signup' ? 'active' : ''}" data-student-mode="signup">First-Time Sign Up</button>
        </div>
      `;

      if (state.studentMode === 'login') {
        bodyHtml = `
          ${modeToggle}
          <form class="auth-form" id="authForm" novalidate>
            <div class="field">
              <label for="authRoll">Roll Number</label>
              <input class="input tabular" id="authRoll" name="rollNo" type="text" inputmode="numeric" autocomplete="username" placeholder="e.g. 2501540700012" required>
            </div>
            ${passwordField('authPassword', 'Password', 'current-password', 'Enter your password')}
            ${bannerHtml}
            <button type="submit" class="btn btn-primary" style="width:100%;min-height:2.75rem;" ${state.busy ? 'disabled' : ''}>
              ${state.busy ? '<span class="spinner" aria-hidden="true"></span> Signing in…' : 'Sign In to Cohort'}
            </button>
          </form>
        `;
      } else if (!state.lookup) {
        bodyHtml = `
          ${modeToggle}
          <form class="auth-form" id="lookupForm" novalidate>
            <div class="field">
              <label for="signupRoll">Roll Number</label>
              <input class="input tabular" id="signupRoll" name="rollNo" type="text" inputmode="numeric" autocomplete="username" placeholder="Enter your university Roll Number" required>
            </div>
            <div class="auth-banner auth-banner-info">
              Enter your Roll Number to confirm your identity before setting your password. Each Roll Number can register only once.
            </div>
            ${bannerHtml}
            <button type="submit" class="btn btn-primary" style="width:100%;min-height:2.75rem;" ${state.busy ? 'disabled' : ''}>
              ${state.busy ? '<span class="spinner" aria-hidden="true"></span> Checking…' : 'Verify Roll Number'}
            </button>
          </form>
        `;
      } else {
        bodyHtml = `
          ${modeToggle}
          <div class="identity-chip">
            <div class="identity-chip-main">
              <span class="eyebrow">Identity confirmed</span>
              <strong>${esc(state.lookup.name)}</strong>
              <span class="tabular">Roll ${esc(state.lookup.rollNo)}</span>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="changeRollBtn">Change</button>
          </div>
          <form class="auth-form" id="registerForm" novalidate>
            ${passwordField('regPassword', 'Create Password', 'new-password', 'Minimum 6 characters')}
            ${passwordField('regConfirm', 'Confirm Password', 'new-password', 'Re-enter your password')}
            ${bannerHtml}
            <button type="submit" class="btn btn-primary" style="width:100%;min-height:2.75rem;" ${state.busy ? 'disabled' : ''}>
              ${state.busy ? '<span class="spinner" aria-hidden="true"></span> Creating account…' : 'Complete Registration'}
            </button>
          </form>
        `;
      }
    } else {
      const label = state.role === 'admin' ? 'Administrator Passcode' : 'Faculty Passcode';
      const hint =
        state.role === 'admin'
          ? 'Sign in with your administrator passcode to manage cohort analytics, records, and student account resets.'
          : 'Sign in with your faculty passcode to access cohort analytics, leaderboard, comparisons, and curriculum.';
      bodyHtml = `
        <form class="auth-form" id="passcodeForm" novalidate>
          <div class="field">
            <label for="authPasscode">${label}</label>
            <div class="password-wrap">
              <input class="input tabular" id="authPasscode" type="${state.showPassword ? 'text' : 'password'}" inputmode="numeric" autocomplete="current-password" placeholder="Enter passcode" required maxlength="32" style="letter-spacing:0.16em;">
              <button type="button" class="pw-toggle" data-toggle-pw aria-label="${state.showPassword ? 'Hide passcode' : 'Show passcode'}">
                ${state.showPassword ? ICONS.eyeOff : ICONS.eye}
              </button>
            </div>
          </div>
          <div class="auth-banner auth-banner-info">${hint}</div>
          ${bannerHtml}
          <button type="submit" class="btn btn-primary" style="width:100%;min-height:2.75rem;" ${state.busy ? 'disabled' : ''}>
            ${state.busy ? '<span class="spinner" aria-hidden="true"></span> Verifying…' : `Continue as ${state.role === 'admin' ? 'Admin' : 'Faculty'}`}
          </button>
        </form>
      `;
    }

    root.innerHTML = `
      <div class="auth-layout">
        <div class="auth-brand">
          <div class="brand-mark">${BRAND_SVG}</div>
          <h1>Cohort</h1>
          <p>Official MBA academic performance portal for students, faculty, and administrators.</p>
        </div>

        <section class="auth-card" aria-label="Sign in">
          <div class="segmented" role="tablist" aria-label="Select access role">
            <button type="button" role="tab" class="seg-btn" data-role="student" aria-selected="${state.role === 'student'}">Student</button>
            <button type="button" role="tab" class="seg-btn" data-role="faculty" aria-selected="${state.role === 'faculty'}">Faculty</button>
            <button type="button" role="tab" class="seg-btn" data-role="admin" aria-selected="${state.role === 'admin'}">Admin</button>
          </div>
          ${bodyHtml}
        </section>

        <p class="auth-foot">
          Forgot your student password? Only an <strong>Administrator</strong> can reset a registered account.
        </p>
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    root.querySelectorAll('[data-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.role = btn.dataset.role;
        state.banner = null;
        state.lookup = null;
        state.showPassword = false;
        render();
        const firstInput = root.querySelector('input');
        firstInput?.focus();
      });
    });

    root.querySelectorAll('[data-student-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.studentMode = btn.dataset.studentMode;
        state.banner = null;
        state.lookup = null;
        render();
        root.querySelector('input')?.focus();
      });
    });

    root.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const values = {};
        root.querySelectorAll('input').forEach((inp) => {
          values[inp.id] = inp.value;
        });
        state.showPassword = !state.showPassword;
        render();
        Object.entries(values).forEach(([id, val]) => {
          const el = document.getElementById(id);
          if (el) el.value = val;
        });
      });
    });

    root.querySelector('#changeRollBtn')?.addEventListener('click', () => {
      state.lookup = null;
      state.banner = null;
      render();
      document.getElementById('signupRoll')?.focus();
    });

    root.querySelector('#authForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rollNo = document.getElementById('authRoll').value.trim();
      const password = document.getElementById('authPassword').value;
      if (!rollNo || !password) {
        state.banner = { kind: 'error', text: 'Enter both your Roll Number and password.' };
        render();
        document.getElementById('authRoll').value = rollNo;
        document.getElementById(!rollNo ? 'authRoll' : 'authPassword')?.focus();
        return;
      }
      state.busy = true;
      state.banner = null;
      render();
      document.getElementById('authRoll').value = rollNo;
      document.getElementById('authPassword').value = password;
      try {
        const res = await API.login({ role: 'student', rollNo, password });
        await onAuthenticated(res);
      } catch (err) {
        state.busy = false;
        state.banner = {
          kind: err.code === 'ACCOUNT_NOT_REGISTERED' ? 'warn' : 'error',
          text: err.message,
        };
        render();
        document.getElementById('authRoll').value = rollNo;
        document.getElementById('authPassword')?.focus();
      }
    });

    root.querySelector('#lookupForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rollNo = document.getElementById('signupRoll').value.trim();
      if (!rollNo) {
        state.banner = { kind: 'error', text: 'Enter your university Roll Number.' };
        render();
        document.getElementById('signupRoll')?.focus();
        return;
      }
      state.busy = true;
      state.banner = null;
      render();
      document.getElementById('signupRoll').value = rollNo;
      try {
        const res = await API.studentLookup(rollNo);
        state.busy = false;
        if (res.status === 'available') {
          state.lookup = { rollNo: res.rollNo, name: res.name };
          state.banner = null;
          render();
          document.getElementById('regPassword')?.focus();
        }
      } catch (err) {
        state.busy = false;
        const kind = err.status === 409 ? 'warn' : 'error';
        state.banner = { kind, text: err.message };
        render();
        document.getElementById('signupRoll').value = rollNo;
        document.getElementById('signupRoll')?.focus();
      }
    });

    root.querySelector('#registerForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const password = document.getElementById('regPassword').value;
      const confirmPassword = document.getElementById('regConfirm').value;
      if (password.length < 6) {
        state.banner = { kind: 'error', text: 'Password must be at least 6 characters.' };
        render();
        document.getElementById('regPassword').value = password;
        document.getElementById('regConfirm').value = confirmPassword;
        document.getElementById('regPassword')?.focus();
        return;
      }
      if (password !== confirmPassword) {
        state.banner = { kind: 'error', text: 'Both password fields must match.' };
        render();
        document.getElementById('regPassword').value = password;
        document.getElementById('regConfirm').value = confirmPassword;
        document.getElementById('regConfirm')?.focus();
        return;
      }
      state.busy = true;
      state.banner = null;
      render();
      try {
        const res = await API.studentRegister({
          rollNo: state.lookup.rollNo,
          password,
          confirmPassword,
        });
        await onAuthenticated(res);
      } catch (err) {
        state.busy = false;
        state.banner = { kind: err.status === 409 ? 'warn' : 'error', text: err.message };
        if (err.status === 409) state.lookup = null;
        render();
      }
    });

    root.querySelector('#passcodeForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const passcode = document.getElementById('authPasscode').value.trim();
      if (!passcode) {
        state.banner = { kind: 'error', text: 'Please enter the access passcode.' };
        render();
        document.getElementById('authPasscode')?.focus();
        return;
      }
      state.busy = true;
      state.banner = null;
      render();
      const pwEl = document.getElementById('authPasscode');
      if (pwEl) {
        pwEl.value = passcode;
        pwEl.disabled = true;
      }
      try {
        const res = await API.login({ role: state.role, passcode });
        await onAuthenticated(res);
      } catch (err) {
        state.busy = false;
        state.banner = { kind: 'error', text: err.message };
        render();
        document.getElementById('authPasscode')?.focus();
      }
    });
  }

  render();
}
