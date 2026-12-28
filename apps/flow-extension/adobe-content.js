(() => {
  if (globalThis.__stockMetaAdobeContentLoaded) return;
  globalThis.__stockMetaAdobeContentLoaded = true;

  function normalizeText(raw) {
    return String(raw || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function isVisible(el) {
    if (!el || !(el instanceof Element)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  }

  function matchLabel(text, target) {
    const norm = normalizeText(text);
    if (!norm) return false;
    if (target === 'ai') return norm.includes('created using generative ai tools');
    if (target === 'fictional') return norm.includes('people and property are fictional');
    if (target === 'selectAll') return norm === 'select all';
    return false;
  }

  function findCheckboxEntry(target) {
    // Match by visible label text because Adobe rotates React Spectrum CSS class hashes.
    const labels = Array.from(document.querySelectorAll('label'));
    for (const label of labels) {
      if (!matchLabel(label.textContent, target)) continue;
      const input =
        label.querySelector('input[type="checkbox"]') ||
        (label.htmlFor ? document.getElementById(label.htmlFor) : null);
      if (input instanceof HTMLInputElement && input.type === 'checkbox') {
        if (isVisible(label) || isVisible(input)) {
          return { input, label };
        }
      }
    }

    const inputs = Array.from(document.querySelectorAll('input[type="checkbox"]'));
    for (const input of inputs) {
      const aria = input.getAttribute('aria-label') || '';
      const parentLabel = input.closest('label');
      const labelText = parentLabel?.textContent || '';
      if (matchLabel(aria, target) || matchLabel(labelText, target)) {
        if (isVisible(input) || (parentLabel && isVisible(parentLabel))) {
          return { input, label: parentLabel };
        }
      }
    }

    return null;
  }

  function findTileOptions() {
    const primary = document.querySelectorAll('[data-t="assets-content-grid"] [role="option"]');
    if (primary.length > 0) return Array.from(primary).filter(isVisible);
    const gallery = document.querySelectorAll('[role="listbox"][title*="gallery" i] [role="option"]');
    if (gallery.length > 0) return Array.from(gallery).filter(isVisible);
    return Array.from(document.querySelectorAll('.upload-tile [role="option"]')).filter(isVisible);
  }

  function findSaveButton() {
    const buttons = Array.from(document.querySelectorAll('button')).filter(isVisible);
    // Deliberately exclude "Submit N files" so submission always remains manual.
    return buttons.find((btn) => normalizeText(btn.textContent) === 'save work') || null;
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function waitForCheckbox(target, timeoutMs = 2500) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const found = findCheckboxEntry(target);
      if (found) return found;
      await sleep(150);
    }
    return null;
  }

  async function ensureChecked(target, timeoutMs = 1500) {
    const entry = await waitForCheckbox(target, timeoutMs);
    if (!entry) {
      const human =
        target === 'ai'
          ? '"Created using generative AI tools"'
          : target === 'fictional'
            ? '"People and Property are fictional"'
            : '"Select All"';
      return { ok: false, missing: true, error: `Checkbox ${human} not found on page.` };
    }

    const { input, label } = entry;
    if (input.checked) {
      return { ok: true, changed: false };
    }

    if (input.disabled) {
      return { ok: false, error: `Checkbox for ${target} is currently disabled.` };
    }

    (label || input).scrollIntoView({ block: 'nearest', inline: 'nearest' });
    input.click();
    await sleep(220);

    if (!input.checked && label) {
      label.click();
      await sleep(220);
    }

    if (!input.checked) {
      return { ok: false, error: `Clicked ${target} checkbox but it stayed unchecked.` };
    }

    return { ok: true, changed: true };
  }

  function getPing() {
    const tiles = findTileOptions();
    const selectedCount = tiles.filter((tile) => tile.getAttribute('aria-selected') === 'true').length;
    const selectAll = findCheckboxEntry('selectAll');
    const ai = findCheckboxEntry('ai');
    const fictional = findCheckboxEntry('fictional');
    const saveBtn = findSaveButton();

    return {
      ok: true,
      url: window.location.href,
      tileCount: tiles.length,
      selectedCount,
      hasSelectAll: Boolean(selectAll),
      selectAllChecked: Boolean(selectAll?.input.checked),
      hasAiCheckbox: Boolean(ai),
      aiChecked: Boolean(ai?.input.checked),
      hasFictionalCheckbox: Boolean(fictional),
      fictionalChecked: Boolean(fictional?.input.checked),
      hasSaveButton: Boolean(saveBtn),
      saveDisabled: !saveBtn || saveBtn.disabled,
    };
  }

  async function applyCurrent({ checkAi = true, checkFictional = true, autoSave = false }) {
    let changedAny = false;

    if (checkAi) {
      const aiRes = await ensureChecked('ai', 1800);
      if (!aiRes.ok) return aiRes;
      if (aiRes.changed) changedAny = true;
    }

    if (checkFictional) {
      const ficRes = await ensureChecked('fictional', 3000);
      if (!ficRes.ok) return ficRes;
      if (ficRes.changed) changedAny = true;
    }

    let saved = false;
    if (autoSave && changedAny) {
      await sleep(250);
      const saveBtn = findSaveButton();
      if (saveBtn && !saveBtn.disabled) {
        saveBtn.click();
        saved = true;
        await sleep(300);
      }
    }

    return { ok: true, changed: changedAny, saved };
  }

  async function clickSaveWork() {
    const saveBtn = findSaveButton();
    if (!saveBtn) return { ok: false, error: 'Save work button not found.' };
    if (saveBtn.disabled) return { ok: true, saved: false };
    saveBtn.click();
    await sleep(300);
    return { ok: true, saved: true };
  }

  async function selectAllTiles() {
    const res = await ensureChecked('selectAll', 1500);
    if (!res.ok) return res;
    await sleep(350);
    const ping = getPing();
    return { ok: true, selectedCount: ping.selectedCount, tileCount: ping.tileCount };
  }

  async function selectTileAt(index) {
    const tiles = findTileOptions();
    const target = tiles[index];
    if (!target) {
      return { ok: false, error: `Tile #${index + 1} not found (${tiles.length} visible).` };
    }
    target.scrollIntoView({ block: 'center', inline: 'nearest' });
    target.click();
    await sleep(250);
    return { ok: true, tileCount: tiles.length };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;

    if (msg.type === 'ADOBE_PING') {
      sendResponse(getPing());
      return false;
    }

    if (msg.type === 'ADOBE_APPLY_CURRENT') {
      applyCurrent(msg)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (msg.type === 'ADOBE_SELECT_ALL') {
      selectAllTiles()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (msg.type === 'ADOBE_SELECT_TILE') {
      selectTileAt(msg.index)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (msg.type === 'ADOBE_SAVE_WORK') {
      clickSaveWork()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    return false;
  });
})();
