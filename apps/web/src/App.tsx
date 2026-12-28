import { useEffect, useRef, useState } from 'react';
import type { ApiKeyEntry, AssetItem, CsvPlatform, GenerationSettings } from './types';
import { classifyFile, compressAssetPreview } from './lib/imageProcessor';
import { ApiKeyPool } from './lib/keyPool';
import { buildMetadataPrompt, parseMetadataResponse } from './lib/metadataEngine';
import { callVisionProvider, ProviderRequestError } from './lib/providers';
import { buildCsvChunks, downloadTextFile } from './lib/csv';
import { loadApiKeys, loadSettings, saveApiKeys, saveSettings } from './lib/storage';
import { Sidebar } from './components/Sidebar';
import { ApiKeysModal } from './components/ApiKeysModal';
import { CsvPreviewModal } from './components/CsvPreviewModal';
import { AssetRow } from './components/AssetRow';
import {
  DownloadIcon,
  FileIcon,
  KeyIcon,
  PlayIcon,
  SlidersIcon,
  StopIcon,
  TrashIcon,
  UploadIcon,
} from './components/Icons';

const MAX_KEY_FAILOVERS = 4;

export function App() {
  const [keys, setKeys] = useState<ApiKeyEntry[]>(() => loadApiKeys());
  const [settings, setSettings] = useState<GenerationSettings>(() => loadSettings());
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [apiModalOpen, setApiModalOpen] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Ready. Drop images to start.');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mobileSettingsBtnRef = useRef<HTMLButtonElement>(null);
  const poolRef = useRef<ApiKeyPool>(new ApiKeyPool(keys));
  const abortRef = useRef<AbortController | null>(null);
  const assetsRef = useRef<AssetItem[]>(assets);
  const settingsRef = useRef<GenerationSettings>(settings);

  useEffect(() => {
    assetsRef.current = assets;
  }, [assets]);

  useEffect(() => {
    settingsRef.current = settings;
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    poolRef.current.updateEntries(keys);
    saveApiKeys(keys);
  }, [keys]);

  useEffect(() => {
    if (!mobileSettingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileSettingsOpen(false);
        mobileSettingsBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileSettingsOpen]);

  function updateSettings(patch: Partial<GenerationSettings>) {
    setSettings((prev) => ({ ...prev, ...patch }));
  }

  function updateAsset(id: string, patch: Partial<AssetItem>) {
    setAssets((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  async function ingestFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const newItems: AssetItem[] = incoming.map((file) => {
      const kind = classifyFile(file);
      return {
        id: crypto.randomUUID(),
        file,
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        originalSize: file.size,
        compressedSize: null,
        width: null,
        height: null,
        previewUrl: null,
        previewBase64: null,
        previewMime: 'image/jpeg',
        status: kind === 'unsupported' ? 'unsupported' : 'compressing',
        error:
          kind === 'unsupported'
            ? 'EPS/AI/PDF cannot be previewed directly in browser. Drop a JPG preview with the matching filename.'
            : null,
        usedKeyLabel: null,
        title: '',
        description: '',
        keywords: [],
        category: null,
        releases: '',
      };
    });

    setAssets((prev) => [...prev, ...newItems]);
    setStatusMessage(`Compressing ${newItems.length} file(s) locally...`);

    const maxEdge = settingsRef.current.previewMaxEdge;
    await Promise.all(
      newItems
        .filter((item) => item.status === 'compressing')
        .map(async (item) => {
          try {
            const compressed = await compressAssetPreview(item.id, item.file, maxEdge, 0.78);
            updateAsset(item.id, {
              compressedSize: compressed.compressedSize,
              width: compressed.width,
              height: compressed.height,
              previewUrl: compressed.previewUrl,
              previewBase64: compressed.base64,
              previewMime: compressed.mimeType,
              status: 'queued',
              error: null,
            });
          } catch (err) {
            updateAsset(item.id, {
              status: 'error',
              error: err instanceof Error ? err.message : 'Failed to compress preview.',
            });
          }
        }),
    );

    setStatusMessage(`Added ${newItems.length} file(s). Ready to generate.`);
  }

  function handleClearBatch() {
    abortRef.current?.abort();
    setIsRunning(false);
    for (const item of assetsRef.current) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    setAssets([]);
    setStatusMessage('Cleared batch. Drop images to start.');
  }

  function handleRemoveAsset(id: string) {
    const target = assetsRef.current.find((a) => a.id === id);
    if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
    setAssets((prev) => prev.filter((item) => item.id !== id));
  }

  async function processOneAsset(item: AssetItem, signal: AbortSignal): Promise<void> {
    if (!item.previewBase64) {
      updateAsset(item.id, { status: 'error', error: 'Missing local preview image.' });
      return;
    }

    const currentSettings = settingsRef.current;
    const prompt = buildMetadataPrompt(currentSettings);
    const triedKeys = new Set<string>();

    updateAsset(item.id, { status: 'processing', error: null });

    for (let attempt = 0; attempt < MAX_KEY_FAILOVERS; attempt++) {
      if (signal.aborted) {
        updateAsset(item.id, { status: 'queued' });
        return;
      }

      let selected = poolRef.current.acquireNext(Date.now(), triedKeys);
      if (!selected) {
        const waitMs = poolRef.current.getNextWaitMs();
        if (waitMs !== null && waitMs > 0 && waitMs <= 60_000) {
          setStatusMessage(`All active keys cooling down. Waiting ${Math.ceil(waitMs / 1000)}s...`);
          await waitWithAbort(waitMs, signal);
          if (signal.aborted) {
            updateAsset(item.id, { status: 'queued' });
            return;
          }
          triedKeys.clear();
          selected = poolRef.current.acquireNext();
        }
      }

      if (!selected) {
        updateAsset(item.id, {
          status: 'error',
          error: 'No healthy API keys available. Check API Keys settings.',
        });
        return;
      }

      triedKeys.add(selected.id);
      try {
        const rawText = await callVisionProvider({
          key: selected,
          prompt,
          imageBase64: item.previewBase64,
          imageMime: item.previewMime,
          expectJson: true,
          signal,
        });

        poolRef.current.markSuccess(selected.id);
        setKeys(poolRef.current.snapshot());

        const parsed = parseMetadataResponse(rawText, currentSettings);
        updateAsset(item.id, {
          status: 'done',
          title: parsed.title,
          description: parsed.description,
          keywords: parsed.keywords,
          category: parsed.category,
          usedKeyLabel: selected.label,
          error: null,
        });
        return;
      } catch (err) {
        if (signal.aborted) {
          updateAsset(item.id, { status: 'queued' });
          return;
        }

        const statusCode = err instanceof ProviderRequestError ? err.statusCode : undefined;
        const retryAfterMs = err instanceof ProviderRequestError ? err.retryAfterMs : undefined;
        const message = err instanceof Error ? err.message : 'Request failed.';
        poolRef.current.markFailure(selected.id, { statusCode, retryAfterMs, message });
        setKeys(poolRef.current.snapshot());

        const retryable = statusCode === 429 || (statusCode !== undefined && statusCode >= 500) || statusCode === 401 || statusCode === 403;
        if (!retryable || attempt === MAX_KEY_FAILOVERS - 1) {
          updateAsset(item.id, {
            status: 'error',
            error: `${selected.label}: ${message}`,
            usedKeyLabel: selected.label,
          });
          return;
        }
      } finally {
        poolRef.current.release(selected.id);
      }
    }
  }

  async function runBatch(targets: AssetItem[]) {
    if (targets.length === 0) {
      setStatusMessage('No queued or failed files to generate.');
      return;
    }

    if (poolRef.current.getEnabledCount() === 0) {
      setStatusMessage('Add at least one API key before generating.');
      setApiModalOpen(true);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsRunning(true);

    let completed = 0;
    let cursor = 0;
    const workerCount = Math.min(settingsRef.current.processingSpeed, targets.length);
    setStatusMessage(`Processing ${targets.length} file(s) with ${workerCount} worker(s)...`);

    const workers = Array.from({ length: workerCount }, async () => {
      while (!controller.signal.aborted) {
        const index = cursor++;
        if (index >= targets.length) return;
        await processOneAsset(targets[index], controller.signal);
        completed += 1;
        if (!controller.signal.aborted) {
          setStatusMessage(`Processed ${completed}/${targets.length} file(s)...`);
        }
      }
    });

    await Promise.all(workers);
    setIsRunning(false);
    abortRef.current = null;

    if (controller.signal.aborted) {
      setStatusMessage(`Stopped after ${completed}/${targets.length} file(s).`);
    } else {
      setStatusMessage(`Finished batch (${completed}/${targets.length}).`);
    }
  }

  function handleGenerateAll() {
    const targets = assetsRef.current.filter(
      (item) => item.status === 'queued' || item.status === 'error',
    );
    void runBatch(targets);
  }

  function handleRegenerateOne(id: string) {
    const item = assetsRef.current.find((a) => a.id === id);
    if (!item || item.status === 'unsupported' || item.status === 'compressing') return;
    void runBatch([item]);
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleQuickDownloadCsv() {
    const currentSettings = settingsRef.current;
    const readyRows = assetsRef.current.filter(
      (a) => a.status === 'done' || a.title.trim() || a.keywords.length > 0,
    );
    if (readyRows.length === 0) {
      setStatusMessage('No metadata ready to export yet.');
      return;
    }
    const chunks = buildCsvChunks(readyRows, currentSettings.platform, currentSettings.useBom);
    chunks.forEach((chunk, index) => {
      setTimeout(() => downloadTextFile(chunk.name, chunk.content), index * 150);
    });
    setStatusMessage(
      `Downloaded ${chunks.length === 1 ? chunks[0].name : `${chunks.length} CSV files`} (${readyRows.length} rows).`,
    );
  }

  const activeKeyCount = keys.filter((k) => k.enabled && k.status !== 'invalid').length;
  const readyExportCount = assets.filter(
    (a) => a.status === 'done' || a.title.trim() || a.keywords.length > 0,
  ).length;
  const pendingCount = assets.filter((a) => a.status === 'queued' || a.status === 'error').length;

  return (
    <div className="flex min-h-dvh bg-[var(--bg-base)] text-[var(--ink-primary)]">
      <Sidebar
        settings={settings}
        activeKeyCount={activeKeyCount}
        totalKeyCount={keys.length}
        mobileOpen={mobileSettingsOpen}
        onCloseMobile={() => {
          setMobileSettingsOpen(false);
          mobileSettingsBtnRef.current?.focus();
        }}
        onOpenApiKeys={() => {
          setMobileSettingsOpen(false);
          setApiModalOpen(true);
        }}
        onUpdateSettings={updateSettings}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              ref={mobileSettingsBtnRef}
              type="button"
              onClick={() => setMobileSettingsOpen(true)}
              aria-expanded={mobileSettingsOpen}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)] lg:hidden"
            >
              <SlidersIcon />
              <span>Settings</span>
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-[var(--ink-primary)] sm:text-xl">
                Stock Metadata Generator
              </h1>
              <p className="text-xs text-[var(--ink-subtle)]">
                Local preview compression, multi-key round-robin, and Adobe Stock CSV export.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setApiModalOpen(true)}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
          >
            <KeyIcon />
            <span className="font-mono-tabular">
              {activeKeyCount === 0 ? 'No keys' : `${activeKeyCount} active`}
            </span>
          </button>
        </header>

        <main className="mx-auto flex w-full max-w-[1040px] flex-1 flex-col gap-5 px-4 py-6 sm:px-6 lg:px-8">
          {keys.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
              <p className="text-sm text-[var(--ink-muted)]">
                Add one or more Gemini, OpenRouter, OpenAI, Groq, Mistral, or custom OpenAI-compatible API keys to start generating.
              </p>
              <button
                type="button"
                onClick={() => setApiModalOpen(true)}
                className="min-h-[40px] shrink-0 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3.5 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
              >
                Open API Keys
              </button>
            </div>
          ) : null}

          <section aria-label="Upload workspace" className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-medium text-[var(--ink-primary)]">Export Format</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="CSV export format">
                {(
                  [
                    { id: 'adobe', label: 'Adobe Stock' },
                    { id: 'general', label: 'General (+Description)' },
                  ] as const satisfies readonly { id: CsvPlatform; label: string }[]
                ).map((item) => {
                  const active = settings.platform === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updateSettings({ platform: item.id })}
                      className={`min-h-[40px] rounded-[6px] border px-3.5 text-sm ${
                        active
                          ? 'border-[var(--accent-fill)] bg-[var(--accent-fill)] font-semibold text-[var(--accent-ink)]'
                          : 'border-[var(--border-control)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                void ingestFiles(e.dataTransfer.files);
              }}
              className={`flex flex-col items-center justify-center rounded-[8px] border border-dashed px-4 py-10 text-center ${
                isDragging
                  ? 'border-[var(--accent-fill)] bg-[var(--bg-hover)]'
                  : 'border-[var(--border-control)] bg-[var(--bg-base)]'
              }`}
            >
              <UploadIcon className="h-7 w-7 text-[var(--ink-muted)]" />
              <p className="mt-3 text-base font-medium text-[var(--ink-primary)]">
                Drop images or videos here
              </p>
              <p className="mt-1 max-w-md text-xs text-[var(--ink-subtle)]">
                Files stay on your device. Previews resize locally to {settings.previewMaxEdge}px JPEG before calling your API provider.
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[var(--accent-fill)] px-5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
              >
                <UploadIcon className="h-4 w-4" />
                Browse Files
              </button>
              <p className="font-mono-tabular mt-3 text-xs text-[var(--ink-subtle)]">
                JPG, PNG, WEBP, SVG, GIF, MP4, MOV, WEBM
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,video/mp4,video/quicktime,video/webm"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void ingestFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            <div className="mt-4 flex flex-col gap-3 border-t border-[var(--border-hairline)] pt-4 xl:flex-row xl:items-center xl:justify-between">
              <p role="status" className="font-mono-tabular text-xs text-[var(--ink-muted)]">
                {statusMessage}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={assets.length === 0}
                  onClick={handleClearBatch}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3.5 text-sm text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <TrashIcon />
                  Clear
                </button>
                {isRunning ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[var(--status-error)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--status-error)] hover:bg-[var(--bg-hover)]"
                  >
                    <StopIcon />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={pendingCount === 0}
                    onClick={handleGenerateAll}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-4 text-sm font-semibold ${
                      pendingCount > 0
                        ? 'bg-[var(--accent-fill)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]'
                        : 'border border-[var(--border-control)] bg-[var(--bg-elevated)] text-[var(--ink-subtle)]'
                    }`}
                  >
                    <PlayIcon />
                    Generate All{pendingCount > 0 ? ` (${pendingCount})` : ''}
                  </button>
                )}
                <button
                  type="button"
                  disabled={readyExportCount === 0}
                  onClick={() => setCsvModalOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3.5 text-sm text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <FileIcon />
                  Preview CSV
                </button>
                <button
                  type="button"
                  disabled={readyExportCount === 0}
                  onClick={handleQuickDownloadCsv}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3.5 text-sm font-semibold ${
                    !isRunning && pendingCount === 0 && readyExportCount > 0
                      ? 'bg-[var(--accent-fill)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]'
                      : 'border border-[var(--border-control)] bg-[var(--bg-elevated)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <DownloadIcon />
                  Download CSV
                </button>
              </div>
            </div>
          </section>

          {assets.length > 0 ? (
            <section aria-label="Batch queue" className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] py-3">
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  Queue ({assets.length})
                </h2>
                <p className="font-mono-tabular text-xs text-[var(--ink-subtle)]">
                  {readyExportCount} ready to export / {pendingCount} pending
                </p>
              </div>
              {assets.map((item) => (
                <AssetRow
                  key={item.id}
                  item={item}
                  platform={settings.platform}
                  isRunning={isRunning}
                  onChange={updateAsset}
                  onRegenerate={handleRegenerateOne}
                  onRemove={handleRemoveAsset}
                />
              ))}
            </section>
          ) : null}
        </main>

        <footer className="border-t border-[var(--border-hairline)] px-4 py-3 text-xs text-[var(--ink-subtle)] sm:px-6 lg:px-8">
          Runs locally in your browser. API keys stay in localStorage and are sent only to the endpoint you configure.
        </footer>
      </div>

      <ApiKeysModal
        open={apiModalOpen}
        keys={keys}
        onClose={() => setApiModalOpen(false)}
        onSaveKeys={setKeys}
      />

      <CsvPreviewModal
        open={csvModalOpen}
        assets={assets}
        platform={settings.platform}
        useBom={settings.useBom}
        onToggleBom={(useBom) => updateSettings({ useBom })}
        onClose={() => setCsvModalOpen(false)}
      />
    </div>
  );
}

function waitWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
