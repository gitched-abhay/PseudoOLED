# PseudoOLED — Design Document

Date: 2026-12-24
Status: Awaiting approval

## 1. Intent

PseudoOLED makes an LCD look closer to an OLED. It finds dark areas on the screen and draws pure black rectangles over them. On an LCD the backlight stays on. The overlay only darkens the image. This is a software illusion, and the interface must say so plainly.

Who it is for: one user on one Windows laptop (RTX 4050 Laptop, 6 GB VRAM, 24 GB RAM, Core i5-210H). The app must feel like a premium instrument, stay light on the CPU, and never trap the user under an overlay.

Why a desktop app: it needs global screen capture, always-on-top click-through windows, and a global kill shortcut. A browser page cannot do these.

## 2. Goals

- Capture each selected display in real time at 30 FPS or more on the target laptop.
- Detect large dark regions and reject text, icons, thin borders and noise.
- Draw pure `#000000` click-through overlays over detected regions with correct DPI placement on every display.
- Update overlays smoothly as content changes, with no flicker and no feedback loop.
- Give instant emergency removal of all overlays.
- Show honest live metrics: analysis FPS, latency, CPU, memory, region count, GPU load when it can be read.
- Persist settings and recover from crashes or bad config safely.
- Ship a Windows installer and a working UI with dashboard, calibration, settings and live preview.
- Keep every module independent and unit-tested.

## 3. Non-goals

- No claim of switching off the backlight, changing panel firmware or touching drivers.
- No HDR tone mapping in v1. Capture works in SDR, 8-bit per channel.
- No per-pixel or free-form overlays in v1. Output shapes are rectangles (joined bounding boxes). An optional polygon mask mode is a later idea.
- No game overlay injection, no DirectX hooking.
- No macOS or Linux support in v1. The code isolates Windows specifics so a port stays possible.
- No cloud service, account, telemetry or network access.

## 4. Anti-goals (failure modes)

- Thousands of small rectangles, or overlays flickering on text.
- Overlays that cover the dashboard, catch mouse clicks, or stay after a crash.
- The detector reading its own overlays and treating them as confirmed black.
- A hidden black box over content the user needs to read.
- Resource use that heats the laptop or lowers game FPS.
- Fake metrics or placeholder buttons.

## 5. Hard limits and how the design handles them

| Limit | Effect | Handling |
|---|---|---|
| Exclusive fullscreen bypasses Desktop Window Manager | No capture and no overlay above it | Detect black or stalled frames, disable overlays for that display, show a clear status message. Recommend borderless fullscreen. |
| DRM-protected content captures as black | A false dark region | Detect uniform-full-black frames or app hints? Not reliable. Document it; user can add an exclusion zone. |
| `WDA_EXCLUDEFROMCAPTURE` needs Windows 10 2004+ | Overlays may appear in capture on old builds, creating a feedback loop | Check OS build at startup. On old builds, block v1 overlay mode and explain why. |
| Overlays are rectangles over bounding boxes | A rectangle can cover bright content inside an L-shaped or ragged region | Require a minimum fill ratio and darkness confidence, pad only slightly, and expose the threshold. Preview mode shows the boxes before activation. |
| Overlay sits on top of the app's own dashboard | Dashboard becomes covered by black | Dashboard window uses content protection and its bounds are subtracted from overlay regions while visible. |
| Pure black on an LCD shows backlight bleed | Quality depends on panel | That is expected. Calibration "Black test" lets the user compare. |
| Capture and compositing add latency | Overlay trails fast-moving dark objects | Small analysis size, temporal smoothing, no full-resolution work, editable update rate and smoothing. |
| Electron's default topmost level sits under fullscreen apps | Overlay hidden in borderless fullscreen | Use `screen-saver` level, `focusable: false`, `showInactive()`, and re-assert topmost on display changes. |
| GPU utilisation has no Electron API | Cannot report GPU % reliably | Read Windows GPU Engine counters if available. Show "not available" otherwise. Never invent a number. |

