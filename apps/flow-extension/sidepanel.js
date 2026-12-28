import {
  clampAdobeDelayMs,
  computeDelayMs,
  isAdobeUploadsUrl,
  isFlowUrl,
  parsePromptInput,
} from './lib/core.js';

const DEFAULT_SETTINGS = {
  delaySec: 5,
  runLimit: 0,
};

const DEFAULT_ADOBE_SETTINGS = {
  checkAi: true,
  checkFictional: true,
  autoSave: false,
  stepDelayMs: 500,
};

const STORAGE_KEYS = {
  queue: 'flowQueue',
  settings: 'flowSettings',
  selectors: 'flowSelectors',
  adobeSettings: 'adobeSettings',
};

const hasChromeStorage = typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
const hasChromeTabs = typeof chrome !== 'undefined' && Boolean(chrome.tabs?.query);

const state = {
  activeTab: 'flow',
  queue: [],
  settings: { ...DEFAULT_SETTINGS },
  adobeSettings: { ...DEFAULT_ADOBE_SETTINGS },
  selectors: {},
  running: false,
  paused: false,
  stopRequested: false,
  adobeRunning: false,
  adobeStopRequested: false,
};

const els = {
  connStatus: document.getElementById('connStatus'),
  refreshTabBtn: document.getElementById('refreshTabBtn'),
  popoutBtn: document.getElementById('popoutBtn'),
  tabFlowBtn: document.getElementById('tabFlowBtn'),
  tabAdobeBtn: document.getElementById('tabAdobeBtn'),
  panelFlow: document.getElementById('panelFlow'),
  panelAdobe: document.getElementById('panelAdobe'),
  promptInput: document.getElementById('promptInput'),
  csvFileInput: document.getElementById('csvFileInput'),
  addQueueBtn: document.getElementById('addQueueBtn'),
  delayInput: document.getElementById('delayInput'),
  limitInput: document.getElementById('limitInput'),
  statusLine: document.getElementById('statusLine'),
  telemetryLine: document.getElementById('telemetryLine'),
  startBtn: document.getElementById('startBtn'),
  pauseBtn: document.getElementById('pauseBtn'),
  resumeBtn: document.getElementById('resumeBtn'),
  stopBtn: document.getElementById('stopBtn'),
  retryFailedBtn: document.getElementById('retryFailedBtn'),
  clearDoneBtn: document.getElementById('clearDoneBtn'),
  clearAllBtn: document.getElementById('clearAllBtn'),
  queueList: document.getElementById('queueList'),
  selPrompt: document.getElementById('selPrompt'),
  selSubmit: document.getElementById('selSubmit'),
  selectorProbe: document.getElementById('selectorProbe'),
  resetSelectorsBtn: document.getElementById('resetSelectorsBtn'),
  adobeCheckAi: document.getElementById('adobeCheckAi'),
  adobeCheckFictional: document.getElementById('adobeCheckFictional'),
  adobeAutoSave: document.getElementById('adobeAutoSave'),
  adobeDelayInput: document.getElementById('adobeDelayInput'),
  adobeStatusLine: document.getElementById('adobeStatusLine'),
  adobeTelemetryLine: document.getElementById('adobeTelemetryLine'),
  adobeSelectAllTagBtn: document.getElementById('adobeSelectAllTagBtn'),
  adobeTagSelectedBtn: document.getElementById('adobeTagSelectedBtn'),
  adobeStepAllBtn: document.getElementById('adobeStepAllBtn'),
  adobeStopBtn: document.getElementById('adobeStopBtn'),
  adobeSaveBtn: document.getElementById('adobeSaveBtn'),
  adobeProbeSelectAll: document.getElementById('adobeProbeSelectAll'),
  adobeProbeAi: document.getElementById('adobeProbeAi'),
  adobeProbeFictional: document.getElementById('adobeProbeFictional'),
  adobeProbeSave: document.getElementById('adobeProbeSave'),
};

