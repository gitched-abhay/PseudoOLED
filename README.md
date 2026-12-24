# PseudoOLED

PseudoOLED makes an LCD look closer to an OLED. It finds dark areas on the screen and draws pure black rectangles over them. On an LCD the backlight stays on. The overlay only darkens the image. This is a software illusion, not a panel change.

## Requirements

- Windows 10 version 2004 (build 19041) or later, 64-bit. Windows 11 recommended.
- Overlay mode needs `WDA_EXCLUDEFROMCAPTURE`, so older Windows builds are blocked from overlay mode.

## Commands

```bash
npm install
npm run dev        # run the app with hot reload
npm install --save-dev electron   # once, if the Electron binary is missing
node node_modules/electron/install.js
npm test           # unit tests (Vitest)
npm run typecheck  # TypeScript checks for main/preload and renderer
npm run build      # build main, preload and renderer into out/
npm start          # run the built app
npm run bench      # pipeline micro-benchmark on synthetic frames
npm run package    # build NSIS installer + portable exe into release/
```

Live smoke check without clicking the UI (turns the engine on, logs state and metrics, then stops and quits):

```bash
PSEUDO_OLED_SMOKE_MS=9000 npm start
```

Logs go to `%APPDATA%/PseudoOLED/logs/app.log`. Settings go to `%APPDATA%/PseudoOLED/settings.json` with a backup.

## How it works

1. A hidden renderer captures each selected display with `desktopCapturer` + `getUserMedia`.
2. A web worker downsamples the frame and runs the pure TypeScript pipeline: Rec.709 luma, hysteresis threshold, bit-packed morphology, run-length connected components, features and confidence, size/fill filters, merging, bright-hole and exclusion subtraction, temporal smoothing.
3. The main process maps regions to DIP and drives one transparent, click-through, always-on-top `BrowserWindow` per display. Overlays and the dashboard use content protection so capture never sees them.
4. Overlay renderers draw black on a canvas and clear themselves if frames stop for 1.5 s.

## Safety

- Emergency shortcut `Ctrl+Alt+Shift+X` (rebindable in Settings) clears all overlays and pauses the engine. It is registered at app start.
- Tray menu: Open, Stop overlays now, Quit.
- If the last session ended while overlays were active, the app starts in safe mode with overlays off.
- A feedback guard clears overlays for a display if the captured frame collapses to near black right after overlays appear.

## Project layout

- `src/core` pure detection, coordinates, performance helpers (no Electron or DOM).
- `src/main` Electron main: windows, capture coordinator, overlay manager, engine, settings, safety, performance, IPC.
- `src/preload` allowlisted bridge (`window.pseudo`).
- `src/renderer` dashboard (React), overlay page, capture page + worker, test pattern page, styles.
- `src/shared` types, defaults, IPC channel names, frame protocol.
- `tests` Vitest suites; `docs` design, plan, verification and notes.

See `docs/verification.md` for what has been checked on real hardware and what has not.
