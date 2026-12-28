import { useEffect, useRef, useState } from 'react';
import type { ApiKeyEntry, ModelOption, ProviderPresetId, ThinkingEffort } from '../types';
import {
  fetchAvailableModels,
  formatRateLimitSummary,
  getProviderPreset,
  isLikelyFreeModel,
  PROVIDER_PRESETS,
  sortModelOptionsFreeFirst,
  testApiKey,
  THINKING_EFFORT_OPTIONS,
} from '../lib/providers';
import { loadFetchedModels, maskApiKey, saveFetchedModels } from '../lib/storage';
import { CloseIcon, KeyIcon, TrashIcon } from './Icons';
import { ModelPicker } from './ModelPicker';

interface ApiKeysModalProps {
  open: boolean;
  keys: ApiKeyEntry[];
  onClose: () => void;
  onSaveKeys: (next: ApiKeyEntry[]) => void;
}

export function ApiKeysModal({ open, keys, onClose, onSaveKeys }: ApiKeysModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [selectedProvider, setSelectedProvider] = useState<ProviderPresetId>('gemini');
  const [baseUrl, setBaseUrl] = useState(getProviderPreset('gemini').defaultBaseUrl);
  const [model, setModel] = useState(getProviderPreset('gemini').defaultModel);
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>('default');
  const [label, setLabel] = useState('');
  const [rawKeys, setRawKeys] = useState('');
  const [showAddForm, setShowAddForm] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testMessages, setTestMessages] = useState<Record<string, { ok: boolean; text: string }>>({});

  const [fetchedModels, setFetchedModels] = useState<Partial<Record<ProviderPresetId, ModelOption[]>>>(
    () => loadFetchedModels(),
  );
  const [fetchingKey, setFetchingKey] = useState<string | null>(null);

  useEffect(() => {
    saveFetchedModels(fetchedModels);
  }, [fetchedModels]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setShowAddForm(keys.length === 0);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, keys.length]);

  function getModelsForProvider(provider: ProviderPresetId): ModelOption[] {
    const preset = getProviderPreset(provider);
    const suggestedOptions: ModelOption[] = preset.suggestedModels.map((id) => ({
      id,
      isFree: isLikelyFreeModel(provider, id) ? true : undefined,
      limitNote: provider === 'groq' && /qwen3\.8-27b/i.test(id) ? 'low free TPM' : undefined,
    }));
    const cached = fetchedModels[provider];
    // Prefer live fetched list when available so text-only or retired presets are not mixed back in.
    const source = cached && cached.length > 0 ? cached : suggestedOptions;
    return sortModelOptionsFreeFirst(provider, source);
  }

  function handleSelectProvider(id: ProviderPresetId) {
    const preset = getProviderPreset(id);
    setSelectedProvider(id);
    setBaseUrl(preset.defaultBaseUrl);
    setModel(preset.defaultModel);
    setFeedback(null);
  }

  async function runFetchModels(opts: {
    targetId: string;
    provider: ProviderPresetId;
    baseUrl: string;
    apiKey: string;
  }) {
    const preset = getProviderPreset(opts.provider);
    setFetchingKey(opts.targetId);
    setFeedback(null);
    const res = await fetchAvailableModels({
      provider: opts.provider,
      adapter: preset.adapter,
      baseUrl: opts.baseUrl,
      apiKey: opts.apiKey,
    });
    setFetchingKey(null);

    if (res.ok && res.models.length > 0) {
      setFetchedModels((prev) => ({ ...prev, [opts.provider]: res.models }));
      setFeedback(`${preset.label}: ${res.message}`);
    } else if (res.ok) {
      setFeedback(
        `${preset.label}: No vision models matched. ${res.filteredOutCount > 0 ? `Filtered out ${res.filteredOutCount} text-only model(s).` : ''}`.trim(),
      );
    } else {
      setFeedback(`${preset.label}: ${res.message || 'No models returned.'}`);
    }
  }

  function handleFetchForAddForm() {
    const typedKey = rawKeys
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    const savedKey = keys.find((k) => k.provider === selectedProvider && k.apiKey.trim())?.apiKey;
    void runFetchModels({
      targetId: 'add-form',
      provider: selectedProvider,
      baseUrl,
      apiKey: typedKey || savedKey || '',
    });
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
        const nextLimit = res.rateLimit ?? k.rateLimit ?? null;
        if (res.ok) {
          return { ...k, status: 'ready', cooldownUntil: null, lastError: null, rateLimit: nextLimit };
        }
        if (res.statusCode === 401 || res.statusCode === 403) {
          return { ...k, status: 'invalid', lastError: res.message, rateLimit: nextLimit };
        }
        return { ...k, status: 'error', lastError: res.message, rateLimit: nextLimit };
      }),
    );
  }

  function handleUpdateStoredKey(id: string, patch: Partial<ApiKeyEntry>) {
    if ('model' in patch || 'thinkingEffort' in patch) {
      setTestMessages((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
    onSaveKeys(
      keys.map((k) => {
        if (k.id !== id) return k;
        const resetStatus =
          ('model' in patch || 'thinkingEffort' in patch) && k.status !== 'invalid';
        return {
          ...k,
          ...patch,
          ...(resetStatus ? { status: 'ready', cooldownUntil: null, lastError: null } : {}),
        };
      }),
    );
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
  const activeCount = keys.filter(
    (k) => k.enabled && k.status !== 'invalid' && k.status !== 'no-vision',
  ).length;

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
            API Keys Pool
          </h2>
          <p className="mt-0.5 text-xs text-[var(--ink-subtle)] sm:text-sm">
            Local browser storage only. Active round-robin keys:{' '}
            <span className="font-mono-tabular text-[var(--ink-primary)]">{activeCount}</span>.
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

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="border-b border-[var(--border-hairline)] px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Add New Key(s)
            </h3>
            <button
              type="button"
              aria-expanded={showAddForm}
              onClick={() => setShowAddForm((prev) => !prev)}
              className="min-h-[36px] rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
            >
              {showAddForm ? 'Hide form' : '+ Add key'}
            </button>
          </div>

          {showAddForm ? (
            <div className="mt-4 flex flex-col gap-3.5">
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="AI providers">
                {PROVIDER_PRESETS.map((item) => {
                  const active = selectedProvider === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleSelectProvider(item.id)}
                      className={`min-h-[38px] rounded-[6px] border px-3 text-xs font-medium ${
                        active
                          ? 'border-[var(--accent-fill)] bg-[var(--accent-fill)] text-[var(--accent-ink)]'
                          : 'border-[var(--border-control)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label htmlFor="provider-base-url" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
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

                <ModelPicker
                  id="provider-model"
                  label="Model ID"
                  provider={selectedProvider}
                  value={model}
                  models={getModelsForProvider(selectedProvider)}
                  fetching={fetchingKey === 'add-form'}
                  onChange={setModel}
                  onFetch={handleFetchForAddForm}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_190px_170px]">
                <div>
                  <label htmlFor="provider-keys-input" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
                    API Key(s), one per line
                  </label>
                  <textarea
                    id="provider-keys-input"
                    rows={2}
                    value={rawKeys}
                    onChange={(e) => setRawKeys(e.target.value)}
                    placeholder={preset.keyHint}
                    spellCheck={false}
                    autoComplete="off"
                    className="font-mono-tabular w-full rounded-[6px] border border-[var(--border-control-elevated)] bg-[var(--bg-elevated)] px-3 py-2 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] sm:text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="provider-thinking-effort" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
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
                  <label htmlFor="provider-label" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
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

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--ink-subtle)]">
                  {preset.corsNote} Keep Thinking Effort on Default for non-reasoning models.
                  {preset.limitsUrl ? (
                    <>
                      {' '}
                      <a
                        href={preset.limitsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[var(--ink-muted)] underline underline-offset-2 hover:text-[var(--ink-primary)]"
                      >
                        Check {preset.label} Limits
                      </a>
                    </>
                  ) : null}
                </p>
                <div className="flex flex-wrap gap-2">
                  {preset.keyPortalUrl ? (
                    <a
                      href={preset.keyPortalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[40px] items-center justify-center rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3.5 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      Get {preset.label} key
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleAddKeys}
                    className="min-h-[40px] rounded-[6px] bg-[var(--accent-fill)] px-4 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
                  >
                    Save Key(s)
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {feedback ? (
            <p role="status" className="mt-3 rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-primary)]">
              {feedback}
            </p>
          ) : null}
        </div>

        <div className="px-5 py-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Stored Keys ({keys.length})
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={keys.length === 0}
                onClick={handleExportJson}
                className="min-h-[36px] rounded-[6px] border border-[var(--border-control)] px-3 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
              >
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="min-h-[36px] rounded-[6px] border border-[var(--border-control)] px-3 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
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
                  className="min-h-[36px] rounded-[6px] border border-[var(--border-control)] px-3 text-xs text-[var(--status-error)] hover:bg-[var(--bg-hover)]"
                >
                  Clear All
                </button>
              ) : null}
            </div>
          </div>

          {keys.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-[8px] border border-dashed border-[var(--border-control)] px-4 py-10 text-center">
              <KeyIcon className="h-6 w-6 text-[var(--ink-subtle)]" />
              <p className="text-sm text-[var(--ink-muted)]">No keys saved yet.</p>
              <p className="text-xs text-[var(--ink-subtle)]">
                Add keys above to enable automatic round-robin generation.
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              {keys.map((entry) => {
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
                        : entry.status === 'no-vision'
                          ? 'Text-only (skipped)'
                          : 'Error';
                const testResult = testMessages[entry.id];
                const rateLimitSummary = formatRateLimitSummary(entry.rateLimit);

                return (
                  <li
                    key={entry.id}
                    className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span className="text-sm font-semibold text-[var(--ink-primary)]">
                          {entry.label}
                        </span>
                        <span className={`font-mono-tabular text-xs font-medium ${statusColor}`}>
                          {statusText}
                        </span>
                        <span className="font-mono-tabular text-xs text-[var(--ink-subtle)]">
                          {maskApiKey(entry.apiKey)}
                        </span>
                        <span className="font-mono-tabular text-xs text-[var(--ink-subtle)]">
                          ok {entry.successCount} / err {entry.errorCount}
                        </span>
                        {rateLimitSummary ? (
                          <span className="font-mono-tabular text-xs text-[var(--status-warning)]">
                            {rateLimitSummary}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <label className="inline-flex min-h-[36px] items-center gap-1.5 px-1 text-xs text-[var(--ink-muted)]">
                          <input
                            type="checkbox"
                            checked={entry.enabled}
                            onChange={(e) => handleUpdateStoredKey(entry.id, { enabled: e.target.checked })}
                            className="h-4 w-4 accent-[#fafafa]"
                          />
                          On
                        </label>
                        <button
                          type="button"
                          disabled={testingId === entry.id}
                          onClick={() => handleTest(entry)}
                          className="min-h-[36px] rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-base)] px-3 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                        >
                          {testingId === entry.id ? 'Testing...' : 'Test'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSaveKeys(keys.filter((k) => k.id !== entry.id))}
                          aria-label={`Remove ${entry.label}`}
                          className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-base)] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--status-error)]"
                        >
                          <TrashIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-[1fr_160px]">
                      <ModelPicker
                        id={`stored-model-${entry.id}`}
                        label={entry.label}
                        hideLabel
                        compact
                        provider={entry.provider}
                        value={entry.model}
                        models={getModelsForProvider(entry.provider)}
                        fetching={fetchingKey === entry.id}
                        onChange={(nextModel) => handleUpdateStoredKey(entry.id, { model: nextModel })}
                        onFetch={() =>
                          void runFetchModels({
                            targetId: entry.id,
                            provider: entry.provider,
                            baseUrl: entry.baseUrl,
                            apiKey: entry.apiKey,
                          })
                        }
                      />

                      <select
                        aria-label={`Thinking effort for ${entry.label}`}
                        value={entry.thinkingEffort ?? 'default'}
                        onChange={(e) =>
                          handleUpdateStoredKey(entry.id, {
                            thinkingEffort: e.target.value as ThinkingEffort,
                          })
                        }
                        className="min-h-[38px] rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-base)] px-2.5 text-base text-[var(--ink-primary)] sm:text-xs"
                      >
                        {THINKING_EFFORT_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.value === 'default' ? 'Effort: Default' : opt.label}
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
                  </li>
                );
              })}
            </ul>
          )}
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
