import type { ContentType, GenerationSettings, ProcessingSpeed } from '../types';

interface SpecsStripProps {
  open: boolean;
  settings: GenerationSettings;
  onUpdateSettings: (patch: Partial<GenerationSettings>) => void;
}

export function SpecsStrip({ open, settings, onUpdateSettings }: SpecsStripProps) {
  if (!open) return null;

  const minTitle = Math.min(settings.minTitleLength, settings.maxTitleLength);
  const maxTitle = Math.max(settings.minTitleLength, settings.maxTitleLength);
  const isAdobePresetActive =
    settings.platform === 'adobe' &&
    minTitle === 40 &&
    maxTitle === 70 &&
    settings.keywordsCount === 49;

  function applyAdobePreset() {
    onUpdateSettings({
      platform: 'adobe',
      minTitleLength: 40,
      maxTitleLength: 70,
      keywordsCount: 49,
    });
  }

  return (
    <section
      aria-label="Generation specs"
      className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]"
    >
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
          <p className="text-xs text-[var(--ink-subtle)]">
            Adobe Stock spec: filename max 30 chars (must match uploaded file), title 70 chars SEO (200 max), keywords max 49.
          </p>
          <button
            type="button"
            onClick={applyAdobePreset}
            disabled={isAdobePresetActive}
            className="min-h-[44px] shrink-0 rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] sm:min-h-[36px]"
          >
            {isAdobePresetActive ? 'Adobe defaults active' : 'Apply Adobe defaults'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="min-title-range" className="text-xs font-medium text-[var(--ink-muted)]">
                Min Title
              </label>
              <span className="font-mono-tabular text-xs text-[var(--ink-primary)]">{minTitle} ch</span>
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
              <label htmlFor="max-title-range" className="text-xs font-medium text-[var(--ink-muted)]">
                Max Title
              </label>
              <span className="font-mono-tabular text-xs text-[var(--ink-primary)]">{maxTitle} ch</span>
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
              <label htmlFor="desc-length-range" className="text-xs font-medium text-[var(--ink-muted)]">
                Description
              </label>
              <span className="font-mono-tabular text-xs text-[var(--ink-primary)]">
                {settings.descriptionLength} ch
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
              <label htmlFor="keywords-count-range" className="text-xs font-medium text-[var(--ink-muted)]">
                Keywords
              </label>
              <span className="font-mono-tabular text-xs text-[var(--ink-primary)]">
                {settings.keywordsCount}/49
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

        <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-hairline)] pt-4 sm:grid-cols-3">
          <div>
            <label htmlFor="content-type-select" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
              Content Type
            </label>
            <select
              id="content-type-select"
              value={settings.contentType}
              onChange={(e) => onUpdateSettings({ contentType: e.target.value as ContentType })}
              className="min-h-[40px] w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] sm:text-sm"
            >
              <option value="auto">Auto detect</option>
              <option value="photo">Photo</option>
              <option value="illustration">Illustration</option>
              <option value="vector">Vector</option>
              <option value="video">Video</option>
            </select>
          </div>

          <div>
            <label htmlFor="speed-select" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
              Processing Speed
            </label>
            <select
              id="speed-select"
              value={settings.processingSpeed}
              onChange={(e) =>
                onUpdateSettings({ processingSpeed: Number(e.target.value) as ProcessingSpeed })
              }
              className="min-h-[40px] w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] sm:text-sm"
            >
              <option value={1}>1x (Safe, 1 worker)</option>
              <option value={2}>2x (Fast, 2 workers)</option>
              <option value={4}>4x (Turbo, 4 workers)</option>
            </select>
          </div>

          <div>
            <label htmlFor="preview-edge-select" className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">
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
              className="min-h-[40px] w-full rounded-[6px] border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 text-base text-[var(--ink-primary)] sm:text-sm"
            >
              <option value={512}>512px (Smallest)</option>
              <option value={768}>768px (Balanced)</option>
              <option value={1024}>1024px (Detailed)</option>
              <option value={1280}>1280px (High detail)</option>
            </select>
          </div>
        </div>
      </div>
    </section>
  );
}
