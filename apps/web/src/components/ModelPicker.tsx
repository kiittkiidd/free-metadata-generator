import { useEffect, useRef, useState } from 'react';
import type { ModelOption, ProviderPresetId } from '../types';
import { formatContextLength, getProviderPreset, isLikelyFreeModel } from '../lib/providers';
import { RefreshIcon } from './Icons';

interface ModelPickerProps {
  id: string;
  label: string;
  hideLabel?: boolean;
  provider: ProviderPresetId;
  value: string;
  models: ModelOption[];
  fetching: boolean;
  onChange: (next: string) => void;
  onFetch: () => void;
  compact?: boolean;
}

export function ModelPicker({
  id,
  label,
  hideLabel = false,
  provider,
  value,
  models,
  fetching,
  onChange,
  onFetch,
  compact = false,
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => {
      menuRef.current?.scrollIntoView({ block: 'nearest' });
    });
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    // Prevent Escape from closing a parent native <dialog> while only dismissing this menu.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const trimmedQuery = query.trim().toLowerCase();
  const filtered = trimmedQuery
    ? models.filter((m) => m.id.toLowerCase().includes(trimmedQuery))
    : models;
  const preset = getProviderPreset(provider);

  const heightCls = compact ? 'min-h-[38px]' : 'min-h-[44px]';
  const inputBg = compact ? 'bg-[var(--bg-base)]' : 'bg-[var(--bg-elevated)]';
  const inputText = compact ? 'sm:text-xs' : 'sm:text-sm';

  return (
    <div ref={rootRef} className="relative min-w-0">
      {!hideLabel ? (
        <label htmlFor={id} className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
          {label}
        </label>
      ) : null}

      <div className="flex items-stretch gap-1.5">
        <input
          id={id}
          type="text"
          aria-label={hideLabel ? label : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Model ID"
          spellCheck={false}
          className={`font-mono-tabular ${heightCls} min-w-0 flex-1 rounded-[6px] border border-[var(--border-control-elevated)] ${inputBg} px-2.5 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] ${inputText}`}
        />
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Open model list for ${label}`}
          onClick={() => {
            setOpen((prev) => !prev);
            setQuery('');
          }}
          className={`${heightCls} shrink-0 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]`}
        >
          List{models.length > 0 ? ` (${models.length})` : ''}
        </button>
        <button
          type="button"
          disabled={fetching}
          onClick={onFetch}
          title="Fetch live models from endpoint"
          aria-label={`Fetch models for ${label}`}
          className={`inline-flex ${heightCls} shrink-0 items-center gap-1 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]`}
        >
          <RefreshIcon className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{fetching ? 'Loading' : 'Fetch'}</span>
        </button>
      </div>

      {open ? (
        <div
          ref={menuRef}
          className="absolute right-0 left-0 z-30 mt-1.5 min-w-[260px] rounded-[8px] border border-[var(--border-control-elevated)] bg-[var(--bg-base)] p-2 shadow-[0_14px_36px_rgba(0,0,0,0.75)]"
        >
          {models.length > 5 ? (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter models..."
              aria-label="Filter available models"
              className="mb-2 min-h-[36px] w-full rounded-[5px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-2.5 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] sm:text-xs"
            />
          ) : null}

          {filtered.length === 0 ? (
            <div className="px-2 py-3 text-xs text-[var(--ink-subtle)]">
              {models.length === 0
                ? 'No models loaded yet. Click Fetch to pull available models from this endpoint.'
                : 'No matching models. You can type a custom ID directly.'}
            </div>
          ) : (
            <ul role="listbox" aria-label={`Models for ${label}`} className="max-h-56 overflow-y-auto">
              {filtered.map((item) => {
                const isFree = item.isFree ?? isLikelyFreeModel(provider, item.id);
                const ctxLabel = formatContextLength(item.contextLength);
                const selected = item.id === value;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onChange(item.id);
                        setOpen(false);
                      }}
                      className={`font-mono-tabular flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[5px] px-2.5 py-1.5 text-left text-xs sm:min-h-[36px] ${
                        selected
                          ? 'bg-[var(--accent-fill)] font-semibold text-[var(--accent-ink)]'
                          : 'text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="min-w-0 truncate">{item.id}</span>
                      <span className="flex shrink-0 items-center gap-2 text-[11px] font-medium">
                        {item.limitNote ? (
                          <span
                            className={
                              selected ? 'text-[var(--accent-ink)]' : 'text-[var(--status-warning)]'
                            }
                          >
                            {item.limitNote}
                          </span>
                        ) : null}
                        {ctxLabel ? (
                          <span
                            className={
                              selected ? 'text-[var(--accent-ink)]' : 'text-[var(--ink-subtle)]'
                            }
                          >
                            {item.limitNote ? `/ ${ctxLabel}` : ctxLabel}
                          </span>
                        ) : null}
                        {isFree ? (
                          <span
                            className={
                              selected ? 'text-[var(--accent-ink)]' : 'text-[var(--status-ready)]'
                            }
                          >
                            {item.limitNote || ctxLabel ? '/ free' : 'free'}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {preset.limitsUrl ? (
            <div className="mt-2 border-t border-[var(--border-hairline)] pt-2 text-[11px] text-[var(--ink-subtle)]">
              API /models omits rate limits. Check exact quota in{' '}
              <a
                href={preset.limitsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--ink-muted)] underline underline-offset-2 hover:text-[var(--ink-primary)]"
              >
                {preset.label} Limits
              </a>
              .
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