function readStore(keys) {
  if (hasChromeStorage) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }
  const out = {};
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) out[key] = JSON.parse(raw);
    } catch {
      out[key] = undefined;
    }
  }
  return Promise.resolve(out);
}

function writeStore(patch) {
  if (hasChromeStorage) {
    return new Promise((resolve) => chrome.storage.local.set(patch, resolve));
  }
  for (const [key, val] of Object.entries(patch)) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignore storage quota errors in local preview mode.
    }
  }
  return Promise.resolve();
}

function setStatus(text, tone = 'normal') {
  els.statusLine.textContent = text;
  els.statusLine.dataset.tone = tone;
}

function setConnChip(text, stateName = 'idle') {
  els.connStatus.textContent = text;
  els.connStatus.dataset.state = stateName;
}

function persistQueue() {
  return writeStore({ [STORAGE_KEYS.queue]: state.queue });
}

function persistSettings() {
  return writeStore({ [STORAGE_KEYS.settings]: state.settings });
}

function applySettingsToForm() {
  els.delayInput.value = String(state.settings.delaySec);
  els.limitInput.value = String(state.settings.runLimit);
}

function syncSettingsFromForm() {
  const parsedDelay = Number.parseInt(els.delayInput.value, 10);
  const parsedLimit = Number.parseInt(els.limitInput.value, 10);
  state.settings = {
    delaySec: Math.max(1, Math.min(300, Number.isFinite(parsedDelay) ? parsedDelay : 5)),
    runLimit: Math.max(0, Math.min(5000, Number.isFinite(parsedLimit) ? parsedLimit : 0)),
  };
  void persistSettings();
}

function renderSelectors() {
  els.selPrompt.textContent = state.selectors.prompt || 'Auto';
  els.selSubmit.textContent = state.selectors.submit || 'Auto';
}

function renderQueue() {
  const doneCount = state.queue.filter((i) => i.status === 'done').length;
  const queuedCount = state.queue.filter((i) => i.status === 'queued' || i.status === 'paused').length;
  const failedCount = state.queue.filter((i) => i.status === 'failed').length;
  const activeCount = state.queue.filter((i) => i.status === 'submitting').length;

  els.telemetryLine.textContent = `${doneCount} done / ${queuedCount + activeCount} queued / ${failedCount} failed`;

  els.startBtn.hidden = state.running || state.paused;
  els.startBtn.disabled = queuedCount === 0;
  els.pauseBtn.hidden = !state.running || state.paused;
  els.resumeBtn.hidden = !state.paused;
  els.stopBtn.hidden = !state.running && !state.paused;
  els.retryFailedBtn.hidden = state.running || failedCount === 0;
  els.retryFailedBtn.textContent = `Retry Failed (${failedCount})`;

  els.clearDoneBtn.disabled = doneCount === 0 || state.running;
  els.clearAllBtn.disabled = state.queue.length === 0 || state.running;

  els.queueList.replaceChildren();
  if (state.queue.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No prompts in queue yet. Paste prompts above or import a CSV file.';
    els.queueList.appendChild(empty);
    return;
  }

  for (let idx = 0; idx < state.queue.length; idx++) {
    const item = state.queue[idx];
    const row = document.createElement('article');
    row.className = 'queue-item';

    const body = document.createElement('div');
    body.className = 'queue-item-body';

    const meta = document.createElement('div');
    meta.className = 'queue-item-meta';

    const num = document.createElement('span');
    num.className = 'row-idx';
    num.textContent = `#${String(idx + 1).padStart(2, '0')}`;

    const badge = document.createElement('span');
    badge.className = 'status-tag';
    badge.dataset.status = item.status;
    badge.textContent = item.status;

    meta.append(num, badge);

    const promptText = document.createElement('p');
    promptText.className = 'prompt-preview';
    promptText.title = item.prompt;
    promptText.textContent = item.prompt;

    body.append(meta, promptText);

    if (item.error) {
      const errNote = document.createElement('p');
      errNote.className = 'row-note';
      errNote.textContent = item.error;
      body.appendChild(errNote);
    }

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'remove-btn';
    removeBtn.setAttribute('aria-label', `Remove prompt ${idx + 1}`);
    removeBtn.disabled = state.running && item.status === 'submitting';
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      state.queue = state.queue.filter((entry) => entry.id !== item.id);
      void persistQueue();
      renderQueue();
    });

    row.append(body, removeBtn);
    els.queueList.appendChild(row);
  }
}