System requirement for overlay mode: Windows 10 version 2004 (build 19041) or later, 64-bit. Windows 11 recommended.

## 6. Approaches considered

### A. Electron-only pipeline with a pure TypeScript core (chosen)

- Capture: Electron `desktopCapturer` + `getUserMedia` in a hidden capture window. Chromium uses Windows Graphics Capture on Windows 11 and falls back to DXGI where needed.
- Analysis: downsample in a worker with `OffscreenCanvas`, then a pure TypeScript pipeline on `Uint8Array`/`Uint8ClampedArray` buffers. WebGL2 path evaluated later for the pixel pass.
- Overlays: one transparent, frameless, click-through `BrowserWindow` per display, drawing rectangles on a canvas.
- Pros: one toolchain, fast to build and test, no native compiler, capture and overlay code sit behind interfaces so they can be replaced. Full DPI and monitor enumeration via Electron `screen`.
- Cons: frame crosses Chromium's media pipeline into JS (extra latency, maybe 10-25 ms); overlay is a Chromium window (more memory than a native window, about 30-60 MB each); Windows-only capabilities depend on what Electron exposes.

### B. Electron shell plus a native N-API capture/overlay addon

- Native WGC `CreateForMonitor` session, DXGI shared texture, GPU shader for luminance, native layered overlay windows via `UpdateLayeredWindow`.
- Pros: lowest latency, least memory per overlay, full control of capture exclusion.
- Cons: C++ build and signing, harder tests, larger risk for one developer. Not justified before measuring approach A.

### C. OpenCV.js (WASM) pipeline in the renderer

- `opencv.js` threshold, morphology, `connectedComponentsWithStats` and bounding boxes.
- Pros: proven algorithms, less geometry code.
- Cons: 8-10 MB download and slow warm-up; WASM calls and memory copies add overhead at 30-60 FPS; harder to unit test in Node with exact pixel control; Otsu/adaptive parts of OpenCV are not what this problem needs.
- Verdict: rejected for the hot path. OpenCV.js remains an optional offline tool for validating masks against reference images.

**Decision:** build approach A. Capture and overlay modules use interfaces (`ScreenCapture`, `OverlaySurface`) so a native backend can replace them later if Phase 7 measurements show approach A misses the latency goal.

## 7. Architecture

### 7.1 Process and thread model

```
Main process (Node, Electron)
├── app lifecycle, single instance lock
├── SettingsManager        (JSON file, atomic write, validation, backup)
├── DisplayManager         (wraps screen: displays, DPI, bounds, hot-plug events)
├── CaptureCoordinator     (owns hidden capture window, maps stream -> display)
├── EngineController       (state machine: idle | running | paused | safe | fault)
├── OverlayManager         (overlay windows per display, lifecycle, watchdog)
├── SafetyController       (global shortcut, tray, crash flag, cleanup)
├── PerformanceMonitor     (FPS, latency, CPU, memory, GPU best-effort)
└── IpcRouter              (typed channels to renderers)
        │
        ├── Hidden capture window (renderer, sandboxed)
        │     getUserMedia({ chromeMediaSource: 'desktop', ... })
        │     → requestVideoFrameCallback → OffscreenCanvas downsample
        │     → worker: core pipeline → RegionFrame (per display)
        │     → IPC: regions + metrics to main
        │
        ├── Overlay window per display (renderer, sandboxed)
        │     receives { rectsDip, opacity, mode, seq, ts }
        │     → draws on transparent canvas; heartbeat guard clears canvas
        │
        └── Dashboard window (React, sandboxed)
              Dashboard | Calibration | Settings
              receives metrics and preview frames over IPC
```

Why analysis lives in a worker in the capture renderer: `getUserMedia` streams are renderer objects. Keeping frame grabbing and analysis in one renderer avoids copying full frames through IPC to main. The worker keeps the UI thread free. Main only receives small region lists (tens of rectangles per second).

Why pure core: `src/core/**` has no Electron, no DOM, no Node APIs. It runs in Node tests, in the worker, and in the browser. That is what makes TDD real here.

