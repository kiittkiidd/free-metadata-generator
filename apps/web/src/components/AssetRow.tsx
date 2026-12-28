import { useEffect, useState } from 'react';
import type { AssetItem, CsvPlatform } from '../types';
import { ADOBE_CATEGORIES } from '../lib/categories';
import { ADOBE_MAX_FILENAME, ADOBE_MAX_KEYWORDS, ADOBE_MAX_TITLE, ADOBE_SOFT_TITLE } from '../lib/csv';
import { formatBytes } from '../lib/imageProcessor';
import { RefreshIcon, TrashIcon } from './Icons';

interface AssetRowProps {
  item: AssetItem;
  platform: CsvPlatform;
  isRunning: boolean;
  onChange: (id: string, patch: Partial<AssetItem>) => void;
  onRegenerate: (id: string) => void;
  onRemove: (id: string) => void;
}

export function AssetRow({
  item,
  platform,
  isRunning,
  onChange,
  onRegenerate,
  onRemove,
}: AssetRowProps) {
  const [kwInput, setKwInput] = useState('');
  const [showDesc, setShowDesc] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (item.status !== 'processing' || !item.processingStartedAt) {
      setElapsedSec(0);
      return;
    }
    const update = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - item.processingStartedAt!) / 1000)));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [item.status, item.processingStartedAt]);

  const statusTone =
    item.status === 'done'
      ? 'text-[var(--status-ready)]'
      : item.status === 'error' || item.status === 'unsupported'
        ? 'text-[var(--status-error)]'
        : item.status === 'processing' || item.status === 'compressing'
          ? 'text-[var(--status-warning)]'
          : 'text-[var(--ink-subtle)]';

  const isCoolingDown =
    item.status === 'processing' && item.processingNote?.startsWith('Cooling down');

  const statusLabel =
    item.status === 'done'
      ? 'Done'
      : item.status === 'processing'
        ? isCoolingDown
          ? item.processingNote!
          : elapsedSec >= 1
            ? `Generating (${elapsedSec}s)`
            : 'Generating'
        : item.status === 'compressing'
          ? 'Compressing'
          : item.status === 'unsupported'
            ? 'Unsupported'
            : item.status === 'error'
              ? 'Error'
              : 'Queued';

  const titleCounterTone =
    item.title.length > ADOBE_MAX_TITLE
      ? 'text-[var(--status-error)]'
      : platform === 'adobe' && item.title.length > ADOBE_SOFT_TITLE
        ? 'text-[var(--status-warning)]'
        : 'text-[var(--ink-subtle)]';

  const kwCounterTone =
    platform === 'adobe' && item.keywords.length > ADOBE_MAX_KEYWORDS
      ? 'text-[var(--status-error)]'
      : 'text-[var(--ink-subtle)]';

  function commitKeywords(raw: string) {
    const incoming = raw
      .split(',')
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean);
    if (incoming.length === 0) return;
    const seen = new Set(item.keywords.map((k) => k.toLowerCase()));
    const next = [...item.keywords];
    for (const word of incoming) {
      if (seen.has(word)) continue;
      seen.add(word);
      next.push(word);
    }
    onChange(item.id, { keywords: next });
    setKwInput('');
  }

  function removeKeyword(target: string) {
    onChange(item.id, { keywords: item.keywords.filter((kw) => kw !== target) });
  }

  const filenameTooLong = platform === 'adobe' && item.filename.length > ADOBE_MAX_FILENAME;

  return (
    <article className="border-b border-[var(--border-hairline)] py-4 first:pt-2 last:border-b-0">
      <div className="flex flex-col gap-4 md:flex-row">
        <div className="flex items-start gap-3 md:w-[216px] md:shrink-0 md:flex-col md:gap-2">
          <div className="w-[104px] shrink-0 overflow-hidden rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] aspect-[4/3] md:w-full">
            {item.previewUrl ? (
              <img
                src={item.previewUrl}
                alt={item.filename}
                width={216}
                height={162}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center px-2 text-center text-xs text-[var(--ink-subtle)]">
                {item.status === 'compressing' ? 'Preparing...' : 'No preview'}
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 md:w-full">
            <p className="font-mono-tabular text-xs font-medium text-[var(--ink-primary)] [overflow-wrap:anywhere]">
              {item.filename}
            </p>
            {filenameTooLong ? (
              <p className="mt-0.5 text-xs text-[var(--status-warning)]">
                {item.filename.length} chars (Adobe recommends 30 max)
              </p>
            ) : null}
            <p className="font-mono-tabular mt-1 text-xs text-[var(--ink-subtle)]">
              {formatBytes(item.originalSize)}
              {item.compressedSize !== null ? ` -> ${formatBytes(item.compressedSize)}` : ''}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className={`font-mono-tabular text-xs font-medium ${statusTone}`}>
                {statusLabel}
              </span>
              {item.status === 'processing' && item.processingNote && !isCoolingDown ? (
                <span className="font-mono-tabular text-xs text-[var(--ink-subtle)]">
                  {item.processingNote}
                </span>
              ) : item.status !== 'processing' && item.usedKeyLabel ? (
                <span className="font-mono-tabular text-xs text-[var(--ink-subtle)]">
                  via {item.usedKeyLabel}
                </span>
              ) : null}
            </div>
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                disabled={isRunning || item.status === 'unsupported' || item.status === 'compressing'}
                onClick={() => onRegenerate(item.id)}
                aria-label={`Regenerate ${item.filename}`}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
              >
                <RefreshIcon className="h-3.5 w-3.5" />
                Retry
              </button>
              <button
                type="button"
                disabled={isRunning && item.status === 'processing'}
                onClick={() => onRemove(item.id)}
                aria-label={`Remove ${item.filename}`}
                className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--status-error)]"
              >
                <TrashIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          {item.error ? (
            <p role="alert" className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--status-error)]">
              {item.error}
            </p>
          ) : null}

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor={`title-${item.id}`} className="text-xs font-medium text-[var(--ink-muted)]">
                Title
              </label>
              <span className={`font-mono-tabular text-xs ${titleCounterTone}`}>
                {item.title.length}/{ADOBE_MAX_TITLE}
              </span>
            </div>
            <input
              id={`title-${item.id}`}
              type="text"
              value={item.title}
              onChange={(e) => onChange(item.id, { title: e.target.value })}
              placeholder="Descriptive title without commas"
              className="min-h-[44px] w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] sm:text-sm"
            />
          </div>

          {platform === 'general' || showDesc ? (
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label htmlFor={`desc-${item.id}`} className="text-xs font-medium text-[var(--ink-muted)]">
                  Description
                </label>
                <span className="font-mono-tabular text-xs text-[var(--ink-subtle)]">
                  {item.description.length} chars
                </span>
              </div>
              <textarea
                id={`desc-${item.id}`}
                rows={2}
                value={item.description}
                onChange={(e) => onChange(item.id, { description: e.target.value })}
                placeholder="Concise description of the visual"
                className="w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 py-2 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] sm:text-sm"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowDesc(true)}
              className="text-xs text-[var(--ink-subtle)] underline underline-offset-2 hover:text-[var(--ink-primary)]"
            >
              Show description field ({item.description.length} chars)
            </button>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor={`kw-${item.id}`} className="text-xs font-medium text-[var(--ink-muted)]">
                Keywords (most important first)
              </label>
              <span className={`font-mono-tabular text-xs ${kwCounterTone}`}>
                {item.keywords.length}/{ADOBE_MAX_KEYWORDS}
              </span>
            </div>

            {item.keywords.length > 0 ? (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {item.keywords.map((kw) => (
                  <span
                    key={kw}
                    className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] pl-2 pr-1 py-0.5 text-xs text-[var(--ink-primary)]"
                  >
                    <span>{kw}</span>
                    <button
                      type="button"
                      onClick={() => removeKeyword(kw)}
                      aria-label={`Remove keyword ${kw}`}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] text-[var(--ink-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                    >
                      &times;
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <div className="flex gap-2">
              <input
                id={`kw-${item.id}`}
                type="text"
                value={kwInput}
                onChange={(e) => setKwInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    commitKeywords(kwInput);
                  }
                }}
                placeholder="Add keyword(s), press Enter or comma"
                className="min-h-[40px] min-w-0 flex-1 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] sm:text-sm"
              />
              <button
                type="button"
                disabled={!kwInput.trim()}
                onClick={() => commitKeywords(kwInput)}
                className="min-h-[40px] shrink-0 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
              >
                Add
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`cat-${item.id}`} className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
                Category (Adobe ID)
              </label>
              <select
                id={`cat-${item.id}`}
                value={item.category ?? ''}
                onChange={(e) =>
                  onChange(item.id, {
                    category: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="min-h-[44px] w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] sm:text-sm"
              >
                <option value="">Unassigned</option>
                {ADOBE_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.id}: {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`rel-${item.id}`} className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
                Releases
              </label>
              <input
                id={`rel-${item.id}`}
                type="text"
                value={item.releases}
                onChange={(e) => onChange(item.id, { releases: e.target.value })}
                placeholder="Release names, comma-separated"
                className="min-h-[44px] w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] sm:text-sm"
              />
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
