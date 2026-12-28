# StockMeta

Free client-side stock metadata generator with local image preview compression, multi-API key round-robin rotation, and Adobe Stock CSV export.

## Features

- **Local preview compression:** Images are resized in the browser (Web Worker + `OffscreenCanvas`, default `768px` JPEG) before calling any AI API. Original files never leave your device. Video files (`MP4`, `MOV`, `WEBM`) extract a single keyframe preview locally.
- **Multi-key round-robin pool:** Add one or multiple API keys per provider (paste one per line) across `Gemini`, `OpenRouter`, `OpenAI`, `Groq`, `Mistral`, or any `Custom` OpenAI-compatible Base URL. Automatically cools down HTTP `429` keys and skips invalid `401`/`403` keys.
- **Live model picker & Thinking Effort:** Fetch available models directly from the provider `/models` endpoint, filter them in a dropdown, or type any custom Model ID manually. Supports per-key `Thinking Effort` (`Default`, `None`, `Minimal`, `Low`, `Medium`, `High`).
- **Adobe Stock CSV export:** Exact column layout (`Filename,Title,Keywords,Category,Releases`), RFC 4180 quoting, Adobe category taxonomy (`1` to `21`), UTF-8 BOM toggle, pre-export validation (30-char filename warning, 70-char SEO hint, 200-char title limit, 49-keyword limit), and automatic chunk splitting at 1 MB or 5,000 rows. Also includes `General (+Description)`.
- **Zero backend:** All API keys and settings stay in browser `localStorage` and are sent only to the provider endpoint you configure.

## Run Locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173/`).

## Build & Test

```bash
npm test
npm run build
```

Production static assets are emitted to `apps/web/dist` with `base: './'`, ready for GitHub Pages.

## Deploy to GitHub Pages

1. Push this repository to GitHub (public repository on GitHub Free for Pages).
2. Open **Settings -> Pages -> Build and deployment -> Source** and select **GitHub Actions**.
3. The included workflow (`.github/workflows/deploy.yml`) runs tests, builds `apps/web/dist`, and publishes automatically on every push to `main`.

## Companion Extension (Download ZIP)

`apps/flow-extension/` is **StockMeta Companion**, a Manifest V3 side-panel extension for Chrome, Helium, and Chromium browsers with two tabs:

- **Flow Queue** (`flow.google.com`): paste or import a CSV of prompts, run them sequentially with a configurable delay and run limit, and pause automatically on errors or verification prompts.
- **Adobe Stock** (`contributor.stock.adobe.com/en/uploads`): helper to check **Created using generative AI tools** and **People and Property are fictional** on selected tiles, via `Select All + Tag Page`, or stepping through tiles. Submitting files always stays manual.

Install without cloning the repo:

1. Download `stockmeta-companion-v0.2.0.zip` from the [Latest Release](https://github.com/kiittkiidd/free-metadata-generator/releases/latest) page and unzip it.
2. Open `chrome://extensions` (or `helium://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted `stockmeta-companion` folder (containing `manifest.json`).

## Privacy

This project runs entirely in the browser. API keys are never transmitted to any developer server. Each user enters and stores their own API keys in their own browser.