### 7.2 Frame flow

1. Capture renderer holds one video stream per selected display, requested at the display's physical pixel size.
2. `requestVideoFrameCallback` gives the media timestamp. Frames arrive at display refresh rate (60 Hz on the target). The engine throttles analysis to the configured interval (default 30 Hz, range 5-60).
3. Frame is drawn to an `OffscreenCanvas` at analysis size. Longest edge default 640 px (adaptive: 480 or 320 on low-resource mode). Aspect is preserved using the display's physical aspect. Resize is `imageSmoothingQuality = 'low'` and a box-filter style downscale; the worker downsample avoids aliasing text into dark blobs.
4. Worker reads RGBA pixels (reused buffer) and runs the pipeline (Section 8).
5. Regions are mapped to DIP coordinates for that display, smoothed in time, filtered by exclusions, and sent to main as `RegionFrame`.
6. Main's `OverlayManager` sends the same frame to that display's overlay window (and preview data to the dashboard when preview is on).
7. Overlay renderer interpolates alpha and draws black rectangles. No DOM nodes per region.

### 7.3 Coordinate model (single source of truth)

- Electron `screen` works in DIP (device-independent pixels): `display.bounds`, `display.scaleFactor`.
- Capture frames work in capture pixels: `frameWidth = video.videoWidth`, `frameHeight = video.videoHeight`.
- Analysis works in analysis pixels: `analysisWidth`, `analysisHeight`.
- Pipeline conversions, in one tested module:
  - analysis px → capture px: multiply by `frameWidth / analysisWidth` (and Y analog).
  - capture px → DIP: `boundsDip.x + captureX / scaleFactor`, where `scaleFactor` is adjusted by `physicalWidth / (boundsDip.width * scaleFactor)` so Chromium downscaling can never shift regions.
  - All rectangles are `{x, y, width, height}` with integer DIP edges after conversion: left/top `floor`, right/bottom `ceil`, then clamped to the display bounds.
- Overlay windows are sized to `display.bounds` in DIP. CSS pixels inside an overlay equal DIP, so the canvas draws in DIP directly at `devicePixelRatio` backing resolution.
- Mixed-DPI multi-monitor is the main correctness risk. The mapper is pure and table-tested, then checked on hardware with a 2-display 100%/150% setup.

### 7.4 Capture details

- Source matching: `desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })`; match `display_id` to `Display.id`. Re-enumerate on `display-added`, `display-removed`, `display-metrics-changed`.
- Resolution: constrain video to the display's physical size (`min == max == ideal == physical`), then read actual `videoWidth/videoHeight`. Never assume.
- Self-exclusion: overlay windows and the dashboard call `setContentProtection(true)` (WDA_EXCLUDEFROMCAPTURE). Chromium's capture output then leaves them out. Dashboard bounds are also subtracted from overlay rects as a second guard, so the dashboard stays readable while it is on screen.
- Feedback loop guard: overlays are excluded from capture; additionally, the engine compares the captured frame with the previous overlay frame. If regions cover more than a sanity limit (e.g., 85% of a display while content is not uniform black), the engine raises a `feedback_suspect` event and disables overlays for that display.
- Fullscreen and failures: a stream that reports no new frames for 1.5 s, ends, or returns black when the previous frame was not black triggers `capture_fault`: overlays for that display are destroyed, engine state becomes `fault` if all displays fail, and recovery retries with backoff (1 s, 2 s, 5 s, 15 s). Exclusive-fullscreen apps are reported to the user as "capture unavailable".
- Latency minimisation: no thumbnailing with `getSources`; one stream per selected display only; throttled analysis; worker buffers reused.

### 7.5 Core module contracts

