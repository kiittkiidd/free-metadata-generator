(() => {
  if (globalThis.__stockMetaFlowContentLoaded) return;
  globalThis.__stockMetaFlowContentLoaded = true;

  const ERROR_RE =
    /(something went wrong|try again|rate limit|too many requests|quota|out of credits|insufficient credits|violates|policy|blocked|unable to generate|failed to generate|captcha|verify you are human|unusual traffic)/i;
  const EXCLUDE_BTN_RE =
    /(close|clear|remove|delete|dismiss|cancel|menu|settings|more_vert|add|plus|banana|veo|imagen|aspect|credit|thinking|toggle|switch|agent|enhance|magic|wand|\bx[1-4]\b|\b[12]k\b)/i;
  const SUBMIT_HINT_RE =
    /(send|submit|generate|arrow_forward|arrow_right_alt|arrow_upward|east|create)/i;

  let pickerCleanup = null;

  function isVisible(el) {
    if (!el || !(el instanceof Element)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 4 && rect.height > 4;
  }

  function queryFirst(selector) {
    if (!selector) return null;
    try {
      const el = document.querySelector(selector);
      return el && isVisible(el) ? el : null;
    } catch {
      return null;
    }
  }

  function getEditorText(el) {
    if (!el) return '';
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      return (el.value || '').trim();
    }
    return (el.innerText || el.textContent || '').trim();
  }

  function findPromptInput(customSelector) {
    const picked = queryFirst(customSelector);
    if (picked) return picked;

    const candidates = Array.from(
      document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]'),
    ).filter(isVisible);

    if (candidates.length === 0) return null;

    const scored = candidates.map((el) => {
      const rect = el.getBoundingClientRect();
      const hint = [
        el.getAttribute('placeholder'),
        el.getAttribute('aria-label'),
        el.getAttribute('data-placeholder'),
        el.closest('[aria-label]')?.getAttribute('aria-label'),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      let score = rect.bottom / Math.max(window.innerHeight, 1);
      if (hint.includes('what do you want to create')) score += 10;
      else if (hint.includes('create') || hint.includes('prompt')) score += 5;
      if (el.tagName === 'TEXTAREA') score += 1.5;
      if (rect.width >= 180) score += 2;
      return { el, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored[0]?.el || null;
  }

  function findPromptContainer(inputEl) {
    let current = inputEl?.parentElement;
    for (let depth = 0; depth < 8 && current; depth++) {
      const rect = current.getBoundingClientRect();
      const buttons = current.querySelectorAll('button');
      if (buttons.length >= 2 && rect.height > 32 && rect.height <= 680) {
        // Skip wrappers that only pair the input with its top-right clear button.
        const hasBottomButton = Array.from(buttons).some((btn) => {
          const bRect = btn.getBoundingClientRect();
          const inRect = inputEl.getBoundingClientRect();
          return bRect.bottom >= inRect.bottom - 12 && bRect.width > 12 && bRect.height > 12;
        });
        if (hasBottomButton && buttons.length >= 2) return current;
      }
      current = current.parentElement;
    }
    return inputEl?.closest('form') || document.body;
  }

  function isBrightSurface(el) {
    const bg = window.getComputedStyle(el).backgroundColor || '';
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!match) return false;
    const alpha = match[4] === undefined ? 1 : Number(match[4]);
    if (alpha < 0.7) return false;
    const r = Number(match[1]);
    const g = Number(match[2]);
    const b = Number(match[3]);
    return r >= 200 && g >= 200 && b >= 200;
  }

  function describeButton(btn) {
    return [
      btn.getAttribute('aria-label'),
      btn.getAttribute('title'),
      btn.getAttribute('data-testid'),
      btn.innerText,
      btn.textContent,
    ]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function summarizeButton(btn) {
    if (!btn) return '';
    const label = describeButton(btn).slice(0, 32);
    const cls = String(btn.className || '')
      .split(/\s+/)
      .filter((c) => c && !/^(_ngcontent-|_nghost-|mat-mdc-ripple|cdk-)/.test(c))
      .slice(0, 2)
      .join('.');
    return `${label || btn.tagName.toLowerCase()}${cls ? ` (.${cls})` : ''}`;
  }

  function findSubmitButton(customSelector, inputEl) {
    const picked = queryFirst(customSelector);
    if (picked) {
      return picked.matches('button, [role="button"]') ? picked : picked.closest('button, [role="button"]') || picked;
    }

    const container = findPromptContainer(inputEl);
    const buttons = Array.from(container.querySelectorAll('button, [role="button"]')).filter(isVisible);
    if (buttons.length === 0) return null;

    const inputRect = inputEl ? inputEl.getBoundingClientRect() : null;
    const containerRect = container.getBoundingClientRect();

    const filtered = buttons.filter((btn) => {
      const role = btn.getAttribute('role');
      if (role === 'switch' || role === 'checkbox' || btn.hasAttribute('aria-checked')) {
        return false;
      }
      const rect = btn.getBoundingClientRect();
      // Exclude wide pills (model selector, oval toggle switch) and tiny glyphs.
      if (rect.width < 20 || rect.height < 20 || rect.width > 72 || rect.height > 64) return false;
      if (rect.width > rect.height * 1.38) return false;
      // Exclude top-right clear (x) button when the prompt box is expanded vertically.
      if (inputRect && containerRect.height > 110 && rect.top < inputRect.top + 48 && rect.bottom < inputRect.bottom - 20) {
        return false;
      }
      const desc = describeButton(btn);
      if (EXCLUDE_BTN_RE.test(desc) && !SUBMIT_HINT_RE.test(desc)) return false;
      // Exclude the far-left "+" button.
      if (inputRect && rect.right < inputRect.left + inputRect.width * 0.4) return false;
      return true;
    });

    const pool = filtered.length > 0 ? filtered : buttons;
    const scored = pool.map((btn) => {
      const rect = btn.getBoundingClientRect();
      const desc = describeButton(btn);
      const cls = String(btn.className || '');
      let score = rect.right / Math.max(window.innerWidth, 1);
      if (SUBMIT_HINT_RE.test(desc)) score += 6;
      if (/flow-icon-button-secondary/.test(cls)) score += 5;
      if (isBrightSurface(btn)) score += 4;
      if (btn.getAttribute('type') === 'submit') score += 3;
      if (rect.width >= 28 && rect.width <= 52 && Math.abs(rect.width - rect.height) <= 8) {
        score += 2;
      }
      if (inputRect && rect.bottom >= inputRect.bottom - 8) score += 2.5;
      return { btn, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored[0]?.btn || null;
  }

  function triggerFullClick(btn) {
    btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const rect = btn.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const init = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
    btn.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    btn.dispatchEvent(new MouseEvent('mousedown', init));
    btn.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    btn.dispatchEvent(new MouseEvent('mouseup', init));
    btn.click();
  }

  function isButtonDisabled(btn) {
    if (!btn) return true;
    if (btn.disabled) return true;
    if (btn.getAttribute('aria-disabled') === 'true') return true;
    return false;
  }

  function detectStopCondition() {
    // Ignore the passive floating reCAPTCHA badge; only pause on active visible challenges.
    const frames = Array.from(
      document.querySelectorAll(
        'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[title*="recaptcha" i], iframe[title*="challenge" i]',
      ),
    );
    for (const frame of frames) {
      if (frame.closest('.grecaptcha-badge')) continue;
      const rect = frame.getBoundingClientRect();
      const style = window.getComputedStyle(frame);
      if (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        style.opacity !== '0' &&
        rect.width >= 100 &&
        rect.height >= 100
      ) {
        return {
          stop: true,
          kind: 'captcha',
          reason: 'CAPTCHA or verification challenge detected. Complete it manually in Flow, then resume.',
        };
      }
    }

    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).filter(
      isVisible,
    );
    for (const dialog of dialogs) {
      const txt = (dialog.innerText || '').trim();
      if (/(verify you are human|unusual traffic|are you a robot|recaptcha)/i.test(txt)) {
        return {
          stop: true,
          kind: 'captcha',
          reason: 'Human verification dialog detected. Handle it manually in Flow, then resume.',
        };
      }
    }

    const alerts = Array.from(
      document.querySelectorAll('.flow-snackbar-panel, [role="alert"], .mat-mdc-snack-bar-container'),
    ).filter(isVisible);
    for (const alert of alerts) {
      const txt = (alert.innerText || '').replace(/\s+/g, ' ').trim();
      if (txt && ERROR_RE.test(txt)) {
        return {
          stop: true,
          kind: 'error',
          reason: `Flow alert detected: ${txt.slice(0, 140)}`,
        };
      }
    }

    return { stop: false };
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function insertPromptText(el, text) {
    el.focus();

    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (nativeSetter) {
        nativeSetter.call(el, '');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        nativeSetter.call(el, text);
      } else {
        el.value = text;
      }
      el.dispatchEvent(
        new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }),
      );
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
      document.execCommand('delete', false);
      const inserted = document.execCommand('insertText', false, text);
      if (!inserted || !getEditorText(el)) {
        el.textContent = text;
        el.dispatchEvent(
          new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }),
        );
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    await sleep(220);
    return getEditorText(el).length > 0;
  }

  async function submitPrompt({ prompt, selectors }) {
    const guardBefore = detectStopCondition();
    if (guardBefore.stop) return { ok: false, pause: true, error: guardBefore.reason };

    const inputEl = findPromptInput(selectors?.prompt);
    if (!inputEl) {
      return {
        ok: false,
        pause: true,
        error: 'Prompt box not found. Open a Flow project or use Pick Prompt.',
      };
    }

    const landed = await insertPromptText(inputEl, prompt);
    if (!landed) {
      return {
        ok: false,
        pause: true,
        error: 'Could not insert text into the prompt box. Try Pick Prompt on the editable field.',
      };
    }

    let submitBtn = findSubmitButton(selectors?.submit, inputEl);
    for (let i = 0; i < 12; i++) {
      if (submitBtn && !isButtonDisabled(submitBtn)) break;
      await sleep(200);
      submitBtn = findSubmitButton(selectors?.submit, inputEl);
    }

    if (!submitBtn) {
      return {
        ok: false,
        pause: true,
        error: 'Submit button not found. Use Pick Submit on the white arrow button.',
      };
    }

    if (isButtonDisabled(submitBtn)) {
      return {
        ok: false,
        pause: true,
        error: 'Submit button stayed disabled after typing prompt. Check Flow tab or use Pick Submit.',
      };
    }

    triggerFullClick(submitBtn);

    let cleared = false;
    for (let i = 0; i < 15; i++) {
      await sleep(200);
      const guardAfter = detectStopCondition();
      if (guardAfter.stop) {
        return { ok: false, pause: true, error: guardAfter.reason };
      }
      if (getEditorText(inputEl).length === 0) {
        cleared = true;
        break;
      }
    }

    if (!cleared) {
      return {
        ok: false,
        pause: true,
        error: `Clicked "${summarizeButton(submitBtn)}" but prompt stayed in the box. Use Pick Submit on the white arrow button.`,
      };
    }

    return { ok: true, cleared: true, submitLabel: summarizeButton(submitBtn) };
  }

  function sanitizeClass(cls) {
    if (!cls || /^(_ngcontent-|_nghost-|ng-|cdk-|mat-mdc-ripple|mat-ripple)/.test(cls)) return '';
    if (!/^[a-zA-Z_-][a-zA-Z0-9_-]{0,48}$/.test(cls)) return '';
    return cls;
  }

  function buildResilientSelector(el) {
    if (!el || !(el instanceof Element)) return '';

    const escapeIdent = (val) => {
      if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(val);
      return val.replace(/([^a-zA-Z0-9_-])/g, '\\$1');
    };

    if (el.id && !/^(cdk-|mat-|ng-|radix-)/.test(el.id) && !/\d{4,}/.test(el.id)) {
      const idSel = `#${escapeIdent(el.id)}`;
      if (document.querySelectorAll(idSel).length === 1) return idSel;
    }

    const attrCandidates = ['data-testid', 'aria-label', 'placeholder', 'data-placeholder'];
    for (const attr of attrCandidates) {
      const val = el.getAttribute(attr);
      if (!val || val.length > 80) continue;
      const sel = `${el.tagName.toLowerCase()}[${attr}="${val.replace(/"/g, '\\"')}"]`;
      try {
        if (document.querySelectorAll(sel).length === 1) return sel;
      } catch {
        continue;
      }
    }

    const parts = [];
    let current = el;
    for (let depth = 0; depth < 5 && current && current.tagName !== 'BODY'; depth++) {
      let part = current.tagName.toLowerCase();
      const safeClasses = Array.from(current.classList || []).map(sanitizeClass).filter(Boolean).slice(0, 2);
      if (safeClasses.length > 0) {
        part += `.${safeClasses.map(escapeIdent).join('.')}`;
      }
      const parent = current.parentElement;
      if (parent) {
        const sameTag = Array.from(parent.children).filter((c) => c.tagName === current.tagName);
        if (sameTag.length > 1) {
          part += `:nth-of-type(${sameTag.indexOf(current) + 1})`;
        }
      }
      parts.unshift(part);
      const candidate = parts.join(' > ');
      try {
        if (document.querySelectorAll(candidate).length === 1) return candidate;
      } catch {
        break;
      }
      current = parent;
    }

    return parts.join(' > ');
  }

  function startPicker(target) {
    if (pickerCleanup) pickerCleanup();

    let hovered = null;
    let savedOutline = '';

    const banner = document.createElement('div');
    banner.textContent = `StockMeta Flow: Click the ${target} element (Esc to cancel)`;
    banner.setAttribute(
      'style',
      [
        'position:fixed',
        'top:16px',
        'left:50%',
        'transform:translateX(-50%)',
        'z-index:2147483647',
        'background:#121212',
        'color:#fafafa',
        'border:1px solid #e2b567',
        'border-radius:8px',
        'padding:10px 14px',
        'font:500 13px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
        'pointer-events:none',
      ].join(';'),
    );
    document.body.appendChild(banner);

    const clearHover = () => {
      if (hovered) {
        hovered.style.outline = savedOutline;
        hovered = null;
      }
    };

    const onMove = (e) => {
      const el = e.target;
      if (!(el instanceof HTMLElement) || el === hovered || el === banner) return;
      clearHover();
      hovered = el;
      savedOutline = el.style.outline;
      el.style.outline = '2px solid #e2b567';
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cleanup();
        chrome.runtime.sendMessage({ type: 'FLOW_PICK_CANCELLED', target }).catch(() => {});
      }
    };

    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const rawChosen = e.target instanceof Element ? e.target : null;
      const chosen =
        target === 'submit'
          ? rawChosen?.closest('button, [role="button"]') || rawChosen
          : target === 'prompt'
            ? rawChosen?.closest('textarea, [contenteditable="true"], [role="textbox"]') || rawChosen
            : rawChosen;
      clearHover();
      const selector = buildResilientSelector(chosen);
      cleanup();

      if (!selector) return;

      chrome.storage.local.get(['flowSelectors'], (res) => {
        const next = { ...(res.flowSelectors || {}), [target]: selector };
        chrome.storage.local.set({ flowSelectors: next });
      });
      chrome.runtime.sendMessage({ type: 'FLOW_PICKED', target, selector }).catch(() => {});
    };

    const cleanup = () => {
      clearHover();
      banner.remove();
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      pickerCleanup = null;
    };

    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    pickerCleanup = cleanup;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;

    if (msg.type === 'FLOW_PING') {
      const inputEl = findPromptInput(msg.selectors?.prompt);
      const submitBtn = findSubmitButton(msg.selectors?.submit, inputEl);
      const guard = detectStopCondition();
      sendResponse({
        ok: true,
        url: window.location.href,
        hasPrompt: Boolean(inputEl),
        hasSubmit: Boolean(submitBtn),
        submitDisabled: isButtonDisabled(submitBtn),
        submitLabel: summarizeButton(submitBtn),
        guard,
      });
      return false;
    }

    if (msg.type === 'FLOW_CHECK_STOP') {
      sendResponse(detectStopCondition());
      return false;
    }

    if (msg.type === 'FLOW_START_PICKER') {
      startPicker(msg.target);
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'FLOW_SUBMIT_PROMPT') {
      submitPrompt(msg)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, pause: true, error: err.message }));
      return true;
    }

    return false;
  });
})();