async function getActiveFlowTab() {
  if (!hasChromeTabs) return null;
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const active = tabs[0];
  if (active?.id && isFlowUrl(active.url || '')) return active;

  const allFlowTabs = await chrome.tabs.query({ url: ['https://flow.google.com/*', 'https://labs.google/*'] });
  return allFlowTabs.find((tab) => tab.id && isFlowUrl(tab.url || '')) || null;
}

function sendTabMessage(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (res) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(res);
    });
  });
}

async function ensureContentScript(tabId) {
  try {
    return await sendTabMessage(tabId, { type: 'FLOW_PING', selectors: state.selectors });
  } catch {
    if (!chrome.scripting?.executeScript) {
      throw new Error('Reload the Flow tab so the extension can attach.');
    }
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
    return sendTabMessage(tabId, { type: 'FLOW_PING', selectors: state.selectors });
  }
}

async function probeActiveTab() {
  if (!hasChromeTabs) {
    setConnChip('Preview mode', 'warn');
    els.selectorProbe.textContent = 'Load unpacked in Helium or Chrome to connect to flow.google.com.';
    return null;
  }

  const tab = await getActiveFlowTab();
  if (!tab?.id) {
    setConnChip('Open Flow tab', 'warn');
    els.selectorProbe.textContent = 'No open flow.google.com project tab detected.';
    return null;
  }

  try {
    const ping = await ensureContentScript(tab.id);
    els.selectorProbe.textContent = [
      `prompt: ${ping.hasPrompt ? 'ok' : 'missing'}`,
      `submit: ${
        ping.hasSubmit
          ? `${ping.submitDisabled ? 'ok (disabled)' : 'ok'}${ping.submitLabel ? ` [${ping.submitLabel}]` : ''}`
          : 'missing'
      }`,
    ].join(' / ');

    if (ping.guard?.stop) {
      setConnChip('Guard paused', 'error');
      setStatus(ping.guard.reason, 'error');
    } else if (ping.hasPrompt && ping.hasSubmit) {
      setConnChip('Flow ready', 'ready');
    } else {
      setConnChip('Pick needed', 'warn');
    }
    return { tabId: tab.id, ping };
  } catch (err) {
    setConnChip('Tab error', 'error');
    els.selectorProbe.textContent = err instanceof Error ? err.message : 'Unable to reach Flow tab.';
    return null;
  }
}

function sleepChunked(ms) {
  return new Promise((resolve) => {
    const end = Date.now() + ms;
    const tick = () => {
      if (state.stopRequested || state.paused || Date.now() >= end) {
        resolve();
        return;
      }
      setTimeout(tick, Math.min(250, end - Date.now()));
    };
    tick();
  });
}

async function waitWithCountdown(delayMs, nextLabel) {
  const end = Date.now() + delayMs;
  while (Date.now() < end && !state.stopRequested && !state.paused) {
    const remSec = Math.max(1, Math.ceil((end - Date.now()) / 1000));
    setStatus(`Waiting ${remSec}s before ${nextLabel}...`);
    await sleepChunked(Math.min(1000, end - Date.now()));
  }
}