```ts
// shared
export interface Rect { x: number; y: number; width: number; height: number }
export interface Size { width: number; height: number }
export interface DisplayInfo {
  id: string;                 // Electron display id as string
  boundsDip: Rect;            // DIP, may have negative x/y
  scaleFactor: number;
  physical: Size;             // physical pixels
  internal: boolean;
}

// core/analysis
export function computeLuminance(rgba: Uint8ClampedArray, out: Uint8Array, width: number, height: number): void;
export function thresholdDark(luma: Uint8Array, outMask: Uint8Array, width: number, height: number,
  opts: { low: number; high: number }): void;   // outMask: 1 = dark

// core/detection
export function closeMask(mask: Uint8Array, width: number, height: number, radius: number): void;
export function openMask(mask: Uint8Array, width: number, height: number, radius: number): void;
export function connectedComponents(mask: Uint8Array, width: number, height: number): ComponentStats[];
export function filterRegions(components: ComponentStats[], opts: FilterOptions): DetectedRegion[];
export function mergeRegions(regions: DetectedRegion[], maxGapPx: number): DetectedRegion[];
export function subtractRects(rects: Rect[], holes: Rect[]): Rect[];   // exclusion zones

// core/detection temporal
export function smoothRegions(prev: TrackedRegion[], next: DetectedRegion[], ts: number,
  opts: SmoothOptions): TrackedRegion[];

// core/coords
export function mapAnalysisRectToDip(rect: Rect, m: AnalysisGeometry): Rect;
export function subtractDashboard(rects: Rect[], dashboardDip: Rect | null): Rect[];
```

### 7.6 Overlay engine

- One `BrowserWindow` per display, created only when needed, never OS-fullscreen:
  `transparent: true`, `frame: false`, `backgroundColor: '#00000000'`, `focusable: false`, `skipTaskbar: true`, `hasShadow: false`, `resizable: false`, `movable: false`, `minimizable: false`, `maximizable: false`, `fullscreenable: false`, `show: false`.
- Setup after creation: `setIgnoreMouseEvents(true)`, `setAlwaysOnTop(true, 'screen-saver')`, `setContentProtection(true)`, `setBounds(display.boundsDip)` then `showInactive()`. Re-assert topmost when the window loses topmost state or displays change.
- Per-display renderer draws on a full-window transparent canvas sized `bounds * devicePixelRatio`. Rect fills are `rgba(0,0,0,alpha)`. No borders, no shadows, no rounded corners that could reveal an edge.
- Each rect carries a stable track id, target alpha and target bounds. The renderer interpolates bounds and alpha toward targets with a short time constant (default 80 ms, disabled in low-resource mode). New tracks fade in over 120 ms; dead tracks fade out over 160 ms.
- The main process keeps a single source of truth per display: the latest `RegionFrame` with a sequence number. Duplicate or stale frames are ignored.
- "Boundary visualisation" mode draws 1 DIP amber outlines around rects instead of black fill; "preview mode" keeps overlays hidden and sends the frame to the dashboard only.

### 7.7 Safety model

- **Emergency disable shortcut:** global `Ctrl+Alt+Shift+X` (rebindable). It sets overlays off, engine paused, and all overlay windows closed. Registered at app start, not only when the engine runs. It works even if the engine is idle. If registration fails, the tray menu and the dashboard button remain.
- **Tray icon:** states Off / Active, with "Disable overlays now", "Show PseudoOLED", "Quit". Closing the dashboard does not quit when overlays are active; only the tray Quit action and menu Quit do.
- **Overlay watchdog (two layers):**
  1. Main: if a display's frame age exceeds 1.5 s, or capture faults, or an unexpected error occurs, destroy that display's overlay windows immediately.
  2. Renderer: if the overlay gets no frame for 1.5 s, or its main-process heartbeat stops, it clears the canvas and hides itself. A hung main process therefore cannot leave black boxes on screen.
