import { useEffect, useRef, useState } from 'react';
import type { ApiKeyEntry, AssetItem, CsvPlatform, GenerationSettings } from './types';
import { classifyFile, compressAssetPreview } from './lib/imageProcessor';
import { ApiKeyPool } from './lib/keyPool';
import { buildMetadataPrompt, parseMetadataResponse } from './lib/metadataEngine';
import { callVisionProvider, ProviderRequestError } from './lib/providers';
import { buildCsvChunks, downloadTextFile } from './lib/csv';
import { sortAssetsFailedFirst } from './lib/assetOrder';
import { loadApiKeys, loadSettings, saveApiKeys, saveSettings } from './lib/storage';
import { SpecsStrip } from './components/SpecsStrip';
import { ApiKeysModal } from './components/ApiKeysModal';
import { CsvPreviewModal } from './components/CsvPreviewModal';
import { AssetRow } from './components/AssetRow';
import {
  BrandMark,
  DownloadIcon,
  FileIcon,
  KeyIcon,
  PlayIcon,
  RefreshIcon,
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
  const [specsOpen, setSpecsOpen] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 768,
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Ready. Drop images to begin.');

  const fileInputRef = useRef<HTMLInputElement>(null);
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
    setStatusMessage('Cleared batch. Drop images to begin.');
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

    updateAsset(item.id, {
      status: 'processing',
      error: null,
      processingStartedAt: Date.now(),
      processingNote: 'Waiting for key...',
    });

    for (let attempt = 0; attempt < MAX_KEY_FAILOVERS; attempt++) {
      if (signal.aborted) {
        updateAsset(item.id, {
          status: 'queued',
          processingStartedAt: null,
          processingNote: null,
        });
        return;
      }

      let selected = poolRef.current.acquireNext(Date.now(), triedKeys);
      if (!selected) {
        const waitMs = poolRef.current.getNextWaitMs();
        if (waitMs !== null && waitMs > 0 && waitMs <= 60_000) {
          await waitWithAbort(waitMs, signal, (remainingSec) => {
            updateAsset(item.id, { processingNote: `Cooling down (${remainingSec}s)` });
            setStatusMessage(`All active keys cooling down. Retrying in ${remainingSec}s...`);
          });
          if (signal.aborted) {
            updateAsset(item.id, {
              status: 'queued',
              processingStartedAt: null,
              processingNote: null,
            });
            return;
          }
          triedKeys.clear();
          selected = poolRef.current.acquireNext();
          if (selected) {
            setStatusMessage(`Retrying via ${selected.label}...`);
          }
        }
      }

      if (!selected) {
        updateAsset(item.id, {
          status: 'error',
          error: 'No healthy API keys available. Open API Keys to switch model or test keys.',
          processingStartedAt: null,
          processingNote: null,
        });
        return;
      }

      triedKeys.add(selected.id);
      updateAsset(item.id, {
        processingStartedAt: Date.now(),
        processingNote:
          attempt > 0 ? `Retry #${attempt} via ${selected.label}` : `via ${selected.label}`,
      });
      try {
        let latestRateLimit = null;
        const rawText = await callVisionProvider({
          key: selected,
          prompt,
          imageBase64: item.previewBase64,
          imageMime: item.previewMime,
          expectJson: true,
          signal,
          onRateLimit: (rl) => {
            latestRateLimit = rl;
            poolRef.current.updateRateLimit(selected.id, rl);
          },
        });

        poolRef.current.markSuccess(selected.id, latestRateLimit);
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
          processingStartedAt: null,
          processingNote: null,
        });
        return;
      } catch (err) {
        if (signal.aborted) {
          updateAsset(item.id, {
            status: 'queued',
            processingStartedAt: null,
            processingNote: null,
          });
          return;
        }

        const providerErr = err instanceof ProviderRequestError ? err : null;
        const statusCode = providerErr?.statusCode;
        const retryAfterMs = providerErr?.retryAfterMs;
        const noVision = providerErr?.isModelIncompatible === true;
        const isTimeout = providerErr?.isTimeout === true;
        const message = err instanceof Error ? err.message : 'Request failed.';
        poolRef.current.markFailure(selected.id, {
          statusCode,
          retryAfterMs,
          message,
          noVision,
          isTimeout,
          rateLimit: providerErr?.rateLimit,
        });
        setKeys(poolRef.current.snapshot());

        const retryable =
          noVision ||
          isTimeout ||
          statusCode === 429 ||
          (statusCode !== undefined && statusCode >= 500) ||
          statusCode === 401 ||
          statusCode === 403;
        if (!retryable || attempt === MAX_KEY_FAILOVERS - 1) {
          updateAsset(item.id, {
            status: 'error',
            error: `${selected.label}: ${message}`,
            usedKeyLabel: selected.label,
            processingStartedAt: null,
            processingNote: null,
          });
          return;
        }
      } finally {
        poolRef.current.release(selected.id);
      }
    }
  }

  async function runBatch(targets: AssetItem[], label: string, allowAutoRetry = false) {
    if (targets.length === 0) return;

    if (poolRef.current.getEnabledCount() === 0) {
      setStatusMessage('Add at least one working vision API key before generating.');
      setApiModalOpen(true);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsRunning(true);

    let completed = 0;
    let cursor = 0;
    const workerCount = Math.min(settingsRef.current.processingSpeed, targets.length);
    setStatusMessage(`${label}: 0/${targets.length} (${workerCount} worker)...`);

    const workers = Array.from({ length: workerCount }, async () => {
      while (!controller.signal.aborted) {
        const index = cursor++;
        if (index >= targets.length) return;
        await processOneAsset(targets[index], controller.signal);
        completed += 1;
        if (!controller.signal.aborted) {
          setStatusMessage(`${label}: ${completed}/${targets.length}...`);
        }
      }
    });

    await Promise.all(workers);

    if (
      !controller.signal.aborted &&
      allowAutoRetry &&
      settingsRef.current.autoRetryFailed
    ) {
      const failedTargets = assetsRef.current.filter((a) => a.status === 'error');
      const hasUsableOrCooling =
        poolRef.current.getUsableCount() > 0 ||
        (poolRef.current.getNextWaitMs() !== null && (poolRef.current.getNextWaitMs() ?? 0) <= 60_000);

      if (failedTargets.length > 0 && hasUsableOrCooling) {
        const cooldownMs = poolRef.current.getNextWaitMs();
        const waitMs = cooldownMs !== null && cooldownMs > 0 ? Math.min(cooldownMs, 60_000) : 3_000;
        await waitWithAbort(waitMs, controller.signal, (remainingSec) => {
          setStatusMessage(`Auto-retrying ${failedTargets.length} failed item(s) in ${remainingSec}s...`);
        });

        if (!controller.signal.aborted) {
          const retryTargets = assetsRef.current.filter((a) => a.status === 'error');
          if (retryTargets.length > 0) {
            let retried = 0;
            let retryCursor = 0;
            const retryWorkers = Math.min(settingsRef.current.processingSpeed, retryTargets.length);
            setStatusMessage(`Auto-retrying failed: 0/${retryTargets.length}...`);
            await Promise.all(
              Array.from({ length: retryWorkers }, async () => {
                while (!controller.signal.aborted) {
                  const idx = retryCursor++;
                  if (idx >= retryTargets.length) return;
                  await processOneAsset(retryTargets[idx], controller.signal);
                  retried += 1;
                  if (!controller.signal.aborted) {
                    setStatusMessage(`Auto-retrying failed: ${retried}/${retryTargets.length}...`);
                  }
                }
              }),
            );
          }
        }
      }
    }

    setIsRunning(false);
    abortRef.current = null;

    if (controller.signal.aborted) {
      setStatusMessage(`Stopped after ${completed}/${targets.length}.`);
    } else {
      const failedNow = assetsRef.current.filter((a) => a.status === 'error').length;
      setStatusMessage(
        failedNow > 0
          ? `${label} finished (${completed}/${targets.length}). ${failedNow} failed (moved to top).`
          : `${label} finished (${completed}/${targets.length}).`,
      );
    }
  }

  function handleGenerateQueued() {
    const targets = assetsRef.current.filter((item) => item.status === 'queued');
    if (targets.length === 0) {
      setStatusMessage('No queued files left.');
      return;
    }
    void runBatch(targets, 'Generating', true);
  }

  function handleRetryFailed() {
    const targets = assetsRef.current.filter((item) => item.status === 'error');
    if (targets.length === 0) return;
    void runBatch(targets, 'Retrying failed');
  }

  function handleRegenerateOne(id: string) {
    const item = assetsRef.current.find((a) => a.id === id);
    if (!item || item.status === 'unsupported' || item.status === 'compressing') return;
    void runBatch([item], 'Retrying');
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

  const activeKeyCount = keys.filter(
    (k) => k.enabled && k.status !== 'invalid' && k.status !== 'no-vision',
  ).length;
  const displayAssets = sortAssetsFailedFirst(assets);
  const failedAssets = displayAssets.filter((a) => a.status === 'error');
  const otherAssets = displayAssets.filter((a) => a.status !== 'error');
  const queuedCount = assets.filter((a) => a.status === 'queued').length;
  const errorCount = failedAssets.length;
  const doneCount = assets.filter((a) => a.status === 'done').length;
  const readyExportCount = assets.filter(
    (a) => a.status === 'done' || a.title.trim() || a.keywords.length > 0,
  ).length;
  const specsSummary = `${Math.min(settings.minTitleLength, settings.maxTitleLength)}-${Math.max(settings.minTitleLength, settings.maxTitleLength)}ch / ${settings.keywordsCount}kw / ${settings.processingSpeed}x`;

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-base)] text-[var(--ink-primary)]">
      <header className="sticky top-0 z-20 border-b border-[var(--border-hairline)] bg-[var(--bg-base)]">
        <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <BrandMark className="h-[22px] w-[22px] shrink-0" />
              <h1 className="text-base font-semibold tracking-tight text-[var(--ink-primary)] sm:text-lg">
                StockMeta
              </h1>
            </div>
            <div
              className="inline-flex rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5"
              role="radiogroup"
              aria-label="CSV export format"
            >
              {(
                [
                  { id: 'adobe', label: 'Adobe Stock' },
                  { id: 'general', label: 'General' },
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
                    className={`min-h-[34px] rounded-[4px] px-3 text-xs font-medium ${
                      active
                        ? 'bg-[var(--accent-fill)] font-semibold text-[var(--accent-ink)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={specsOpen}
              onClick={() => setSpecsOpen((prev) => !prev)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
            >
              <SlidersIcon className="h-3.5 w-3.5" />
              <span className="font-mono-tabular hidden sm:inline">{specsSummary}</span>
              <span className="sm:hidden">Specs</span>
            </button>

            <button
              type="button"
              onClick={() => setApiModalOpen(true)}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-[6px] px-3.5 text-xs font-semibold ${
                activeKeyCount === 0
                  ? 'bg-[var(--accent-fill)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]'
                  : 'border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <KeyIcon className="h-3.5 w-3.5" />
              <span className="font-mono-tabular">
                {keys.length === 0 ? 'Add API Keys' : `API Keys (${activeKeyCount}/${keys.length})`}
              </span>
            </button>
          </div>
        </div>
      </header>

      <SpecsStrip open={specsOpen} settings={settings} onUpdateSettings={updateSettings} />

      <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-5 px-4 py-6 sm:px-6">
        <section
          aria-label="Batch intake"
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
          className={`flex flex-col items-start justify-between gap-4 rounded-[10px] border border-dashed px-5 py-5 sm:flex-row sm:items-center ${
            isDragging
              ? 'border-[var(--accent-fill)] bg-[var(--bg-hover)]'
              : 'border-[var(--border-control)] bg-[var(--bg-surface)]'
          } ${assets.length === 0 ? 'py-10' : 'py-4'}`}
        >
          <div className="min-w-0">
            <p className="text-base font-medium text-[var(--ink-primary)]">
              Drop images or videos to generate metadata
            </p>
            <p className="mt-1 text-xs text-[var(--ink-subtle)]">
              Resized locally to {settings.previewMaxEdge}px JPEG before calling your API keys. Original files never leave your device.
              {' '}
              <span className="font-mono-tabular text-[var(--ink-muted)]">
                JPG, PNG, WEBP, SVG, GIF, MP4, MOV, WEBM
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-[6px] bg-[var(--accent-fill)] px-5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
          >
            <UploadIcon className="h-4 w-4" />
            Browse Files
          </button>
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
        </section>

        <section
          aria-label="Batch actions"
          className="flex flex-col gap-3 border-y border-[var(--border-hairline)] py-3.5 lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-4 gap-y-1">
            <p role="status" className="font-mono-tabular text-xs text-[var(--ink-muted)]">
              {statusMessage}
            </p>
            {assets.length > 0 ? (
              <p className="font-mono-tabular text-xs text-[var(--ink-subtle)]">
                {doneCount} done / {queuedCount} queued
                {errorCount > 0 ? (
                  <span className="text-[var(--status-error)]"> / {errorCount} failed</span>
                ) : null}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <label className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink-muted)] sm:min-h-[42px]">
              <input
                type="checkbox"
                checked={settings.autoRetryFailed}
                onChange={(e) => updateSettings({ autoRetryFailed: e.target.checked })}
                className="h-4 w-4 accent-[#fafafa]"
              />
              Auto-retry failed
            </label>

            <button
              type="button"
              disabled={assets.length === 0}
              onClick={handleClearBatch}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-sm text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
            >
              <TrashIcon />
              Clear
            </button>

            {isRunning ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[6px] border border-[var(--status-error)] bg-[var(--bg-elevated)] px-3.5 text-sm font-semibold text-[var(--status-error)] hover:bg-[var(--bg-hover)]"
              >
                <StopIcon />
                Stop
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={queuedCount === 0}
                  onClick={handleGenerateQueued}
                  className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-[6px] px-3.5 text-sm font-semibold ${
                    queuedCount > 0
                      ? 'bg-[var(--accent-fill)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]'
                      : 'border border-[var(--border-control)] bg-[var(--bg-elevated)] text-[var(--ink-subtle)]'
                  }`}
                >
                  <PlayIcon />
                  Generate{queuedCount > 0 ? ` (${queuedCount})` : ''}
                </button>
                {errorCount > 0 ? (
                  <button
                    type="button"
                    onClick={handleRetryFailed}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[6px] border border-[var(--status-warning)] bg-[var(--bg-elevated)] px-3 text-sm font-semibold text-[var(--status-warning)] hover:bg-[var(--bg-hover)]"
                  >
                    <RefreshIcon />
                    Retry Failed ({errorCount})
                  </button>
                ) : null}
              </>
            )}

            <button
              type="button"
              disabled={readyExportCount === 0}
              onClick={() => setCsvModalOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-sm text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
            >
              <FileIcon />
              Preview CSV
            </button>

            <button
              type="button"
              disabled={readyExportCount === 0}
              onClick={handleQuickDownloadCsv}
              className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-[6px] px-3.5 text-sm font-semibold ${
                !isRunning && queuedCount === 0 && errorCount === 0 && readyExportCount > 0
                  ? 'bg-[var(--accent-fill)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]'
                  : 'border border-[var(--border-control)] bg-[var(--bg-elevated)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <DownloadIcon />
              Download CSV
            </button>
          </div>
        </section>

        {assets.length > 0 ? (
          <section aria-label="Batch queue" className="flex flex-col gap-5">
            {failedAssets.length > 0 ? (
              <div className="rounded-[10px] border border-[var(--status-error)]/60 bg-[var(--bg-surface)] px-4 py-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
                  <p className="font-mono-tabular text-xs font-semibold text-[var(--status-error)]">
                    Failed ({failedAssets.length}) - pinned to top
                  </p>
                  {!isRunning ? (
                    <button
                      type="button"
                      onClick={handleRetryFailed}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[var(--status-warning)] bg-[var(--bg-elevated)] px-3.5 text-xs font-semibold text-[var(--status-warning)] hover:bg-[var(--bg-hover)] sm:min-h-[36px]"
                    >
                      <RefreshIcon className="h-3.5 w-3.5" />
                      Retry Failed ({failedAssets.length})
                    </button>
                  ) : null}
                </div>
                <div className="divide-y divide-[var(--border-hairline)]">
                  {failedAssets.map((item) => (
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
                </div>
              </div>
            ) : null}

            {otherAssets.length > 0 ? (
              <div className="divide-y divide-[var(--border-hairline)]">
                {otherAssets.map((item) => (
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
              </div>
            ) : null}
          </section>
        ) : null}
      </main>

      <footer className="border-t border-[var(--border-hairline)] px-4 py-3 text-xs text-[var(--ink-subtle)] sm:px-6">
        <div className="mx-auto w-full max-w-[1200px]">
          Runs locally in your browser. API keys stay in localStorage and go only to the endpoint you configure.
        </div>
      </footer>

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

function waitWithAbort(
  ms: number,
  signal: AbortSignal,
  onTick?: (remainingSec: number) => void,
): Promise<void> {
  return new Promise((resolve) => {
    const endAt = Date.now() + ms;
    let tickTimer: ReturnType<typeof setInterval> | null = null;

    const finish = () => {
      clearTimeout(timer);
      if (tickTimer) clearInterval(tickTimer);
      signal.removeEventListener('abort', finish);
      resolve();
    };

    const emitTick = () => {
      if (!onTick) return;
      const remainingSec = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      if (remainingSec > 0) onTick(remainingSec);
    };

    emitTick();
    if (onTick && ms >= 1_000) {
      tickTimer = setInterval(emitTick, 1_000);
    }

    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
}