async function runQueueLoop() {
  if (state.running) return;
  syncSettingsFromForm();

  const probe = await probeActiveTab();
  if (!probe?.tabId) {
    setStatus('Open your Google Flow project tab first, then click Start.', 'warn');
    return;
  }

  state.running = true;
  state.paused = false;
  state.stopRequested = false;
  let sentThisRun = 0;
  const maxThisRun = state.settings.runLimit > 0 ? state.settings.runLimit : Infinity;
  renderQueue();

  try {
    while (!state.stopRequested && !state.paused && sentThisRun < maxThisRun) {
      const nextIdx = state.queue.findIndex(
        (item) => item.status === 'queued' || item.status === 'paused',
      );
      if (nextIdx === -1) {
        setStatus('Queue finished.');
        break;
      }

      const item = state.queue[nextIdx];
      const rowNumber = nextIdx + 1;
      item.status = 'submitting';
      item.error = null;
      await persistQueue();
      renderQueue();
      setStatus(`Submitting #${String(rowNumber).padStart(2, '0')}...`);

      const submitRes = await sendTabMessage(probe.tabId, {
        type: 'FLOW_SUBMIT_PROMPT',
        prompt: item.prompt,
        selectors: state.selectors,
      });

      if (!submitRes?.ok) {
        if (submitRes?.pause) {
          item.status = 'paused';
          item.error = submitRes.error || 'Paused by safety guard.';
          state.paused = true;
          setStatus(item.error, 'error');
        } else {
          item.status = 'failed';
          item.error = submitRes?.error || 'Failed to submit prompt.';
          setStatus(`#${String(rowNumber).padStart(2, '0')} failed: ${item.error}`, 'error');
        }
        await persistQueue();
        renderQueue();
        break;
      }

      item.status = 'done';
      sentThisRun += 1;
      await persistQueue();
      renderQueue();

      if (sentThisRun >= maxThisRun) {
        const remaining = state.queue.filter((entry) => entry.status === 'queued').length;
        setStatus(
          remaining > 0
            ? `Reached run limit (${sentThisRun}). ${remaining} still queued.`
            : `Sent ${sentThisRun} prompt(s). Queue finished.`,
        );
        break;
      }

      const upcomingIdx = state.queue.findIndex((entry) => entry.status === 'queued');
      if (upcomingIdx !== -1 && !state.stopRequested && !state.paused) {
        const delayMs = computeDelayMs(state.settings.delaySec);
        await waitWithCountdown(delayMs, `#${String(upcomingIdx + 1).padStart(2, '0')}`);
      }
    }
  } catch (err) {
    state.paused = true;
    setStatus(err instanceof Error ? err.message : 'Queue stopped unexpectedly.', 'error');
  } finally {
    state.running = false;
    if (state.stopRequested) {
      state.paused = false;
      state.stopRequested = false;
      setStatus('Queue stopped.');
    }
    renderQueue();
  }
}

function addPromptsFromText(rawText, source = 'auto') {
  const prompts = parsePromptInput(rawText, source);
  if (prompts.length === 0) {
    setStatus('No valid prompts found to add.', 'warn');
    return;
  }

  const additions = prompts.map((prompt) => ({
    id: crypto.randomUUID(),
    prompt,
    status: 'queued',
    error: null,
  }));

  state.queue = [...state.queue, ...additions];
  void persistQueue();
  renderQueue();
  setStatus(`Added ${additions.length} prompt(s) to queue.`);
}

async function handlePick(target) {
  const probe = await probeActiveTab();
  if (!probe?.tabId) {
    setStatus('Open a Google Flow tab before picking an element.', 'warn');
    return;
  }
  await sendTabMessage(probe.tabId, { type: 'FLOW_START_PICKER', target });
  setStatus(`Click the ${target} element in your Flow tab (Esc to cancel).`);
}

function setAdobeStatus(text, tone = 'normal') {
  els.adobeStatusLine.textContent = text;
  els.adobeStatusLine.dataset.tone = tone;
}

function setActiveTab(name, shouldProbe = true) {
  state.activeTab = name === 'adobe' ? 'adobe' : 'flow';
  const isAdobe = state.activeTab === 'adobe';
  els.tabFlowBtn.setAttribute('aria-selected', String(!isAdobe));
  els.tabAdobeBtn.setAttribute('aria-selected', String(isAdobe));
  els.panelFlow.hidden = isAdobe;
  els.panelAdobe.hidden = !isAdobe;
  if (shouldProbe) {
    void (isAdobe ? probeAdobeTab() : probeActiveTab());
  }
}

