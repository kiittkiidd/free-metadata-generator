# DESIGN.md

Direction for **StockMeta**, a local-first dark stock metadata workbench inspired by matte obsidian gallery spaces (neutral dark, zero blue/purple).

## Design Read

Reading this as: a centered, full-width dark studio workbench for microstock contributors (Adobe Stock primary), with a top command bar, collapsible horizontal generation strip, and sleek intake bar (zero left sidebar, zero marketing hero), dial `ENERGY 1 / RHYTHM 2 / MOTION 1`.

## Dials

- **ENERGY:** `1` (Calm matte black/charcoal so uploaded photographs hold all visual color)
- **RHYTHM:** `2` (Slim header + horizontal specs strip + compact intake bar + open proofing rows)
- **MOTION:** `1` (Subtle `120ms` hover, focus, and panel transitions; zero infinite loops)

## Palette Tokens (`:root`)

```css
:root {
  --bg-base: #080808;
  --bg-surface: #121212;
  --bg-elevated: #1c1c1c;
  --bg-hover: #262626;

  --border-hairline: #282828;
  --border-control: #686868;
  --border-control-elevated: #737373;

  --ink-primary: #fafafa;
  --ink-muted: #c4c4cc;
  --ink-subtle: #a1a1a1;

  --accent-fill: #fafafa;
  --accent-ink: #080808;
  --accent-hover: #e4e4e7;

  --status-ready: #7ac49a;
  --status-warning: #e2b567;
  --status-error: #e58a83;
  --focus-ring: #e6dfd3;

  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 10px;
}
```

## Layout Architecture (Original Top-Bar Proofing Workbench)

- **Top Command Header:** `StockMeta` wordmark, segmented export format switch (`Adobe Stock` | `General`), settings summary toggle (`50-90ch / 49kw / 2x`), and `API Keys` status button.
- **Horizontal Specs Strip (collapsible):** Single open-width band directly under the header holding the 4 sliders (`Min Title`, `Max Title`, `Description`, `Keywords`) on row 1 and the 3 selects (`Content Type`, `Processing Speed`, `Local Preview Size`) on row 2. Collapses to one click during batch review.
- **Compact Intake Bar & Batch Controls:** Slim full-width drop bar (`Browse Files` + drag-and-drop) paired with a clean command row separating **`Generate (N)`** (queued only) and **`Retry Failed (M)`** (errors only), plus `Clear`, `Preview CSV`, and `Download CSV`.
- **API Keys Modal:** Top add-key band (collapsed/compact when keys exist) above a **full-width Stored Keys list** so every key row has comfortable horizontal space for an inline searchable **Model ID dropdown** (free models sorted first), **`Fetch`** button, **`Thinking Effort`**, **`Test`**, and **`Remove`**.

## Typography

- **Sans (`--font-sans`):** `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif`. Zero external CDN/font requests for offline speed and privacy.
- **Mono (`--font-mono`):** `"SF Mono", ui-monospace, Menlo, Consolas, monospace`. Reserved strictly for filenames, byte reductions, tabular counters, model IDs, and CSV preview.

## Intentional Decisions (R-31)

- **Why top-bar workbench instead of a left sidebar?** Keeps the layout distinct from FreeMetadata and gives wide horizontal space to image metadata proofing rows and stored API key model selectors.
- **Why matte obsidian (`#080808` / `#121212`) with crisp `#FAFAFA` primary controls?** Explicitly requested by the owner for neutral dark photo proofing without blue/purple casts.
- **Why separate `Generate` and `Retry Failed`?** Prevents accidentally mixing fresh queued items with failed items that need another pass after switching a model or waiting out a rate limit.
- **Why free models sorted first?** Helps contributors pick working zero-cost vision models immediately when testing or replacing a dead model ID.
- **Identity motif:** Tabular mono telemetry chips (`50-90ch / 49kw / 2x`, `41.0 KB -> 3.3 KB`, `55/200`, `8/49`) framed by hairline dividers and crisp monochrome buttons.
