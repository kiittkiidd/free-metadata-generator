# DESIGN.md

Direction for **StockMeta**, a local-first dark stock metadata generator inspired by matte obsidian gallery workspaces (requested by the owner as neutral dark, zero blue/purple).

## Design Read

Reading this as: a single-screen dark workspace tool for microstock contributors (Adobe Stock primary), in a matte monochrome obsidian studio style, dial `ENERGY 1 / RHYTHM 2 / MOTION 1`.

## Dials

- **ENERGY:** `1` (Calm, quiet matte studio so stock photos carry all the color)
- **RHYTHM:** `2` (Fixed left configuration rail + open workspace canvas + structured queue rows)
- **MOTION:** `1` (Hover, focus, and modal transitions only; zero looping animations)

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

Inspected from `cosmosin.io` via local Playwright (`#000000`/`#0A0A0A` base, `#141414` surface, `#1F1F1F` elevated, `#FAFAFA` primary ink, `#C4C4CC` body, `#A1A1A1` muted, crisp white CTA with dark text). Purple planet glow from `cosmosin.io` is intentionally omitted per owner preference ("bukan biru").

### Verified Contrast (via `antislop-human/contrast-check.py`)

- `#F2F1EE` on `#0C0C0C`: `17.32:1` (PASS)
- `#F2F1EE` on `#141414`: `16.31:1` (PASS)
- `#F2F1EE` on `#1C1C1C`: `15.09:1` (PASS)
- `#A8A7A2` on `#141414`: `7.64:1` (PASS)
- `#94938E` on `#141414`: `5.99:1` (PASS)
- `#94938E` on `#1C1C1C`: `5.54:1` (PASS)
- `#0C0C0C` on `#F2F1EE`: `17.32:1` (PASS)
- `#666560` on `#141414`: `3.15:1` (PASS non-text 3:1)
- `#6E6D68` on `#1C1C1C`: `3.29:1` (PASS non-text 3:1)
- `#7AC49A` on `#141414`: `8.94:1` (PASS)
- `#E2B567` on `#141414`: `9.68:1` (PASS)
- `#E58A83` on `#141414`: `7.28:1` (PASS)
- `#E6DFD3` focus ring on `#141414`: `13.91:1` (PASS)

## Typography

- **Sans (`--font-sans`):** `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif`. Reason: zero external CDN/font requests (works offline and respects Helium privacy), crisp legibility on dense metadata forms.
- **Mono (`--font-mono`):** `"SF Mono", ui-monospace, Menlo, Consolas, monospace`. Reason: strictly reserved for filenames, character/keyword counters (`64/200`, `49/49`), byte sizes, and raw CSV preview so tabular digits align cleanly.

## Intentional Decisions (R-31)

- **Why matte obsidian (`#0C0C0C` / `#141414`) with zero blue?** Explicitly requested by the owner; neutral dark lets uploaded stock photographs stand out with zero color cast.
- **Why bone-white (`#F2F1EE`) primary buttons?** Gives unmistakable hierarchy against dark obsidian without falling into neon blue or purple gradients.
- **Why a 3-segment single-screen layout?** Matches the owner's workflow directly: (1) API Keys modal from sidebar, (2) length/keyword/speed controls in sidebar, (3) batch dropzone, Generate All, and Download CSV in the main pane. No marketing hero, no fake stats, no donation banner.
- **Why hairline dividers instead of nested cards?** Keeps the workspace calm and flat (`R-12`, `R-14`). Elevation shadow is used only on open modal dialogs.
- **Why custom inline SVG icons (`16px`/`18px`, geometric strokes)?** Avoids generic AI sparkle/robot glyphs (`R-04`) and avoids importing a full icon library bundle.
- **Identity motif:** Clean tabular counters in mono (`49/49`, `14.2 MB -> 62 KB`) and sharp bone-on-obsidian action buttons paired with flat hairline framing.
- **Motion:** Subtle `120ms` color/opacity transitions on hover, focus, and modal backdrop only; wrapped in `prefers-reduced-motion: no-preference`. Zero infinite pulses.