function applyAdobeSettingsToForm() {
  els.adobeCheckAi.checked = Boolean(state.adobeSettings.checkAi);
  els.adobeCheckFictional.checked = Boolean(state.adobeSettings.checkFictional);
  els.adobeAutoSave.checked = Boolean(state.adobeSettings.autoSave);
  els.adobeDelayInput.value = String(state.adobeSettings.stepDelayMs);
}

function syncAdobeSettingsFromForm() {
  state.adobeSettings = {
    checkAi: els.adobeCheckAi.checked,
    checkFictional: els.adobeCheckFictional.checked,
    autoSave: els.adobeAutoSave.checked,
    stepDelayMs: clampAdobeDelayMs(els.adobeDelayInput.value),
  };
  els.adobeDelayInput.value = String(state.adobeSettings.stepDelayMs);
  void writeStore({ [STORAGE_KEYS.adobeSettings]: state.adobeSettings });
}

function renderAdobeControls() {
  const busy = state.adobeRunning;
  const noTargets = !state.adobeSettings.checkAi && !state.adobeSettings.checkFictional;
  els.adobeSelectAllTagBtn.disabled = busy || noTargets;
  els.adobeTagSelectedBtn.disabled = busy || noTargets;
  els.adobeStepAllBtn.disabled = busy || noTargets;
  els.adobeSaveBtn.disabled = busy;
  els.adobeStopBtn.hidden = !busy;
}

function updateAdobeProbeUi(ping) {
  els.adobeTelemetryLine.textContent = `${ping.tileCount} tiles / ${ping.selectedCount} selected`;
  els.adobeProbeSelectAll.textContent = ping.hasSelectAll
    ? ping.selectAllChecked
      ? 'found (checked)'
      : 'found'
    : 'missing';
  els.adobeProbeAi.textContent = ping.hasAiCheckbox
    ? ping.aiChecked
      ? 'found (checked)'
      : 'found'
    : 'missing (select a tile)';
  els.adobeProbeFictional.textContent = ping.hasFictionalCheckbox
    ? ping.fictionalChecked
      ? 'found (checked)'
      : 'found'
    : 'shows after AI checked';
  els.adobeProbeSave.textContent = ping.hasSaveButton
    ? ping.saveDisabled
      ? 'found (disabled)'
      : 'ready'
    : 'missing';
}

async function getActiveAdobeTab() {
  if (!hasChromeTabs) return null;
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const active = tabs[0];
  if (active?.id && isAdobeUploadsUrl(active.url || '')) return active;

  const adobeTabs = await chrome.tabs.query({ url: ['https://contributor.stock.adobe.com/*'] });
  return adobeTabs.find((tab) => tab.id && isAdobeUploadsUrl(tab.url || '')) || null;
}

async function ensureAdobeContentScript(tabId) {
  try {
    return await sendTabMessage(tabId, { type: 'ADOBE_PING' });
  } catch {
    if (!chrome.scripting?.executeScript) {
      throw new Error('Reload the Adobe Stock tab so the extension can attach.');
    }
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['adobe-content.js'],
    });
    return sendTabMessage(tabId, { type: 'ADOBE_PING' });
  }
}

async function probeAdobeTab() {
  if (!hasChromeTabs) {
    setConnChip('Preview mode', 'warn');
    setAdobeStatus('Load unpacked in Helium or Chrome to connect to Adobe Stock uploads.');
    return null;
  }

  const tab = await getActiveAdobeTab();
  if (!tab?.id) {
    setConnChip('Open Adobe tab', 'warn');
    setAdobeStatus('No open contributor.stock.adobe.com/en/uploads tab detected.', 'warn');
    return null;
  }

  try {
    const ping = await ensureAdobeContentScript(tab.id);
    updateAdobeProbeUi(ping);
    if (ping.hasAiCheckbox || ping.tileCount > 0) {
      setConnChip('Adobe ready', 'ready');
    } else {
      setConnChip('No tiles', 'warn');
    }
    return { tabId: tab.id, ping };
  } catch (err) {
    setConnChip('Tab error', 'error');
    setAdobeStatus(err instanceof Error ? err.message : 'Unable to reach Adobe tab.', 'error');
    return null;
  }
}