- **Exit cleanup:** overlays destroyed on `before-quit`, `will-quit`, `window-all-closed`, `process.on('exit')`, uncaught exception and SIGINT/SIGTERM. The installer and app also register the kill shortcut only while running; no persistent OS hooks remain.
- **Crash detection and safe mode:** `session.json` in userData is written with `{active: true}` when overlays first appear and removed on clean stop. On startup, a leftover active flag forces safe mode: engine off, overlays off, notice in the UI, log entry. Safe mode never auto-starts capture.
- **Settings recovery:** settings are validated against a schema on load. Bad JSON or failed validation moves the file to `settings.corrupt-<ts>.json`, restores `settings.bak.json`, and if that fails, loads defaults. Writes are atomic (temp file + rename) after a 300 ms debounce.
- **Logging:** rotating file log in userData `logs/` (1 MB × 3), levels info/warn/error, with capture faults, state transitions, hotkey registration, and cleanup results. No screen content is logged.
- **Default state on launch:** the engine does not start analysis until the user enables it. Restoring "enabled" from last session is allowed only when the last session ended cleanly.
- **No privileged or unsafe actions:** the app never modifies drivers, firmware, BIOS, security settings or system display settings. It only creates its own windows and reads the screen.

### 7.8 Settings

A versioned JSON document, defaults:

| Key | Default | Notes |
|---|---|---|
| `version` | 1 | Migration hook |
| `enabled` | false | Master switch |
| `paused` | false | |
| `selectedDisplayIds` | all | |
| `sensitivity` | 0.5 | UI 0-1 mapped to luminance threshold 8-40 (out of 255), lower = more sensitive |
| `luminanceThreshold` | derived | Advanced view shows raw value |
| `hysteresis` | 8 | Exit threshold = enter + hysteresis |
| `minRegionWidthDip` / `minRegionHeightDip` | 24 / 24 | Rejects text glyphs |
| `minRegionAreaDip2` | 1024 | |
| `minFillRatio` | 0.35 | Reject sparse bboxes |
| `confidenceThreshold` | 0.45 | |
| `morphCloseRadiusDip` | 4 | Scaled to pixels |
| `overlayOpacity` | 1.0 | Pure black alpha |
| `overlayPaddingDip` | 2 | Covers edge fringes |
| `analysisFps` | 30 | 5-60 |
| `analysisLongestEdge` | 640 | Adaptive: 480 / 320 |
| `temporalAlpha` | 0.35 | Bounds EMA |
| `birthFrames` / `deathFrames` | 2 / 8 | Hysteresis |
| `maxRegions` | 24 | Largest/confident first |
| `exclusionZones` | [] | `{displayId, rectDip}` |
| `emergencyShortcut` | `CommandOrControl+Alt+Shift+X` | |
| `lowResourceMode` | false | 320 px, 10 FPS, no animation, CPU only |
| `previewMode` | false | No active overlays |
| `showBoundaries` | false | Outline visualisation |
| `startMinimizedToTray` | false | |
| `startWithWindows` | false | Optional login item |

### 7.9 Computer-vision pipeline

All steps run on the downscaled analysis frame. Sizes below are in analysis pixels unless marked.

1. **Luminance.** From RGBA, compute `Y = 0.2126 R + 0.7152 G + 0.0722 B` on gamma-encoded 8-bit values (matches how a display looks, simple and fast). Output `Uint8Array`. The alpha channel is ignored (capture frames are opaque). This is not linear-light luminance. It is chosen on purpose; threshold values are in "display brightness" units and documented as such.
2. **Threshold with hysteresis.** A pixel is a dark candidate if `Y <= T`, where `T = low`. A candidate stays dark while `Y <= T + hysteresis`; it turns off only above that. This prevents boundary shimmer around dark gradients. Output binary mask `1 = dark`. Global threshold, not Otsu or adaptive: the target is absolute near-black, so the threshold must not move with content.
3. **Morphology** on the binary mask (dark = foreground):
   - `openMask` with radius 1 analysis px removes single-pixel noise specks. (Opening cleans outside noise.)
   - `closeMask` with radius `round(morphCloseRadiusDip * analysisPxPerDip)` (default about 4 DIP) joins nearby dark pieces, such as text islands inside a dark panel, and fills small holes. (Closing fills inside gaps.) The radius is a configurable parameter; large radii cost time, so cap at analysis px 9.
   - Implementation: separable sliding min/max windows in pure TS (O(n) per pass, typed arrays), not a repeated naive kernel.
