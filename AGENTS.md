# AGENTS.md

Project instructions for AI coding agents working in `free-metadata-generator`.

## Structure

- `apps/web/`: Standalone client-side metadata generator (Vite + React + TypeScript + Tailwind v4).
- `apps/flow-extension/`: Planned decoupled Manifest V3 extension for Helium and Chrome (Phase 3).
- `.agents/`: Project-local rules and skills (`antislop*`, `reverse-engineer-anything`).

## Rules

- For UI, copy, layout, or code comments, read `DESIGN.md` for visual direction and follow `.agents/skills/antislop/SKILL.md` as the filter (plus matching specialized `antislop-*` skills).
- Keep all Playwright browser binaries inside `.playwright/` (`PLAYWRIGHT_BROWSERS_PATH=$PWD/.playwright`); never install globally.
- Never commit API keys, `.playwright/`, `node_modules/`, or `.tmp-inspect/`.
- Verify changes with `npm run build` and `npm test`, and test UI changes at desktop and mobile widths with local Playwright.