async function sleepAdobe(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end && !state.adobeStopRequested) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(100, end - Date.now())));
  }
}

async function runAdobeTagSelected() {
  syncAdobeSettingsFromForm();
  const probe = await probeAdobeTab();
  if (!probe?.tabId) return;

  state.adobeRunning = true;
  renderAdobeControls();
  try {
    setAdobeStatus('Applying checkboxes to selected tile(s)...');
    const res = await sendTabMessage(probe.tabId, {
      type: 'ADOBE_APPLY_CURRENT',
      checkAi: state.adobeSettings.checkAi,
      checkFictional: state.adobeSettings.checkFictional,
      autoSave: state.adobeSettings.autoSave,
    });
    if (!res?.ok) {
      setAdobeStatus(res?.error || 'Could not apply checkboxes.', 'error');
      return;
    }
    const suffix = res.saved ? ' Saved work.' : '';
    setAdobeStatus(res.changed ? `Applied checkboxes.${suffix}` : `Already checked.${suffix}`);
    await probeAdobeTab();
  } catch (err) {
    setAdobeStatus(err instanceof Error ? err.message : 'Failed to apply checkboxes.', 'error');
  } finally {
    state.adobeRunning = false;
    renderAdobeControls();
  }
}

async function runAdobeSelectAllAndTag() {
  syncAdobeSettingsFromForm();
  const probe = await probeAdobeTab();
  if (!probe?.tabId) return;

  state.adobeRunning = true;
  renderAdobeControls();
  try {
    setAdobeStatus('Clicking Select All...');
    const selRes = await sendTabMessage(probe.tabId, { type: 'ADOBE_SELECT_ALL' });
    if (!selRes?.ok) {
      setAdobeStatus(selRes?.error || 'Select All failed. Try Step Through Tiles.', 'error');
      return;
    }
    setAdobeStatus(`Selected ${selRes.selectedCount}/${selRes.tileCount}. Checking boxes...`);
    const tagRes = await sendTabMessage(probe.tabId, {
      type: 'ADOBE_APPLY_CURRENT',
      checkAi: state.adobeSettings.checkAi,
      checkFictional: state.adobeSettings.checkFictional,
      autoSave: state.adobeSettings.autoSave,
    });
    if (!tagRes?.ok) {
      setAdobeStatus(
        `${tagRes?.error || 'Bulk checkbox missing.'} Use Step Through Tiles instead.`,
        'warn',
      );
      return;
    }
    const savedText = tagRes.saved ? ' Saved work.' : ' Click Save work when ready.';
    setAdobeStatus(`Tagged ${selRes.selectedCount} selected file(s).${savedText}`);
    await probeAdobeTab();
  } catch (err) {
    setAdobeStatus(err instanceof Error ? err.message : 'Failed to bulk tag.', 'error');
  } finally {
    state.adobeRunning = false;
    renderAdobeControls();
  }
}

