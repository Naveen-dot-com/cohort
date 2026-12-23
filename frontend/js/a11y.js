/**
 * Progressive-enhancement accessibility wiring aligned with Modern Web Guidance:
 * 1. Light-dismiss fallback for <dialog closedby="any"> (Safari)
 * 2. Native popover="hint" toggletip fallback + ARIA sync (aria-expanded / role="tooltip")
 * 3. Anchor positioning fallback for toggletip popovers when position-area is unsupported
 * 4. Accessible :user-invalid ARIA live announcement bridge
 */

let tipIdSeq = 0;

function escText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Render an accessible (i) toggletip button + popover without ever exposing raw HTML tags.
 * Accepts either a plain string OR an array of { label, text } structured lines.
 */
export function makeInfoTip(content, label = 'More information') {
  const id = `tip-${++tipIdSeq}`;
  const safeLabel = escText(label).replace(/"/g, '&quot;');
  let bodyHtml = '';

  if (Array.isArray(content)) {
    bodyHtml = content
      .map(
        (item) =>
          `<div class="tip-line">${item.label ? `<strong>${escText(item.label)}:</strong> ` : ''}${escText(item.text)}</div>`
      )
      .join('');
  } else {
    bodyHtml = `<div class="tip-line">${escText(content)}</div>`;
  }

  return (
    `<button type="button" class="info-tip" ` +
    `interestfor="${id}" popovertarget="${id}" popovertargetaction="show" ` +
    `aria-label="${safeLabel}">i</button>` +
    `<span id="${id}" class="tip-popover" popover="hint">${bodyHtml}</span>`
  );
}

const ownedToggletips = new WeakSet();

export function wireTooltips(root = document) {
  root.querySelectorAll('[interestfor]').forEach((trigger) => {
    const targetId = trigger.getAttribute('interestfor');
    if (!targetId) return;
    const tip = document.getElementById(targetId);
    if (!tip || tip.getAttribute('popover') !== 'hint') return;

    if (!tip.hasAttribute('role')) tip.setAttribute('role', 'tooltip');

    const opensOnActivation =
      trigger.getAttribute('popovertarget') === targetId ||
      trigger.getAttribute('commandfor') === targetId;

    if (opensOnActivation && !trigger.hasAttribute('aria-expanded')) {
      ownedToggletips.add(trigger);
      const isOpen = (() => {
        try {
          return tip.matches(':popover-open');
        } catch {
          return false;
        }
      })();
      trigger.setAttribute('aria-expanded', String(isOpen));
    } else if (!opensOnActivation && !trigger.hasAttribute('aria-describedby')) {
      trigger.setAttribute('aria-describedby', targetId);
    }
  });
}

export function initA11yPolyfills() {
  // 1. Light dismiss fallback for <dialog closedby="any">
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = dialog.open && isOutside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && dialog.open && isOutside(e, dialog)) dialog.close();
        pressedOutside = false;
      });
    });
  }

  // 2. Popover "hint" -> "auto" fallback for browsers without hint support (Safari)
  const probe = document.createElement('div');
  probe.setAttribute('popover', 'hint');
  if (probe.popover !== 'hint') {
    document.addEventListener(
      'beforetoggle',
      (e) => {
        const target = e.target;
        if (!(target instanceof HTMLElement)) return;
        const isToggletip =
          target.getAttribute('popover') === 'hint' &&
          target.id &&
          document.querySelector(`[popovertarget="${CSS.escape(target.id)}"]`);
        if (e.newState === 'open' && isToggletip) {
          target.setAttribute('popover', 'auto');
        }
      },
      true
    );
  }

  // 3. Keep aria-expanded synced from popover toggle events (capturing; toggle doesn't bubble)
  document.addEventListener(
    'toggle',
    (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement) || !target.id) return;
      if (target.getAttribute('role') !== 'tooltip') return;
      const expanded = e.newState === 'open';
      document
        .querySelectorAll(`[interestfor="${CSS.escape(target.id)}"]`)
        .forEach((trigger) => {
          if (ownedToggletips.has(trigger)) {
            trigger.setAttribute('aria-expanded', String(expanded));
          }
        });
    },
    true
  );

  // 4. Fallback manual anchor positioning for tip popovers when CSS position-area is unsupported
  if (!CSS.supports('position-area: block-start')) {
    document.addEventListener(
      'beforetoggle',
      (e) => {
        const target = e.target;
        if (!(target instanceof HTMLElement) || !target.classList.contains('tip-popover')) return;
        if (e.newState !== 'open' || !target.id) return;
        const trigger = document.querySelector(
          `[popovertarget="${CSS.escape(target.id)}"], [interestfor="${CSS.escape(target.id)}"]`
        );
        if (!trigger) return;
        requestAnimationFrame(() => {
          const tr = trigger.getBoundingClientRect();
          const pr = target.getBoundingClientRect();
          let top = tr.top - pr.height - 8;
          if (top < 8) top = tr.bottom + 8;
          let left = tr.left + tr.width / 2 - pr.width / 2;
          left = Math.max(10, Math.min(window.innerWidth - pr.width - 10, left));
          target.style.inset = 'auto';
          target.style.margin = '0';
          target.style.position = 'fixed';
          target.style.top = `${top}px`;
          target.style.left = `${left}px`;
        });
      },
      true
    );
  }

  // 5. Accessible :user-invalid ARIA sync & polite announcer
  const announcer = document.createElement('div');
  announcer.setAttribute('aria-live', 'polite');
  announcer.className = 'visually-hidden';
  document.body.append(announcer);
  const flagged = new WeakSet();
  let timer;

  const linkError = (el, shown) => {
    const errId = el.dataset.error;
    if (!errId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errId);
    if (shown) ids.push(errId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const syncAria = (el, announce = false) => {
    if (!el.matches?.('input, select, textarea')) return;
    let invalid = false;
    try {
      invalid = el.matches(':user-invalid');
    } catch {
      invalid = false;
    }
    if (invalid) {
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      if (announce && !flagged.has(el) && el.dataset.error) {
        const errEl = document.getElementById(el.dataset.error);
        if (errEl) {
          clearTimeout(timer);
          announcer.textContent = '';
          timer = setTimeout(() => {
            announcer.textContent = errEl.textContent.trim();
          }, 300);
        }
      }
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
    }
  };

  document.addEventListener('blur', (e) => syncAria(e.target, true), true);
  document.addEventListener('input', (e) => {
    if (e.target?.hasAttribute?.('aria-invalid')) syncAria(e.target);
  });
  document.addEventListener('invalid', (e) => syncAria(e.target), true);

  wireTooltips(document);
}
