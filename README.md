# Killaura's TikTok Studio Toolbox

Local Node.js + Socket.IO + Electron toolkit for **TikTok Live Studio** — a fast, reliable, offline-testable alternative to TikFinity.

## Quick Start

```powershell
npm install
npm start
```

Open Dashboard: `http://127.0.0.1:3000/dashboard`

## Overlays (TikTok Live Studio Browser Source)

- Alerts: `http://127.0.0.1:3000/overlay/alerts?mode=vertical` (or `mode=horizontal`)
- TTS & Subtitles: `http://127.0.0.1:3000/overlay/tts?mode=vertical`
- Scoreboard: `http://127.0.0.1:3000/overlay/scoreboard?mode=vertical`
- Chat: `http://127.0.0.1:3000/overlay/chat?mode=vertical`
- Goals: `http://127.0.0.1:3000/overlay/goals?mode=vertical`
- Live Events: `http://127.0.0.1:3000/overlay/events?mode=vertical`

Append `&debug=1` to show connection diagnostics on any overlay.

## Scripts

- `npm start` — Run local server (`127.0.0.1:3000`)
- `npm run dev` — Run with Node `--watch`
- `npm test` — Run unit & integration test suite (`node:test`)
- `npm run electron` — Launch Electron desktop app with System Tray & `F12` global Kill Switch
- `npm run build:win` — Build Windows NSIS installer & portable executable