async function runAdobeStepThrough() {
  syncAdobeSettingsFromForm();
  const probe = await probeAdobeTab();
  if (!probe?.tabId) return;

  const total = probe.ping.tileCount;
  if (total === 0) {
    setAdobeStatus('No upload tiles visible on this page.', 'warn');
    return;
  }

  state.adobeRunning = true;
  state.adobeStopRequested = false;
  renderAdobeControls();

  let changed = 0;
  let skipped = 0;
  let failed = 0;

  try {
    for (let i = 0; i < total && !state.adobeStopRequested; i++) {
      setAdobeStatus(`Tagging tile ${i + 1}/${total}...`);
      const selRes = await sendTabMessage(probe.tabId, { type: 'ADOBE_SELECT_TILE', index: i });
      if (!selRes?.ok) {
        failed += 1;
        setAdobeStatus(selRes?.error || `Stopped at tile ${i + 1}.`, 'error');
        break;
      }

      const tagRes = await sendTabMessage(probe.tabId, {
        type: 'ADOBE_APPLY_CURRENT',
        checkAi: state.adobeSettings.checkAi,
        checkFictional: state.adobeSettings.checkFictional,
        autoSave: false,
      });

      if (!tagRes?.ok) {
        failed += 1;
        setAdobeStatus(`Tile ${i + 1}/${total}: ${tagRes?.error || 'Failed'}`, 'error');
        break;
      }

      if (tagRes.changed) changed += 1;
      else skipped += 1;

      els.adobeTelemetryLine.textContent = `${changed} tagged / ${skipped} skipped / ${failed} failed (of ${total})`;
      if (i < total - 1 && !state.adobeStopRequested) {
        await sleepAdobe(state.adobeSettings.stepDelayMs);
      }
    }

    if (state.adobeStopRequested) {
      setAdobeStatus(`Stopped (${changed} tagged, ${skipped} already set).`, 'warn');
    } else if (failed === 0) {
      let savedNote = '';
      if (state.adobeSettings.autoSave && changed > 0) {
        const saveRes = await sendTabMessage(probe.tabId, { type: 'ADOBE_SAVE_WORK' });
        savedNote = saveRes?.saved ? ' Saved work.' : '';
      }
      setAdobeStatus(`Finished ${total} tile(s): ${changed} tagged, ${skipped} already set.${savedNote}`);
    }
    await probeAdobeTab();
  } catch (err) {
    setAdobeStatus(err instanceof Error ? err.message : 'Step run failed.', 'error');
  } finally {
    state.adobeRunning = false;
    state.adobeStopRequested = false;
    renderAdobeControls();
  }
}

async function runAdobeSaveWork() {
  const probe = await probeAdobeTab();
  if (!probe?.tabId) return;
  const res = await sendTabMessage(probe.tabId, { type: 'ADOBE_SAVE_WORK' });
  if (!res?.ok) {
    setAdobeStatus(res?.error || 'Save work button not found.', 'error');
    return;
  }
  setAdobeStatus(res.saved ? 'Clicked Save work.' : 'Save work is disabled (no unsaved changes).');
  await probeAdobeTab();
}

