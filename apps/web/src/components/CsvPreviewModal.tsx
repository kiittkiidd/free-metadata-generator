import { useEffect, useRef, useState } from 'react';
import type { AssetItem, CsvPlatform } from '../types';
import { buildCsvChunks, downloadTextFile, validateAssetsForCsv } from '../lib/csv';
import { formatBytes } from '../lib/imageProcessor';
import { CloseIcon, CopyIcon, DownloadIcon } from './Icons';

interface CsvPreviewModalProps {
  open: boolean;
  assets: AssetItem[];
  platform: CsvPlatform;
  useBom: boolean;
  onToggleBom: (next: boolean) => void;
  onClose: () => void;
}

export function CsvPreviewModal({
  open,
  assets,
  platform,
  useBom,
  onToggleBom,
  onClose,
}: CsvPreviewModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const exportable = assets.filter(
    (a) => a.status === 'done' || a.title.trim() || a.keywords.length > 0,
  );
  const chunks = buildCsvChunks(exportable, platform, useBom);
  const issues = validateAssetsForCsv(exportable, platform);
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const firstChunk = chunks[0];

  function handleCopy() {
    if (!firstChunk) return;
    navigator.clipboard.writeText(firstChunk.content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  }

  function handleDownloadAll() {
    chunks.forEach((chunk, index) => {
      setTimeout(() => downloadTextFile(chunk.name, chunk.content), index * 150);
    });
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      aria-labelledby="csv-modal-title"
      className="m-auto w-[min(860px,calc(100vw-24px))] max-h-[90dvh] overflow-y-auto rounded-[10px] border border-[var(--border-control-elevated)] bg-[var(--bg-surface)] p-0 text-[var(--ink-primary)] shadow-[0_24px_64px_rgba(0,0,0,0.65)] backdrop:bg-black/75"
    >
      <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-4">
        <div className="min-w-0">
          <h2 id="csv-modal-title" className="text-lg font-semibold">
            {platform === 'adobe' ? 'Adobe Stock' : 'General'} CSV Preview
          </h2>
          <p className="font-mono-tabular mt-0.5 text-xs text-[var(--ink-subtle)]">
            {exportable.length} rows / {chunks.length} {chunks.length === 1 ? 'file' : 'files'} / {formatBytes(firstChunk?.byteSize ?? 0)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close CSV preview"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border-control)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)]"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="flex flex-col gap-4 p-5">
        {issues.length > 0 ? (
          <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3">
            <p className="text-sm font-medium text-[var(--ink-primary)]">
              Validation: <span className="text-[var(--status-error)]">{errors.length} error(s)</span>,{' '}
              <span className="text-[var(--status-warning)]">{warnings.length} warning(s)</span>
            </p>
            <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-xs text-[var(--ink-muted)]">
              {issues.slice(0, 20).map((issue, i) => (
                <li key={`${issue.assetId}-${issue.field}-${i}`}>
                  <span className={issue.severity === 'error' ? 'text-[var(--status-error)]' : 'text-[var(--status-warning)]'}>
                    [{issue.severity.toUpperCase()}]
                  </span>{' '}
                  <span className="font-mono-tabular text-[var(--ink-primary)]">{issue.filename}</span>: {issue.message}
                </li>
              ))}
              {issues.length > 20 ? <li>...and {issues.length - 20} more</li> : null}
            </ul>
          </div>
        ) : exportable.length > 0 ? (
          <p className="text-sm text-[var(--status-ready)]">
            No validation issues found for {exportable.length} row(s).
          </p>
        ) : (
          <p className="text-sm text-[var(--ink-subtle)]">
            No generated rows ready to export yet. Upload files and run Generate All first.
          </p>
        )}

        <label className="inline-flex min-h-[36px] items-center gap-2 text-sm text-[var(--ink-muted)]">
          <input
            type="checkbox"
            checked={useBom}
            onChange={(e) => onToggleBom(e.target.checked)}
            className="h-4 w-4 accent-[#fafafa]"
          />
          Include UTF-8 BOM (helps Excel detect UTF-8 characters)
        </label>

        <pre className="font-mono-tabular max-h-[320px] overflow-auto rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-base)] p-3.5 text-xs leading-relaxed text-[var(--ink-muted)] whitespace-pre">
          {firstChunk?.content ?? ''}
        </pre>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-hairline)] px-5 py-3">
        <button
          type="button"
          onClick={handleCopy}
          disabled={!firstChunk || exportable.length === 0}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-4 text-sm text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
        >
          <CopyIcon />
          {copied ? 'Copied' : 'Copy CSV'}
        </button>
        <button
          type="button"
          onClick={handleDownloadAll}
          disabled={exportable.length === 0}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] bg-[var(--accent-fill)] px-4 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
        >
          <DownloadIcon />
          Download {chunks.length > 1 ? `${chunks.length} CSV files` : firstChunk?.name ?? 'CSV'}
        </button>
      </div>
    </dialog>
  );
}
