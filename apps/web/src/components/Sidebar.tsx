import type { ContentType, GenerationSettings, ProcessingSpeed } from '../types';
import { CloseIcon, KeyIcon } from './Icons';

interface SidebarProps {
  settings: GenerationSettings;
  activeKeyCount: number;
  totalKeyCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenApiKeys: () => void;
  onUpdateSettings: (patch: Partial<GenerationSettings>) => void;
}

export function Sidebar({
  settings,
  activeKeyCount,
  totalKeyCount,
  mobileOpen,
  onCloseMobile,
  onOpenApiKeys,
  onUpdateSettings,
}: SidebarProps) {
  const minTitle = Math.min(settings.minTitleLength, settings.maxTitleLength);
  const maxTitle = Math.max(settings.minTitleLength, settings.maxTitleLength);

  const innerContent = (
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="text-base font-semibold tracking-tight text-[var(--ink-primary)]">
            StockMeta
          </span>
          <p className="text-xs text-[var(--ink-subtle)]">Configuration</p>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close settings panel"
          className="inline-flex h-11 w-11 items-center justify-center rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] text-[var(--ink-primary)] lg:hidden"
        >
          <CloseIcon />
        </button>
      </div>

      <button
        type="button"
        onClick={onOpenApiKeys}
        className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[6px] px-4 text-sm font-semibold ${
          activeKeyCount === 0
            ? 'bg-[var(--accent-fill)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]'
            : 'border border-[var(--border-control)] bg-[var(--bg-elevated)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
        }`}
      >
        <KeyIcon />
        <span>
          {totalKeyCount === 0 ? 'Add API Keys' : `API Keys (${activeKeyCount}/${totalKeyCount} on)`}
        </span>
      </button>

      <div className="flex flex-col gap-4 border-t border-[var(--border-hairline)] pt-5">
        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label htmlFor="min-title-range" className="text-sm text-[var(--ink-muted)]">
              Min Title Length
            </label>
            <span className="font-mono-tabular rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs text-[var(--ink-primary)]">
              {minTitle}
            </span>
          </div>
          <input
            id="min-title-range"
            type="range"
            min={20}
            max={150}
            step={5}
            value={minTitle}
            onChange={(e) => {
              const next = Number(e.target.value);
              onUpdateSettings({
                minTitleLength: next,
                maxTitleLength: Math.max(next, settings.maxTitleLength),
              });
            }}
            className="studio-slider"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label htmlFor="max-title-range" className="text-sm text-[var(--ink-muted)]">
              Max Title Length
            </label>
            <span className="font-mono-tabular rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs text-[var(--ink-primary)]">
              {maxTitle}
            </span>
          </div>
          <input
            id="max-title-range"
            type="range"
            min={40}
            max={200}
            step={5}
            value={maxTitle}
            onChange={(e) => {
              const next = Number(e.target.value);
              onUpdateSettings({
                maxTitleLength: next,
                minTitleLength: Math.min(next, settings.minTitleLength),
              });
            }}
            className="studio-slider"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label htmlFor="desc-length-range" className="text-sm text-[var(--ink-muted)]">
              Description Length
            </label>
            <span className="font-mono-tabular rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs text-[var(--ink-primary)]">
              {settings.descriptionLength}
            </span>
          </div>
          <input
            id="desc-length-range"
            type="range"
            min={50}
            max={300}
            step={10}
            value={settings.descriptionLength}
            onChange={(e) => onUpdateSettings({ descriptionLength: Number(e.target.value) })}
            className="studio-slider"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label htmlFor="keywords-count-range" className="text-sm text-[var(--ink-muted)]">
              Keywords Count
            </label>
            <span className="font-mono-tabular rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs text-[var(--ink-primary)]">
              {settings.keywordsCount}
            </span>
          </div>
          <input
            id="keywords-count-range"
            type="range"
            min={5}
            max={49}
            step={1}
            value={settings.keywordsCount}
            onChange={(e) => onUpdateSettings({ keywordsCount: Number(e.target.value) })}
            className="studio-slider"
          />
        </div>
      </div>

      <div className="flex flex-col gap-4 border-t border-[var(--border-hairline)] pt-5">
        <div>
          <label htmlFor="content-type-select" className="mb-1.5 block text-sm text-[var(--ink-muted)]">
            Content Type
          </label>
          <select
            id="content-type-select"
            value={settings.contentType}
            onChange={(e) => onUpdateSettings({ contentType: e.target.value as ContentType })}
            className="min-h-[44px] w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] sm:text-sm"
          >
            <option value="auto">Auto detect</option>
            <option value="photo">Photo</option>
            <option value="illustration">Illustration</option>
            <option value="vector">Vector</option>
            <option value="video">Video</option>
          </select>
        </div>

        <div>
          <label htmlFor="speed-select" className="mb-1.5 block text-sm text-[var(--ink-muted)]">
            Processing Speed
          </label>
          <select
            id="speed-select"
            value={settings.processingSpeed}
            onChange={(e) =>
              onUpdateSettings({ processingSpeed: Number(e.target.value) as ProcessingSpeed })
            }
            className="min-h-[44px] w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] sm:text-sm"
          >
            <option value={1}>1x (Safe, 1 worker)</option>
            <option value={2}>2x (Fast, 2 workers)</option>
            <option value={4}>4x (Turbo, 4 workers)</option>
          </select>
        </div>

        <div>
          <label htmlFor="preview-edge-select" className="mb-1.5 block text-sm text-[var(--ink-muted)]">
            Local Preview Size
          </label>
          <select
            id="preview-edge-select"
            value={settings.previewMaxEdge}
            onChange={(e) =>
              onUpdateSettings({
                previewMaxEdge: Number(e.target.value) as 512 | 768 | 1024 | 1280,
              })
            }
            className="min-h-[44px] w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] sm:text-sm"
          >
            <option value={512}>512px (Smallest)</option>
            <option value={768}>768px (Balanced)</option>
            <option value={1024}>1024px (Detailed)</option>
            <option value={1280}>1280px (High detail)</option>
          </select>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-[290px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] lg:block">
        {innerContent}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            aria-label="Close settings overlay"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/75"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Configuration settings"
            className="relative z-10 h-full w-[min(320px,90vw)] border-r border-[var(--border-control)] bg-[var(--bg-surface)]"
          >
            {innerContent}
          </aside>
        </div>
      ) : null}
    </>
  );
}
