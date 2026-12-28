import { useEffect, useRef, useState } from 'react';
import type { ApiKeyEntry, ProviderPresetId, ThinkingEffort } from '../types';
import {
  fetchAvailableModels,
  getProviderPreset,
  PROVIDER_PRESETS,
  testApiKey,
  THINKING_EFFORT_OPTIONS,
} from '../lib/providers';
import { maskApiKey } from '../lib/storage';
import { CloseIcon, KeyIcon, RefreshIcon, TrashIcon } from './Icons';

interface ApiKeysModalProps {
  open: boolean;
  keys: ApiKeyEntry[];
  onClose: () => void;
  onSaveKeys: (next: ApiKeyEntry[]) => void;
}

export function ApiKeysModal({ open, keys, onClose, onSaveKeys }: ApiKeysModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const modelDropdownRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [selectedProvider, setSelectedProvider] = useState<ProviderPresetId>('gemini');
  const [baseUrl, setBaseUrl] = useState(getProviderPreset('gemini').defaultBaseUrl);
  const [model, setModel] = useState(getProviderPreset('gemini').defaultModel);
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>('default');
  const [label, setLabel] = useState('');
  const [rawKeys, setRawKeys] = useState('');
  const [showAllKeys, setShowAllKeys] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testMessages, setTestMessages] = useState<Record<string, { ok: boolean; text: string }>>({});

  const [fetchedModels, setFetchedModels] = useState<Partial<Record<ProviderPresetId, string[]>>>({});
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
      setModelMenuOpen(false);
    }
  }, [open]);

  useEffect(() => {
    if (!modelMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (modelDropdownRef.current && !modelDropdownRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [modelMenuOpen]);

  function handleSelectProvider(id: ProviderPresetId) {
    const preset = getProviderPreset(id);
    setSelectedProvider(id);
    setBaseUrl(preset.defaultBaseUrl);
    setModel(preset.defaultModel);
    setFeedback(null);
    setModelMenuOpen(false);
    setModelSearch('');
  }

  async function handleFetchModels() {
    const preset = getProviderPreset(selectedProvider);
    const typedKey = rawKeys
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    const savedKey = keys.find((k) => k.provider === selectedProvider && k.apiKey.trim())?.apiKey;
    const keyToUse = typedKey || savedKey || '';

    setFetchingModels(true);
    setFeedback(null);
    const res = await fetchAvailableModels({
      adapter: preset.adapter,
      baseUrl,
      apiKey: keyToUse,
    });
    setFetchingModels(false);

    if (res.ok && res.models.length > 0) {
      setFetchedModels((prev) => ({ ...prev, [selectedProvider]: res.models }));
      setModelMenuOpen(true);
      setModelSearch('');
      setFeedback(res.message);
    } else {
      setFeedback(res.message || 'No models returned.');
    }
  }

  function handleAddKeys() {
    const preset = getProviderPreset(selectedProvider);
    const trimmedBaseUrl = baseUrl.trim();
    const trimmedModel = model.trim();
    if (!trimmedBaseUrl || !trimmedModel) {
      setFeedback('Base URL and model ID are required.');
      return;
    }

    const lines = rawKeys
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length === 0 && selectedProvider !== 'custom') {
      setFeedback('Paste at least one API key (one per line for bulk add).');
      return;
    }

    const valuesToAdd = lines.length > 0 ? lines : [''];
    const existingCount = keys.filter((k) => k.provider === selectedProvider).length;

    const created: ApiKeyEntry[] = valuesToAdd.map((apiKey, index) => {
      const seq = existingCount + index + 1;
      const customLabel = label.trim();
      const entryLabel =
        customLabel.length > 0
          ? valuesToAdd.length > 1
            ? `${customLabel} ${index + 1}`
            : customLabel
          : `${preset.label} ${seq}`;
      return {
        id: crypto.randomUUID(),
        label: entryLabel,
        provider: selectedProvider,
        adapter: preset.adapter,
        baseUrl: trimmedBaseUrl,
        apiKey,
        model: trimmedModel,
        thinkingEffort,
        enabled: true,
        status: 'ready',
        cooldownUntil: null,
        lastError: null,
        successCount: 0,
        errorCount: 0,
      };
    });

    onSaveKeys([...keys, ...created]);
    setRawKeys('');
    setLabel('');
    setFeedback(`Saved ${created.length} ${created.length === 1 ? 'key' : 'keys'} for ${preset.label}.`);
  }

  async function handleTest(entry: ApiKeyEntry) {
    setTestingId(entry.id);
    const res = await testApiKey(entry);
    setTestingId(null);
    setTestMessages((prev) => ({ ...prev, [entry.id]: { ok: res.ok, text: res.message } }));
    onSaveKeys(
      keys.map((k) => {
        if (k.id !== entry.id) return k;
        if (res.ok) return { ...k, status: 'ready', cooldownUntil: null, lastError: null };
        if (res.statusCode === 401 || res.statusCode === 403) {
          return { ...k, status: 'invalid', lastError: res.message };
        }
        return { ...k, status: 'error', lastError: res.message };
      }),
    );
  }

  function handleUpdateStoredKey(id: string, patch: Partial<ApiKeyEntry>) {
    onSaveKeys(keys.map((k) => (k.id === id ? { ...k, ...patch } : k)));
  }

  function handleExportJson() {
    const content = JSON.stringify(keys, null, 2);
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'stockmeta-keys-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFeedback('Exported key backup JSON.');
  }

  function handleImportJson(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as unknown;
        if (!Array.isArray(parsed)) throw new Error('Expected a JSON array.');
        const imported: ApiKeyEntry[] = parsed
          .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
          .map((rec): ApiKeyEntry => ({
            id: crypto.randomUUID(),
            label: String(rec.label ?? 'Imported Key'),
            provider: (rec.provider as ProviderPresetId) ?? 'custom',
            adapter: rec.adapter === 'gemini-native' ? 'gemini-native' : 'openai-compatible',
            baseUrl: String(rec.baseUrl ?? ''),
            apiKey: String(rec.apiKey ?? ''),
            model: String(rec.model ?? ''),
            thinkingEffort: (rec.thinkingEffort as ThinkingEffort) ?? 'default',
            enabled: rec.enabled !== false,
            status: 'ready',
            cooldownUntil: null,
            lastError: null,
            successCount: 0,
            errorCount: 0,
          }))
          .filter((item) => item.baseUrl && item.model);

        if (imported.length === 0) {
          setFeedback('No valid key entries found in JSON.');
          return;
        }
        onSaveKeys([...keys, ...imported]);
        setFeedback(`Imported ${imported.length} key entries.`);
      } catch (err) {
        setFeedback(err instanceof Error ? err.message : 'Invalid JSON file.');
      }
    };
    reader.readAsText(file);
  }

  const preset = getProviderPreset(selectedProvider);
  const allProviderModels = [
    ...new Set([...(fetchedModels[selectedProvider] ?? []), ...preset.suggestedModels]),
  ];
  const filteredModels = modelSearch.trim()
    ? allProviderModels.filter((m) => m.toLowerCase().includes(modelSearch.trim().toLowerCase()))
    : allProviderModels;

  const visibleKeys = showAllKeys ? keys : keys.filter((k) => k.provider === selectedProvider);
  const activeCount = keys.filter((k) => k.enabled && k.status !== 'invalid').length;

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      aria-labelledby="api-modal-title"
      className="m-auto w-[min(980px,calc(100vw-24px))] max-h-[90dvh] rounded-[10px] border border-[var(--border-control-elevated)] bg-[var(--bg-surface)] p-0 text-[var(--ink-primary)] shadow-[0_24px_64px_rgba(0,0,0,0.65)] backdrop:bg-black/75 open:flex open:flex-col"
    >
      <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-3.5">
        <div className="min-w-0">
          <h2 id="api-modal-title" className="text-lg font-semibold tracking-tight text-[var(--ink-primary)]">
            API Keys &amp; Round-Robin Pool
          </h2>
          <p className="mt-0.5 text-xs text-[var(--ink-subtle)] sm:text-sm">
            Stored only in your browser localStorage. Active pool:{' '}
            <span className="font-mono-tabular text-[var(--ink-primary)]">{activeCount}</span> enabled keys.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close API keys dialog"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border-control)] bg-[var(--bg-elevated)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="shrink-0 border-b border-[var(--border-hairline)] px-5 py-2.5">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="AI providers">
          {PROVIDER_PRESETS.map((item) => {
            const active = selectedProvider === item.id;
            const count = keys.filter((k) => k.provider === item.id).length;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectProvider(item.id)}
                className={`min-h-[40px] rounded-[6px] border px-3 text-sm font-medium ${
                  active
                    ? 'border-[var(--accent-fill)] bg-[var(--accent-fill)] text-[var(--accent-ink)]'
                    : 'border-[var(--border-control)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {item.label}
                {count > 0 ? <span className="font-mono-tabular ml-1.5 opacity-80">({count})</span> : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--border-hairline)] overflow-y-auto md:grid-cols-2 md:divide-x md:divide-y-0 md:overflow-hidden">
        <div className="flex flex-col gap-3 p-5 md:overflow-y-auto">
          <p className="text-xs font-medium tracking-wider text-[var(--ink-subtle)] uppercase">
            Add {preset.label} key
          </p>

          <div>
            <label htmlFor="provider-base-url" className="mb-1 block text-sm text-[var(--ink-muted)]">
              Base URL
            </label>
            <input
              id="provider-base-url"
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.example.com/v1"
              className="font-mono-tabular min-h-[44px] w-full rounded-[6px] border border-[var(--border-control-elevated)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] sm:text-[13px]"
            />
          </div>

          <div ref={modelDropdownRef} className="relative">
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="provider-model" className="text-sm text-[var(--ink-muted)]">
                Model ID
              </label>
              <button
                type="button"
                disabled={fetchingModels}
                onClick={handleFetchModels}
                className="inline-flex min-h-[28px] items-center gap-1 rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
              >
                <RefreshIcon className="h-3 w-3" />
                {fetchingModels ? 'Fetching...' : 'Fetch models'}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                id="provider-model"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Type any model ID or pick from list"
                spellCheck={false}
                className="font-mono-tabular min-h-[44px] min-w-0 flex-1 rounded-[6px] border border-[var(--border-control-elevated)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] sm:text-sm"
              />
              {allProviderModels.length > 0 ? (
                <button
                  type="button"
                  aria-expanded={modelMenuOpen}
                  aria-label="Toggle available models list"
                  onClick={() => {
                    setModelMenuOpen((prev) => !prev);
                    setModelSearch('');
                  }}
                  className="min-h-[44px] shrink-0 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                >
                  List ({allProviderModels.length})
                </button>
              ) : null}
            </div>

            {modelMenuOpen && allProviderModels.length > 0 ? (
              <div className="absolute right-0 left-0 z-20 mt-1 rounded-[8px] border border-[var(--border-control-elevated)] bg-[var(--bg-base)] p-2 shadow-[0_12px_32px_rgba(0,0,0,0.7)]">
                {allProviderModels.length > 6 ? (
                  <input
                    type="search"
                    value={modelSearch}
                    onChange={(e) => setModelSearch(e.target.value)}
                    placeholder="Filter models..."
                    aria-label="Filter models"
                    className="mb-2 min-h-[38px] w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-2.5 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] sm:text-xs"
                  />
                ) : null}
                <ul role="listbox" aria-label="Available models" className="max-h-48 overflow-y-auto">
                  {filteredModels.length === 0 ? (
                    <li className="px-2 py-2 text-xs text-[var(--ink-subtle)]">
                      No matching models. You can still type a custom ID above.
                    </li>
                  ) : (
                    filteredModels.map((item) => (
                      <li key={item}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={item === model}
                          onClick={() => {
                            setModel(item);
                            setModelMenuOpen(false);
                          }}
                          className={`font-mono-tabular flex min-h-[38px] w-full items-center rounded-[5px] px-2.5 text-left text-xs ${
                            item === model
                              ? 'bg-[var(--accent-fill)] font-semibold text-[var(--accent-ink)]'
                              : 'text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          {item}
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="provider-thinking-effort" className="mb-1 block text-sm text-[var(--ink-muted)]">
                Thinking Effort
              </label>
              <select
                id="provider-thinking-effort"
                value={thinkingEffort}
                onChange={(e) => setThinkingEffort(e.target.value as ThinkingEffort)}
                className="min-h-[44px] w-full rounded-[6px] border border-[var(--border-control-elevated)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] sm:text-sm"
              >
                {THINKING_EFFORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="provider-label" className="mb-1 block text-sm text-[var(--ink-muted)]">
                Label (optional)
              </label>
              <input
                id="provider-label"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Account A"
                className="min-h-[44px] w-full rounded-[6px] border border-[var(--border-control-elevated)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] sm:text-sm"
              />
            </div>
          </div>
          <p className="-mt-1.5 text-xs text-[var(--ink-subtle)]">
            Keep Thinking Effort on Default for non-reasoning vision models.
          </p>

          <div>
            <label htmlFor="provider-keys-input" className="mb-1 block text-sm text-[var(--ink-muted)]">
              API Key(s), one per line
            </label>
            <textarea
              id="provider-keys-input"
              rows={3}
              value={rawKeys}
              onChange={(e) => setRawKeys(e.target.value)}
              placeholder={preset.keyHint}
              spellCheck={false}
              autoComplete="off"
              className="font-mono-tabular w-full rounded-[6px] border border-[var(--border-control-elevated)] bg-[var(--bg-elevated)] px-3 py-2 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] sm:text-sm"
            />
            <p className="mt-1 text-xs text-[var(--ink-subtle)]">{preset.corsNote}</p>
          </div>

          {feedback ? (
            <p role="status" className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-primary)]">
              {feedback}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleAddKeys}
              className="min-h-[44px] flex-1 rounded-[6px] bg-[var(--accent-fill)] px-4 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
            >
              Save Key(s)
            </button>
            {preset.keyPortalUrl ? (
              <a
                href={preset.keyPortalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center justify-center rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-4 text-sm text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
              >
                Get {preset.label} key
              </a>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col p-5 md:overflow-y-auto">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium tracking-wider text-[var(--ink-subtle)] uppercase">
              Stored Keys ({visibleKeys.length})
            </p>
            <button
              type="button"
              onClick={() => setShowAllKeys((prev) => !prev)}
              className="min-h-[36px] rounded-[6px] border border-[var(--border-control)] px-2.5 text-xs text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
            >
              {showAllKeys ? `Filter: ${preset.label}` : 'Show all'}
            </button>
          </div>

          {visibleKeys.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[8px] border border-dashed border-[var(--border-control)] px-4 py-10 text-center">
              <KeyIcon className="h-6 w-6 text-[var(--ink-subtle)]" />
              <p className="text-sm text-[var(--ink-muted)]">No keys saved yet.</p>
              <p className="text-xs text-[var(--ink-subtle)]">
                Add one or more keys on the left to enable automatic round-robin generation.
              </p>
            </div>
          ) : (
            <ul className="flex flex-1 flex-col gap-2.5">
              {visibleKeys.map((entry) => {
                const cooldownSec =
                  entry.status === 'cooldown' && entry.cooldownUntil
                    ? Math.max(0, Math.ceil((entry.cooldownUntil - Date.now()) / 1000))
                    : 0;
                const statusColor =
                  entry.status === 'ready'
                    ? 'text-[var(--status-ready)]'
                    : entry.status === 'cooldown'
                      ? 'text-[var(--status-warning)]'
                      : 'text-[var(--status-error)]';
                const statusText =
                  entry.status === 'ready'
                    ? 'Ready'
                    : entry.status === 'cooldown'
                      ? `Cooldown (${cooldownSec}s)`
                      : entry.status === 'invalid'
                        ? 'Invalid'
                        : 'Error';
                const testResult = testMessages[entry.id];

                return (
                  <li
                    key={entry.id}
                    className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-[var(--ink-primary)] break-words">
                            {entry.label}
                          </span>
                          <span className={`font-mono-tabular text-xs ${statusColor}`}>
                            {statusText}
                          </span>
                        </div>
                        <p className="font-mono-tabular mt-0.5 text-xs text-[var(--ink-subtle)]">
                          {maskApiKey(entry.apiKey)}
                        </p>
                      </div>
                      <label className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                        <input
                          type="checkbox"
                          checked={entry.enabled}
                          onChange={(e) => handleUpdateStoredKey(entry.id, { enabled: e.target.checked })}
                          className="h-4 w-4 accent-[#fafafa]"
                        />
                        On
                      </label>
                    </div>

                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_118px]">
                      <input
                        type="text"
                        aria-label={`Model ID for ${entry.label}`}
                        value={entry.model}
                        onChange={(e) => handleUpdateStoredKey(entry.id, { model: e.target.value })}
                        spellCheck={false}
                        className="font-mono-tabular min-h-[36px] min-w-0 rounded-[5px] border border-[var(--border-control)] bg-[var(--bg-base)] px-2.5 text-base text-[var(--ink-primary)] sm:text-xs"
                      />
                      <select
                        aria-label={`Thinking effort for ${entry.label}`}
                        value={entry.thinkingEffort ?? 'default'}
                        onChange={(e) =>
                          handleUpdateStoredKey(entry.id, {
                            thinkingEffort: e.target.value as ThinkingEffort,
                          })
                        }
                        className="min-h-[36px] rounded-[5px] border border-[var(--border-control)] bg-[var(--bg-base)] px-2 text-base text-[var(--ink-primary)] sm:text-xs"
                      >
                        {THINKING_EFFORT_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.value === 'default' ? 'Default' : opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {testResult ? (
                      <p
                        className={`mt-2 text-xs ${
                          testResult.ok ? 'text-[var(--status-ready)]' : 'text-[var(--status-error)]'
                        }`}
                      >
                        {testResult.text}
                      </p>
                    ) : entry.lastError ? (
                      <p className="mt-2 text-xs text-[var(--status-error)]">{entry.lastError}</p>
                    ) : null}

                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span className="font-mono-tabular text-xs text-[var(--ink-subtle)]">
                        ok {entry.successCount} / err {entry.errorCount}
                      </span>
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          disabled={testingId === entry.id}
                          onClick={() => handleTest(entry)}
                          className="min-h-[36px] rounded-[6px] border border-[var(--border-control)] px-2.5 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                        >
                          {testingId === entry.id ? 'Testing...' : 'Test'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSaveKeys(keys.filter((k) => k.id !== entry.id))}
                          aria-label={`Remove ${entry.label}`}
                          className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[6px] border border-[var(--border-control)] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--status-error)]"
                        >
                          <TrashIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--border-hairline)] pt-3">
            <button
              type="button"
              disabled={keys.length === 0}
              onClick={handleExportJson}
              className="min-h-[40px] rounded-[6px] border border-[var(--border-control)] px-3 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
            >
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="min-h-[40px] rounded-[6px] border border-[var(--border-control)] px-3 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
            >
              Import JSON
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                handleImportJson(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {keys.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  onSaveKeys([]);
                  setFeedback('Cleared all stored keys.');
                }}
                className="ml-auto min-h-[40px] rounded-[6px] border border-[var(--border-control)] px-3 text-xs text-[var(--status-error)] hover:bg-[var(--bg-hover)]"
              >
                Clear All
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 justify-end border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-3">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] rounded-[6px] bg-[var(--accent-fill)] px-5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
        >
          Done
        </button>
      </div>
    </dialog>
  );
}