4. **Connected components** with 4-connectivity on the mask after morphology, using union-find over runs of dark pixels (run-length based, fast on sparse masks). For each component: `minX, minY, maxX, maxY, pixelCount, luminanceSum`.
5. **Per-component features.** Bounding box in analysis px; convert to DIP; area in DIP²; fill ratio = pixelCount / bbox area in analysis px; mean luminance inside; darkness score = `1 - meanLuma / max(1, T + hysteresis)`; rectangularity bonus when fill ratio is near 1.
   - **Confidence** = weighted sum: darkness 0.4, fill ratio 0.3, size factor 0.2, temporal history 0.1. Range 0-1. Filtered away below `confidenceThreshold`.
6. **Filtering.** Drop regions smaller than minimum width, height, or area (in DIP, converted to analysis px). Drop regions with fill ratio below the minimum. Drop regions touching less than the configured area. Keep at most `maxRegions`, sorted by area × confidence.
7. **Merging.** Bounding boxes that overlap or sit within a gap (default 8 DIP) are merged into one rectangle if the merged area is at most 1.25× the sum of parts. Use union-find over boxes with an expanded-intersection check.
8. **Temporal smoothing.** Each frame's regions are matched to previous tracks by intersection-over-union (> 0.3) or by centroid distance (< 24 DIP). Matched track bounds use exponential smoothing `next = prev + alpha * (detected - prev)` with alpha 0.35, then integer DIP rounding. A track becomes visible after `birthFrames` consecutive matches, and is removed after `deathFrames` consecutive misses. Unmatched tracked regions keep their last bounds while dying (so fades are stable).
   - This filters frame-to-frame jitter, gives a stable id for overlay interpolation, and stops single-frame false positives from flashing on screen.
9. **Exclusion zones and app windows.** Subtract user exclusion rects, dashboard bounds, and any display that is disabled. Subtraction splits a rect into up to four non-overlapping rects.
10. **Output.** `TrackedRegion { id, rectDip, confidence, meanLuma, state: 'birth' | 'stable' | 'dying' }`. At most `maxRegions` visible. Typical count on a real desktop: 1-8.

Expected behaviour against the examples:
- Black website background: one or a few large regions, high fill, dark mean → drawn.
- Dark video scene: letterbox bars and dark picture areas qualify; bright parts split the mask into regions; small dark details inside a lit frame are below area limits or low fill → ignored. Smooth updates via tracking.
- Dark application panels: detected if larger than limits and rectangular.
- Small black text on white: glyphs are removed by opening and fail minimum width/height/area. A dense block of text is still usually below min height; if a paragraph becomes one big closed blob, it is one label-sized box, and the fill-ratio gate rejects it unless truly dark.
- Isolated dark pixels: removed by opening.
- Moving dark object: tracked by IoU; bounds follow with EMA smoothing and a small lag; fades out after it brightens.

### 7.10 Performance plan for the target laptop

- Analysis frame budget: 640×360 = 230,400 px. Luma + threshold + morphology + runs should take 2-5 ms in the worker; target < 8 ms at 60 FPS.
- Default 30 FPS analysis, max 60 FPS if measured p95 processing time stays under 8 ms; the engine can lower FPS automatically if p95 latency exceeds the interval for 2 s (adaptive backoff), never below 5 FPS.
- Low-resource mode: longest edge 320, 10 FPS, no interpolation, single display selection allowed. Target: under 1% CPU reported by the app.
- No per-frame allocations in the hot loop: preallocated luma, mask, temp, run and component arrays; reuse component objects. One transferable buffer path to main only for region lists.
- Capture at display resolution is requested because the browser handles scaling; analysis downsample happens in the worker with `OffscreenCanvas` (GPU-accelerated in Chromium) or `drawImage`. Phase 7 measures the alternative: full-resolution WebGL2 shader for luma+threshold into a small readback.
- GPU: used by Chromium compositing already. A custom GPU path must show a measured win over the CPU worker; otherwise it is not shipped.
- Memory: no frame history kept; only current buffers. Target steady state: main ~90-130 MB, capture renderer ~80-120 MB, one overlay renderer ~30-60 MB, dashboard ~70-100 MB. Measured in Phase 7.
- All metrics come from `performance.now()`, `app.getAppMetrics()` (CPU %, memory), `process.memoryUsage()`, frame counters, and optional GPU counters.

