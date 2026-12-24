# Verification record

Date: 2026-12-24. Machine: user's Windows laptop (Windows 11, build 26300), two displays (1920×1080 at 150% and 1440×900 at 100%), Electron 45.8.2, dev run from `out/`.

## Automated checks (run on this machine)

| Check | Result |
|---|---|
| `npm run typecheck` (node + web) | pass |
| `npm test` | 172 tests in 23 files pass (core detection, coordinate mapper, layout, overlay math, pattern math, settings schema/store, engine state machine, overlay manager, safety, capture coordinator, calibration, performance, display manager) |
| `npm run build` | pass (main, preload, renderer, worker) |
| `npm run bench` | 640×360 synthetic frame: p50 about 19 ms, p95 about 34 ms in Node (tsx); 320×180 p50 about 5 ms |
| `PSEUDO_OLED_SMOKE_MS=9000 npm start` | pass: engine enabled, both displays captured (`stream started` for both within about 0.6 s), one overlay window created per display, engine state `running`, overlayCount 1, 19 regions, clean `cleanup complete` |

## Observed live behaviour

- App launch: window "PseudoOLED" appears, log shows `app: start` with `osBuild: 26300, overlaySupported: true`; emergency shortcut `CommandOrControl+Alt+Shift+X` registered.
- Engine off by default after launch, even though the previous session had `enabled: true` in settings.
- First live enable (before fixes): capture started, overlay windows were created, capture watchdog expired once on the second display and retried; then the feedback guard fired on a dark-themed page and put the engine in `fault`, clearing all overlays. This exposed three bugs, all fixed (see `docs/architecture-notes.md`) and re-tested.
- After fixes: both displays start immediately, overlays stay on, no faults, engine stays `running`, emergency disable from the smoke path stops the engine (`paused`) and cleanup completes.
- Metrics at the smoke report (video playing on one display, dashboard on the other): analysis 14 fps, capture 29.5 fps, latency p50 71 ms / p95 94 ms, CPU 14.7%, memory 1097 MB total, GPU 17% (from Windows GPU Engine counters), 0 dropped frames.

## Not verified yet

- Visual appearance of overlays and the dashboard: the dashboard is content-protected, so screenshots show what is behind it. The UI was inspected only through the accessibility tree (Live, Calibration, Settings controls present and labelled). Check overlay edges, dashboard layout and colours by eye.
- Overlay placement accuracy against the measurement pattern (Calibration → Measure) on each display and DPI scale (100/125/150/175%), and mixed-DPI multi-monitor positioning.
- Click-through and always-on-top behaviour over normal windows and over borderless fullscreen apps; exclusive fullscreen behaviour.
- Emergency shortcut pressed on the physical keyboard while the engine runs; recovery after a real crash (safe mode screen and clearing it by enabling).
- Calibration patterns (black, white, gradient, checkerboard, before/after compare), exclusion zone drawing, settings persistence across restarts.
- Performance targets: 30–60 fps analysis is not met (about 14 fps at 640 px on this laptop); memory after 30 minutes not measured; packaged build not measured.
- Installer and portable app: both built (`release/PseudoOLED-Setup-1.0.0.exe`, 126 MB; `release/PseudoOLED-Portable-1.0.0.exe`, 114 MB; unsigned). Neither was installed or launched, so the packaged app is unverified.