function bindEvents() {
  els.tabFlowBtn.addEventListener('click', () => setActiveTab('flow'));
  els.tabAdobeBtn.addEventListener('click', () => setActiveTab('adobe'));

  els.refreshTabBtn.addEventListener('click', () => {
    void (state.activeTab === 'adobe' ? probeAdobeTab() : probeActiveTab());
  });

  els.adobeCheckAi.addEventListener('change', () => {
    syncAdobeSettingsFromForm();
    renderAdobeControls();
  });
  els.adobeCheckFictional.addEventListener('change', () => {
    syncAdobeSettingsFromForm();
    renderAdobeControls();
  });
  els.adobeAutoSave.addEventListener('change', syncAdobeSettingsFromForm);
  els.adobeDelayInput.addEventListener('change', syncAdobeSettingsFromForm);

  els.adobeTagSelectedBtn.addEventListener('click', () => void runAdobeTagSelected());
  els.adobeSelectAllTagBtn.addEventListener('click', () => void runAdobeSelectAllAndTag());
  els.adobeStepAllBtn.addEventListener('click', () => void runAdobeStepThrough());
  els.adobeStopBtn.addEventListener('click', () => {
    state.adobeStopRequested = true;
    setAdobeStatus('Stopping after current tile...', 'warn');
  });
  els.adobeSaveBtn.addEventListener('click', () => void runAdobeSaveWork());

  els.popoutBtn.addEventListener('click', () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'FLOW_OPEN_PANEL_WINDOW' });
    } else {
      window.open(window.location.href, '_blank', 'width=390,height=700');
    }
  });

  els.addQueueBtn.addEventListener('click', () => {
    addPromptsFromText(els.promptInput.value, 'auto');
    els.promptInput.value = '';
  });

  els.csvFileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const source = file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'auto';
    addPromptsFromText(text, source);
    e.target.value = '';
  });

  for (const field of [els.delayInput, els.limitInput]) {
    field.addEventListener('change', syncSettingsFromForm);
  }

  els.startBtn.addEventListener('click', () => {
    void runQueueLoop();
  });

  els.pauseBtn.addEventListener('click', () => {
    state.paused = true;
    setStatus('Pausing after current step...', 'warn');
    renderQueue();
  });

  els.resumeBtn.addEventListener('click', () => {
    state.paused = false;
    void runQueueLoop();
  });

  els.stopBtn.addEventListener('click', () => {
    state.stopRequested = true;
    state.paused = false;
    if (!state.running) {
      setStatus('Queue stopped.');
      renderQueue();
    } else {
      setStatus('Stopping queue...', 'warn');
    }
  });

  els.retryFailedBtn.addEventListener('click', () => {
    for (const item of state.queue) {
      if (item.status === 'failed') {
        item.status = 'queued';
        item.error = null;
      }
    }
    void persistQueue();
    renderQueue();
    void runQueueLoop();
  });

  els.clearDoneBtn.addEventListener('click', () => {
    state.queue = state.queue.filter((item) => item.status !== 'done');
    void persistQueue();
    renderQueue();
  });

  els.clearAllBtn.addEventListener('click', () => {
    state.queue = [];
    void persistQueue();
    renderQueue();
    setStatus('Cleared queue.');
  });

  for (const btn of document.querySelectorAll('[data-pick]')) {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-pick');
      if (target) void handlePick(target);
    });
  }

  els.resetSelectorsBtn.addEventListener('click', () => {
    state.selectors = {};
    void writeStore({ [STORAGE_KEYS.selectors]: {} });
    renderSelectors();
    void probeActiveTab();
    setStatus('Reset DOM selectors to auto-detect.');
  });

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.type === 'FLOW_PICKED' && msg.target && msg.selector) {
        state.selectors = { ...state.selectors, [msg.target]: msg.selector };
        renderSelectors();
        void probeActiveTab();
        setStatus(`Saved ${msg.target} selector.`);
      }
      if (msg?.type === 'FLOW_PICK_CANCELLED') {
        setStatus(`Cancelled picking ${msg.target || 'element'}.`);
      }
    });
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[STORAGE_KEYS.selectors]) return;
      state.selectors = changes[STORAGE_KEYS.selectors].newValue || {};
      renderSelectors();
    });
  }
}

async function init() {
  const stored = await readStore(Object.values(STORAGE_KEYS));
  state.queue = Array.isArray(stored[STORAGE_KEYS.queue]) ? stored[STORAGE_KEYS.queue] : [];
  state.settings = { ...DEFAULT_SETTINGS, ...(stored[STORAGE_KEYS.settings] || {}) };
  state.adobeSettings = { ...DEFAULT_ADOBE_SETTINGS, ...(stored[STORAGE_KEYS.adobeSettings] || {}) };
  state.selectors = stored[STORAGE_KEYS.selectors] || {};

  let restoredPaused = false;
  for (const item of state.queue) {
    if (item.status === 'submitting') {
      item.status = 'paused';
      restoredPaused = true;
    }
  }
  if (restoredPaused) {
    state.paused = true;
    await persistQueue();
    setStatus('Previous session paused mid-run. Click Resume to continue.', 'warn');
  }

  applySettingsToForm();
  applyAdobeSettingsToForm();
  renderAdobeControls();
  renderSelectors();
  renderQueue();
  bindEvents();

  let defaultTab = 'flow';
  if (hasChromeTabs) {
    const active = (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    if (active?.url && isAdobeUploadsUrl(active.url)) {
      defaultTab = 'adobe';
    }
  }
  setActiveTab(defaultTab, true);
}

void init();