### 7.11 UI direction

- Theme: an OLED test bench. Pure `#000000` ground, graphitic panels `#0B0C0E`, hairline borders `#1A1D21`, phosphor-white text `#F2F0EA`, muted `#8A8F98`, one warm amber accent `#F5A524` reserved for live/active state and the calibration target. No gradient washes, no card grid.
- Type: Schibsted Grotesk for interface text, JetBrains Mono for measurements, bundled locally. Type scale 12/14/16/20/28/40 with tight tracking on headings. Sentence case.
- Layout: narrow left rail (wordmark, 3 destinations: Live, Calibrate, Settings, and an engine switch at the bottom). Main area is a 12-column grid.
  - **Live (dashboard):** the hero is a live screen map: a scaled top-down replica of each selected display, pure black, with detected regions cut out and amber outlines toggled. Around it: engine state, a 4-key metrics strip (analysis FPS, latency p95, CPU, memory) with small sparklines, current threshold, overlay count, GPU load or "not available". A master "Stop overlays now" button sits in the header at all times.
  - **Calibrate:** display picker, buttons for Black, White, Grayscale gradient, Checkerboard, and Boundary overlay. Each pattern opens a full-display test window on the chosen display with a small "Esc to close" hint. A before/after switch holds overlays on or off for a 5-second side-by-side sweep (wipe reveal). Live preview toggle with a small mirrored map in the panel.
  - **Settings:** sections for Detection (sensitivity, thresholds, minimum size, confidence), Overlays (opacity, padding, boundary mode), Timing (FPS, temporal smoothing, update interval), Displays and exclusion zones (draw rectangles on a screen diagram), Shortcuts and System (shortcut rebinding, low-resource mode, start with Windows, logs folder), Reset to defaults.
- Motion: overlay/canvas changes animate with easing; panel switches cross-fade 160 ms; live metric numbers update without bounce. `prefers-reduced-motion` and a setting turn animation off.
- Accessibility: visible focus rings, full keyboard operation, contrast ≥ 4.5:1 for text, labels tied to inputs, state never encoded by colour alone (text + icon).
- Safety copy: dashboard footer states: "PseudoOLED darkens the image with overlays. The LCD backlight stays on."

### 7.12 Testing strategy

- **Unit (Vitest, Node):** all of `src/core/**` and pure parts of `src/main/**` (config schema, settings store with temp dir, region planner, coordinate mapper, overlay state reducer, safety state machine, performance windowing). Synthetic frames built in tests. Table-driven DPI and multi-display cases.
- **Contract tests with fake boundaries:** capture source and overlay surface as interfaces; fakes let the engine loop be tested without a screen (start, frames, faults, watchdog, cleanup order, stale frame rejection).
- **Electron smoke (Playwright for Electron, optional headless where possible):** launch the built app, check dashboard loads, engine is off by default, quit leaves no windows. Mark cases that need a real display as manual.
- **Manual hardware checklist (docs/verification.md):** per phase gate, on the user's laptop, recording actual results: single display 100%/125%/150%/175%, dual mixed-DPI, borderless fullscreen, exclusive fullscreen, emergency shortcut with engine running and after simulated hang, crash recovery, memory after 30 min.
- TDD rule for all code: failing test first, minimal code, then refactor. OS-bound adapters that cannot be unit-tested are thin and covered by the manual checklist plus fake-based state tests.

### 7.13 Project structure

```
PseudoOLED/
├── src/
│   ├── main/
│   │   ├── main.ts | app.ts | ipc.ts | preload.ts
│   │   ├── capture/      captureCoordinator.ts, displayManager.ts
│   │   ├── overlays/     overlayManager.ts, overlaySurface.ts, overlayBounds.ts
│   │   ├── windows/      dashboardWindow.ts, captureWindow.ts, testPatternWindow.ts
│   │   └── services/     settingsStore.ts, settingsSchema.ts, safetyController.ts,
│   │                     engineController.ts, performanceMonitor.ts, logger.ts, gpuCounters.ts
│   ├── core/
│   │   ├── analysis/     luminance.ts, threshold.ts, analysisGeometry.ts
│   │   ├── detection/    morphology.ts, connectedComponents.ts, features.ts, regionFilter.ts,
│   │   │                 regionMerger.ts, temporalSmoother.ts, exclusion.ts, pipeline.ts
│   │   ├── coords/       coordinateMapper.ts
│   │   └── performance/  rollingStats.ts, fpsCounter.ts, regionPlanner.ts
│   ├── renderer/
│   │   ├── dashboard/    App.tsx, routes, LiveView, CalibrationView, SettingsView
│   │   ├── components/   Switch, Slider, Metric, ScreenMap, PatternCanvas, ZoneEditor
│   │   ├── capture/      capture.ts (stream + worker host), analysis.worker.ts
│   │   ├── overlay/      overlay.ts (canvas renderer + interpolation + watchdog)
│   │   ├── testpattern/  pattern.ts
│   │   └── styles/       tokens.css, base.css
│   └── shared/           types.ts, defaults.ts, ipcChannels.ts, protocol.ts
├── tests/                unit mirrors src/core, main, renderer helpers
├── assets/               icon, tray icon, fonts (OFL)
├── scripts/              dev, build, package, smoke
├── docs/                 superpowers/specs, superpowers/plans, verification.md, architecture notes
├── electron.vite.config.ts, electron-builder.yml, package.json, README.md
```

### 7.14 Tech stack decision

- Electron (current stable), TypeScript strict, React 19, Vite via `electron-vite`, Vitest, `electron-builder` (NSIS installer + portable exe), Playwright (smoke), `zod` for settings schema (small, no native deps).
- No native modules in v1. No OpenCV.js in the shipped hot path. No UI component library; own CSS with tokens.
- Windows target: x64. Package as NSIS per-user installer; no admin rights required.

## 8. Trade-offs accepted

1. **Electron capture latency vs native WGC.** We accept higher latency in v1 to reduce risk, with interfaces ready for a native backend. Phase 7 decides with numbers.
2. **Rectangle-only output.** Cheaper to draw and easier to keep accurate, at the cost of over-covering ragged dark regions. Mitigated by fill-ratio and confidence gates.
3. **Gamma-encoded luma instead of linear luminance.** Matches perceived screen brightness better for "is this black?" and is faster; not physically linear. Documented in code and settings.
4. **Pure TS morphology/CC instead of OpenCV.js.** More code to test, but zero WASM load, tighter buffers and real unit tests in Node.
5. **30 FPS default, 60 max.** The visible result is static rectangles, not video. 30 FPS halves CPU; 60 is available for fast motion.
6. **Always-on-top at `screen-saver` level.** Needed to draw above borderless fullscreen apps. Overlay is click-through and never focusable, and the dashboard region is subtracted, so usability is not lost.

## 9. What is left to the builder

- Exact Electron and library versions at install time (pin them in `package.json` and lockfile).
- Exact IPC payload shapes beyond the contracts above, following one typed router module.
- Internals of sliding-window morphology and run-based union-find, as long as tests fix behaviour and worst-case cost is linear.
- Visual details of the UI within the direction in 7.11.
- Any changes to defaults after Phase 7 measurements; defaults are documented in the settings schema.

## 10. Approval request

Approve this design and the plan in `docs/superpowers/plans/2026-12-24-pseudo-oled.md`, or request changes. No implementation code starts before approval.
