# PseudoOLED Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build, test, and package a Windows desktop app that finds large dark screen regions in real time and draws pure-black click-through overlays over them, with an OLED-inspired dashboard, calibration tools, settings, safety controls and honest performance metrics.

**Architecture:** Electron shell. Screen capture runs in a hidden renderer via `desktopCapturer` + `getUserMedia`; frame analysis runs in a worker using a pure TypeScript core (luminance, hysteresis threshold, morphology, connected components, filtering, merging, temporal smoothing, exclusion subtraction, coordinate mapping). The main process owns engine state, overlay windows (one transparent click-through window per display), safety, settings and metrics. Dashboard is React.

**Tech Stack:** Electron, TypeScript (strict), React 19, electron-vite, Vitest, Playwright (Electron smoke, optional), electron-builder (NSIS), zod. No native modules, no OpenCV.js in the hot path.

**Spec:** `docs/superpowers/specs/2026-12-24-pseudo-oled-design.md`

## Global Constraints

- Software-only simulation. Never modify BIOS, GPU firmware, voltages, LCD circuitry, display firmware, drivers, or Windows security settings. The UI states that the LCD backlight stays on.
- Windows 10 2004 (build 19041)+ x64 only. Check OS build at startup; disable overlay mode on older builds with a clear message.
- Overlays are pure `#000000`, click-through, never focusable, no borders, no input capture.
- Engine is off on launch unless the previous session ended cleanly.
- Emergency shortcut `CommandOrControl+Alt+Shift+X` is registered at app start. A 1.5 s watchdog in main and in the overlay renderer removes stale overlays.
- `src/core/**` imports no Electron, DOM, or Node APIs. No production code without a failing test first.
- Every phase ends with its checks passing. Hardware checks go in `docs/verification.md` with observed results. No feature is reported as working unless it was observed.
- Defaults live in `src/shared/defaults.ts`: sensitivity 0.5, hysteresis 8, min region 24×24 DIP, min area 1024 DIP², min fill 0.35, confidence 0.45, close radius 4 DIP, opacity 1.0, padding 2 DIP, analysis 30 FPS, longest edge 640, temporal alpha 0.35, birth 2, death 8, max regions 24, low-resource 320 px / 10 FPS.

## Review Focus

- A capture stream that stops or shows a frozen frame must remove that display's overlays within 1.5 s, not leave black boxes.
- Mixed-DPI multi-monitor placement: regions must land on the same physical pixels they were detected at, including negative display origins.
- Captured frames must not contain our own overlays or dashboard; a suspected feedback loop must disable overlays for that display.
- A hung or crashed main process, or a killed renderer, must not leave a visible overlay; the overlay renderer heartbeat clears and hides itself.
- Bad or partial settings files, unknown display ids after unplug, and a window size change while overlays are active must not crash or misplace overlays.

---

## Phase 1 — Project foundation and shared contracts

Deliverable: an app shell that builds, launches, shows an empty dashboard, and has tests running.

### Task 1.1: Scaffold project and toolchain

**Files:**
- Create: `package.json`, `tsconfig.json`, `electron.vite.config.ts`, `vitest.config.ts`, `.gitignore`, `src/main/main.ts`, `src/preload/preload.ts` (or `src/main/preload.ts`), `src/renderer/index.html`, `src/renderer/dashboard/App.tsx`
- Test: `tests/smoke/toolchain.test.ts`

**Interfaces:**
- Produces: scripts `dev`, `build`, `test`, `typecheck`, `package`; strict TS with path alias `@core/*`, `@shared/*`.

- [ ] Create the Vue-free Electron + React + TS scaffold with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`.
- [ ] Write a failing test that imports a shared constant (`ANALYSIS_DEFAULTS`) and asserts the default values listed in Global Constraints.
- [ ] Run `npm test` and see it fail because the module is missing.
- [ ] Add `src/shared/defaults.ts` with all defaults and types from spec 7.5.
- [ ] Run `npm test`, `npm run typecheck`, `npm run build`; all exit 0.
- [ ] Commit.

### Task 1.2: Shared types and protocol

**Files:**
- Create: `src/shared/types.ts`, `src/shared/protocol.ts`, `src/shared/ipcChannels.ts`
- Test: `tests/shared/protocol.test.ts`

**Interfaces:**
- Produces: `Rect`, `Size`, `DisplayInfo`, `DetectedRegion`, `TrackedRegion`, `RegionFrame`, `Settings`, `EngineState` (`idle | running | paused | safe | fault`), `EngineSnapshot`, `MetricsSnapshot`, and discriminated-union IPC messages (`capture:frame`, `engine:set`, `engine:snapshot`, `overlay:frame`, `overlay:clear`, `settings:get/set/reset`, `calibration:show`, `preview:frame`).
- Consumes: defaults from Task 1.1.

- [ ] Test: `RegionFrame` round-trip through a `parseRegionFrame` validator rejects NaN, negative sizes, and more than `maxRegions` entries.
- [ ] Test: each IPC channel constant is unique and namespaced.
- [ ] Implement types and validators. Run tests red then green.
- [ ] Commit.

### Task 1.3: Settings schema and store

**Files:**
- Create: `src/main/services/settingsSchema.ts`, `src/main/services/settingsStore.ts`, `src/main/services/logger.ts`
- Test: `tests/main/settingsStore.test.ts`

**Interfaces:**
- Produces: `SettingsStore.load(): Settings`, `SettingsStore.update(partial): Settings`, `SettingsStore.reset(): Settings`; schema validation with zod; atomic debounced write; backup file `settings.bak.json`; corrupt file quarantine.
- Consumes: `Settings` type.

- [ ] Tests (each red first): defaults on first run; update persists and reloads; invalid JSON quarantines file and restores `.bak`; missing/corrupt backup loads defaults; unknown keys are dropped; write is atomic (temp file gone, target valid); debounce coalesces rapid updates.
- [ ] Implement schema, store, rotating logger. Use a temp dir in tests, never real userData.
- [ ] Commit.

### Task 1.4: Coordinate mapper (pure)

**Files:**
- Create: `src/core/coords/coordinateMapper.ts`
- Test: `tests/core/coordinateMapper.test.ts`

**Interfaces:**
- Produces: `AnalysisGeometry { analysisSize, captureSize, boundsDip, scaleFactor }`, `mapAnalysisRectToDip(rect, geometry): Rect`, `dipToAnalysisRect(rect, geometry): Rect`, `clampRectToDisplay(rect, boundsDip): Rect`.
- Consumes: `Rect`, `DisplayInfo`.

- [ ] Tests: 1920×1080 @ 100%, 2560×1440 @ 150%, 3840×2160 @ 200%, negative-origin secondary display (e.g., bounds x = -1920), capture frame downscaled by Chromium to 0.75×, right/bottom edges round outward, clamping at display edges, full-frame maps to full bounds, DIP→analysis→DIP identity within 1 px tolerance for axis-aligned regions.
- [ ] Implement with the formulas in spec 7.3. Run tests red then green.
- [ ] Commit.

**Phase 1 gate:** `npm test`, `typecheck`, `build` pass; app launches to an empty shell and quits cleanly.

---

## Phase 2 — Screen capture

Deliverable: capture frames from every display, with measured frame rate and correct geometry, visible only as diagnostics for now.

### Task 2.1: Display manager

**Files:**
- Create: `src/main/capture/displayManager.ts`
- Test: `tests/main/displayManager.test.ts`

**Interfaces:**
- Produces: `listDisplays(): DisplayInfo[]`, `onDisplaysChanged(cb)`; maps Electron displays to `DisplayInfo` with physical size = rounded bounds × scaleFactor; handles negative origins.
- Consumes: `screen` (Electron) via a thin injectable adapter for tests.

- [ ] Tests with a fake screen: single display, mixed DPI pair, negative origin, hot-plug add/remove fires callback with updated list, removed display id no longer listed.
- [ ] Implement. Commit.

### Task 2.2: Capture pipeline in hidden renderer

**Files:**
- Create: `src/main/windows/captureWindow.ts`, `src/renderer/capture/capture.ts`, `src/renderer/capture/captureBridge.ts`, `src/main/capture/captureCoordinator.ts`
- Test: `tests/main/captureCoordinator.test.ts`

**Interfaces:**
- Produces: `CaptureSource` interface `{ start(display: DisplayInfo): Promise<void>; stop(displayId): void; onFrame(cb); onFault(cb) }`; coordinator creates a hidden sandboxed window, requests `getUserMedia` with `chromeMediaSource: 'desktop'`, `chromeMediaSourceId` matched by `display_id`, exact physical size; reports actual `videoWidth/videoHeight` back to main.
- Consumes: `DisplayInfo`.

- [ ] Tests (fake capture source): start one display, start two displays, duplicate start is ignored, stop releases stream, stream `ended` emits fault, no frames for 1.5 s emits fault, restart after fault reuses the window.
- [ ] Implement source matching, exact-size constraints, `requestVideoFrameCallback` counter, frame/geometry reporting. Start with a diagnostics IPC that reports actual fps and frame size per display.
- [ ] Manual check on laptop (record in `docs/verification.md`): one display and external display if available; stream starts; reported physical size matches Windows display settings; fps equals refresh rate.
- [ ] Commit.

### Task 2.3: Self-exclusion and capture window hygiene

**Files:**
- Modify: `src/main/windows/captureWindow.ts`, `src/main/windows/dashboardWindow.ts`
- Test: `tests/main/captureWindow.test.ts` (fake BrowserWindow factory)

**Interfaces:**
- Produces: capture window is never shown, has `skipTaskbar`, is not focusable, and is destroyed on app quit; dashboard window calls `setContentProtection(true)`.

- [ ] Test: capture window options (`show: false`, `focusable: false`, `skipTaskbar: true`, sandboxed webPreferences); dashboard calls `setContentProtection(true)` exactly once on creation.
- [ ] Implement. Commit.

**Phase 2 gate:** capture fps and geometry observed on real hardware; unit tests green.

---

## Phase 3 — Image analysis and region detection

Deliverable: a tested, deterministic detection pipeline with synthetic image fixtures.

### Task 3.1: Luminance and hysteresis threshold

**Files:**
- Create: `src/core/analysis/luminance.ts`, `src/core/analysis/threshold.ts`, `src/core/analysis/analysisGeometry.ts`
- Test: `tests/core/luminance.test.ts`, `tests/core/threshold.test.ts`

- [ ] Tests: pure white → 255, pure black → 0, pure red → 54, pure green → 182, pure blue → 18 (Rec.709 on 8-bit, rounded), known mixed pixel; ignores alpha; does not mutate input.
- [ ] Threshold tests: pixel ≤ low is dark; pixel between low and low+hysteresis is dark only if it was dark in the previous mask (hysteresis state neighbour rule: pixel is kept if any 4-neighbour was dark); above low+hysteresis never dark; output is 0/1 only; all-bright frame gives empty mask.
- [ ] Implement both, red then green. Commit.

### Task 3.2: Morphological open and close

**Files:**
- Create: `src/core/detection/morphology.ts`
- Test: `tests/core/morphology.test.ts`

- [ ] Tests: opening removes a 1-px speck but keeps a 5×5 square; closing joins two 2-px-apart blocks and fills a 1-px hole; radius 0 is a no-op; edges handled without wrap-around; non-square shapes; output mask only 0/1; result equals a naive reference implementation on random masks.
- [ ] Implement separable sliding min/max (square structuring element; radius in px). Commit.

### Task 3.3: Connected components and features

**Files:**
- Create: `src/core/detection/connectedComponents.ts`, `src/core/detection/features.ts`
- Test: `tests/core/connectedComponents.test.ts`, `tests/core/features.test.ts`

**Interfaces:**
- Produces: `ComponentStats { label, minX, minY, maxX, maxY, pixelCount, luminanceSum }`, `connectedComponents(mask, w, h): ComponentStats[]` (4-connectivity, run-based union-find), `computeFeatures(component, geometry, opts): DetectedRegion`.
- Consumes: mask from Task 3.2.

- [ ] Tests: empty mask → no components; one block; two diagonal-only pixels are separate under 4-connectivity; U-shape is one component with correct bbox; checkerboard yields expected count; random masks match a naive BFS reference; bbox is tight; pixelCount accurate.
- [ ] Feature tests: fill ratio = pixelCount/bboxArea; mean luminance; confidence formula from spec 7.9 step 5 (exact weights 0.4/0.3/0.2/0.1) with history 0 by default; range clamped 0-1.
- [ ] Implement. Commit.

### Task 3.4: Filter, merge, exclusion, and pipeline

**Files:**
- Create: `src/core/detection/regionFilter.ts`, `src/core/detection/regionMerger.ts`, `src/core/detection/exclusion.ts`, `src/core/detection/pipeline.ts`
- Test: `tests/core/regionFilter.test.ts`, `tests/core/regionMerger.test.ts`, `tests/core/exclusion.test.ts`, `tests/core/pipeline.test.ts`

- [ ] Filter tests: below min width/height/area rejected (limits in DIP converted to analysis px); low fill rejected; below confidence rejected; sort by area×confidence and cap at maxRegions.
- [ ] Merger tests: overlapping boxes merge; gap ≤ threshold merges; gap > threshold does not; merge blocked when merged area > 1.25× sum of parts; chain merge order independent.
- [ ] Exclusion tests: rect fully inside zone is removed; partial overlap splits into ≤ 4 rects covering only the rest; multiple zones; empty zones no-op; no negative sizes.
- [ ] Pipeline tests on synthetic frames (generated arrays):
  - Solid near-black frame → one near-full region.
  - Black website mock (dark background with bright header block) → region excludes header area.
  - White background with 3 lines of 6×8 px black text → zero regions.
  - White background with sparse dark dots → zero regions.
  - Dark panel 400×300 with a bright 50×50 icon inside → one merged region covering the panel; medium confidence.
  - Dark frame with 3 bright blocks → regions match dark blocks within 1 analysis px.
  - Frame with 60 isolated small dark blobs → zero regions (no fragmentation).
- [ ] Test the "no thousands of rectangles" property: a noisy dark frame never returns more than maxRegions.
- [ ] Implement all modules. Commit.

### Task 3.5: Temporal smoothing

**Files:**
- Create: `src/core/detection/temporalSmoother.ts`
- Test: `tests/core/temporalSmoother.test.ts`

**Interfaces:**
- Produces: `smoothRegions(prev: TrackedRegion[], next: DetectedRegion[], tsMs: number, opts: SmoothOptions): TrackedRegion[]` with IoU matching (> 0.3) falling back to centroid distance (< 24 DIP), EMA alpha 0.35, birth 2, death 8, stable ids.
- Consumes: `DetectedRegion`, `TrackedRegion`.

- [ ] Tests: single-frame flash does not become visible (birth 2); stable region keeps same id and converges toward moving bounds by alpha; sudden jump > 24 DIP becomes a new track; region missing for 7 frames stays dying then is removed on 8th; overlapping regions matched greedily by best IoU; ids never reused; output bounds are integers in DIP.
- [ ] Implement. Commit.

**Phase 3 gate:** full core test suite passes; detection fixture results match spec 7.9 examples; benchmark script `scripts/benchPipeline.ts` reports p95 step times for 640×360 and 320×180 and they are recorded in `docs/verification.md`.

---

## Phase 4 — Overlay engine

Deliverable: black click-through overlays appear and vanish on command, on the correct display and position, with emergency removal.

### Task 4.1: Overlay window surface

**Files:**
- Create: `src/main/overlays/overlaySurface.ts`, `src/main/overlays/overlayManager.ts`, `src/renderer/overlay/overlay.ts`, `src/renderer/overlay/index.html`
- Test: `tests/main/overlayManager.test.ts` (fake surface/window factory)

**Interfaces:**
- Produces: `OverlaySurface` interface `{ show(frame: OverlayFrame): void; clear(): void; destroy(): void }`; `OverlayManager.sync(displayId, frame)`, `.clear(displayId)`, `.clearAll()`, `.destroyAll()`, `.visibleCount()`; per-display window options from spec 7.6; main-side 1.5 s stale-frame timer.
- Consumes: `TrackedRegion`, `DisplayInfo`, `mapAnalysisRectToDip`.

- [ ] Tests: first frame creates exactly one window per display with required options (`transparent`, `frame:false`, `focusable:false`, `skipTaskbar:true`, `hasShadow:false`), calls `setIgnoreMouseEvents(true)`, `setAlwaysOnTop(true,'screen-saver')`, `setContentProtection(true)`, `showInactive`; bounds equal `display.boundsDip`; second frame does not recreate; stale frame after 1.5 s clears and destroys; duplicate sequence ignored; clearAll destroys every window; display removed destroys its window; destroy is idempotent.
- [ ] Implement window creation and lifecycle. Overlay renderer draws black rects from `{rectsDip, opacity}` on a full-window transparent canvas; ignores messages with old sequence; clears on `overlay:clear`.
- [ ] Manual check (record in `docs/verification.md`): enable a test button that draws one full-display frame for 3 s at 100% and 150% scaling; check pure black, no visible border, mouse clicks pass through, Alt+Tab does not list it, clicking under it works.
- [ ] Commit.

### Task 4.2: Overlay renderer guard and smooth transitions

**Files:**
- Modify: `src/renderer/overlay/overlay.ts`
- Test: `tests/renderer/overlayRenderer.test.ts` (pure helper functions extracted: `interpolateRects`, `heartbeatExpired`)

**Interfaces:**
- Produces: `interpolateRects(prev, next, t): Rect[]`; heartbeat expiry at 1500 ms clears canvas and hides window.

- [ ] Tests: alpha/bounds interpolation at t=0, 0.5, 1; expiry exactly at 1500 ms; expiry resets on new frame; reduced-motion/non-animated mode snaps to targets.
- [ ] Implement `requestAnimationFrame` loop with 80 ms time constant, 120 ms fade-in, 160 ms fade-out; stop loop when idle. Commit.

### Task 4.3: Safety controller, emergency shortcut, tray, crash recovery

**Files:**
- Create: `src/main/services/safetyController.ts`, `src/main/services/engineController.ts` (state slice), `src/main/tray.ts`
- Test: `tests/main/safetyController.test.ts`, `tests/main/engineController.test.ts`

**Interfaces:**
- Produces: `SafetyController.emergencyDisable(reason)` → clearAll overlays, engine paused, state snapshot update; `registerShortcut(accelerator)` returns success/failure; session flag file `session.json` in userData; tray menu actions.
- Consumes: `OverlayManager`, `SettingsStore`.

- [ ] Tests with fakes: emergency disable closes all overlays and pauses engine even from running; second call is safe; shortcut registration failure is reported and does not crash; session flag written on first overlay frame and removed on clean engine stop; leftover flag at startup forces safe mode and engine idle; unexpected engine error → clearAll then state fault; quit sequence calls clearAll before windows close; fake globalShortcut asserts exact accelerator default.
- [ ] Implement state machine: `idle → running → paused → running`, any state → `safe`/`fault`, fault recovery via explicit user action.
- [ ] Manual check: register hotkey, start test overlay, press hotkey, overlay disappears instantly; quit app, no leftover windows.
- [ ] Commit.

**Phase 4 gate:** unit tests green; manual overlay checks recorded.

---

## Phase 5 — Integration

Deliverable: live detection drives overlays end to end, with feedback-loop protection and adaptive timing.

### Task 5.1: Analysis worker host

**Files:**
- Create: `src/renderer/capture/analysis.worker.ts`, `src/renderer/capture/analysisHost.ts`
- Test: `tests/renderer/analysisHost.test.ts` (pure scheduling/throttle helpers), `tests/core/pipelineIntegration.test.ts`

**Interfaces:**
- Produces: worker message `{ type:'frame', bitmap: ImageBitmap, geometry, settings, tsMs }` → `{ type:'result', regions, timings }`; throttling to `analysisFps`; adaptive backoff (if p95 processing > interval for 2 s, reduce effective fps, floor 5); reuses buffers.
- Consumes: `pipeline`, `smoothRegions`, `mapAnalysisRectToDip`, `subtractRects`.

- [ ] Tests for throttle helper: emits at most one job per interval; skips frames when busy; adaptive backoff steps and recovery; no overlap.
- [ ] Pipeline integration test: feed 5 synthetic frames through smoother and mapper, assert stable region count, ids, and DIP coordinates.
- [ ] Implement worker: OffscreenCanvas downsample with aspect preserved, `getImageData`, analysis geometry with DIP conversion, exclusions, dashboard bounds subtraction.
- [ ] Commit.

### Task 5.2: Feedback-loop detection and self-window exclusion

**Files:**
- Create: `src/core/detection/feedbackGuard.ts`, modify `src/renderer/capture/analysis.worker.ts`
- Test: `tests/core/feedbackGuard.test.ts`

**Interfaces:**
- Produces: `FeedbackGuard.check(frameStats, prevOverlayAreaRatio): 'ok' | 'suspect'`; suspect when overlays cover > 85% of a display while mean frame luminance is not near black, or when two consecutive frames are identical while overlay count dropped to zero; triggers `clearAll` for that display and state `fault` if repeated 3 times.
- Consumes: frame stats from pipeline.

- [ ] Tests: overlay area 0.9 + mean luma 120 → suspect; overlay area 0.4 → ok; identical frames twice with overlay drop → suspect; normal static black screen → ok.
- [ ] Manual check: run live engine on a dark browser page and confirm captured preview (diagnostic capture frame on dashboard) does not show overlay rectangles; confirm dashboard stays readable with overlays active.
- [ ] Commit.

### Task 5.3: Engine wiring and lifecycle

**Files:**
- Modify: `src/main/services/engineController.ts`, `src/main/capture/captureCoordinator.ts`, `src/main/overlays/overlayManager.ts`, `src/main/ipc.ts`
- Test: `tests/main/engineLoop.test.ts` (all fakes)

- [ ] Tests: start engine starts capture for selected displays only; frame → regions → overlay sync; pause clears overlays and stops analysis but keeps streams? (Decision: pause stops analysis and clears overlays; streams stop to save resources); resume restarts; capture fault on one display clears that display only; fault on all displays sets state fault; display removed mid-run cleans its overlay and capture; settings change (fps, threshold) applies without restart; disable clears everything and removes session flag.
- [ ] Implement wiring and typed IPC. Commit.

### Task 5.4: Performance monitor

**Files:**
- Create: `src/core/performance/rollingStats.ts`, `src/core/performance/fpsCounter.ts`, `src/main/services/performanceMonitor.ts`, `src/main/services/gpuCounters.ts`
- Test: `tests/core/rollingStats.test.ts`, `tests/core/fpsCounter.test.ts`, `tests/main/performanceMonitor.test.ts`

**Interfaces:**
- Produces: `RollingStats.percentile(p)`, `FpsCounter.tick(ts)`, `MetricsSnapshot { analysisFps, captureFps, latencyMsP50, latencyMsP95, cpuPercent, memoryMb, gpuPercent|null, regionCount, dropCount }`; CPU from `app.getAppMetrics()` (sum of percentCPUUsage), memory from `app.getAppMetrics()` workingSetSize; GPU via optional PDH counter child process, `null` when unavailable; metrics pushed at 2 Hz.
- Consumes: worker timings, capture counters, `OverlayManager.visibleCount()`.

- [ ] Tests: percentile correctness on known sets; FPS over 1 s windows; metrics aggregation maps fake app metrics; GPU unavailable yields null and never a fabricated number.
- [ ] Implement; log one line per 10 s at debug level. Commit.

**Phase 5 gate:** live engine runs on the laptop: dark browser page produces one region, bright pages produce none; preview and overlays match; all tests green; record observed FPS/latency/CPU in `docs/verification.md`.

---

## Phase 6 — User interface

Deliverable: premium dashboard, calibration, settings and preview; all controls wired to real behavior.

### Task 6.1: Design tokens and shell

**Files:**
- Create: `src/renderer/styles/tokens.css`, `src/renderer/styles/base.css`, `src/renderer/dashboard/AppShell.tsx`, fonts in `assets/fonts/` (Schibsted Grotesk, JetBrains Mono, OFL files)
- Test: `tests/renderer/appShell.test.tsx` (React Testing Library)

- [ ] Implement palette/type/space tokens from spec 7.11; left rail with Live, Calibrate, Settings and engine switch; header with always-visible "Stop overlays" button; keyboard navigation and focus rings; reduced-motion handling.
- [ ] Tests: routes render; Stop button visible in every view; engine switch reflects state; keyboard can reach all controls; Stop triggers IPC.
- [ ] Commit.

### Task 6.2: Live dashboard

**Files:**
- Create: `src/renderer/dashboard/LiveView.tsx`, `src/renderer/components/ScreenMap.tsx`, `src/renderer/components/Metric.tsx`, `src/renderer/components/Sparkline.tsx`
- Test: `tests/renderer/liveView.test.tsx`

- [ ] Build the live screen map: per display, scaled DIP bounds, dark region cut-outs, optional amber outlines, exclusion zone marks. Metrics strip: analysis FPS, latency p95, CPU, memory, plus GPU (or "not available"), region count, current threshold, engine status, overlay count.
- [ ] Tests: renders states idle/running/paused/safe/fault with correct copy; displays "not available" for null GPU; region count and threshold come from snapshot; screen map places a rect at proportional position for a negative-origin display.
- [ ] Commit.

### Task 6.3: Settings view and zone editor

**Files:**
- Create: `src/renderer/dashboard/SettingsView.tsx`, `src/renderer/components/Switch.tsx`, `src/renderer/components/Slider.tsx`, `src/renderer/components/ZoneEditor.tsx`
- Test: `tests/renderer/settingsView.test.tsx`

- [ ] Controls from spec: sensitivity (0-1 mapping to threshold 8-40), minimum region width/height/area, opacity, padding, FPS 5-60, temporal smoothing, confidence, display selection, exclusion zones drawn on a display diagram, low-resource mode, preview mode, boundary mode, shortcut binding, Reset with confirm.
- [ ] Save on change with debounce; show validation errors; each control shows its effective value.
- [ ] Tests: changing a slider sends the right settings payload; reset asks for confirmation then sends reset; zone editor adds/removes a zone and clamps to display bounds; invalid values are blocked.
- [ ] Commit.

### Task 6.4: Calibration and preview

**Files:**
- Create: `src/main/windows/testPatternWindow.ts`, `src/renderer/testpattern/pattern.ts`, `src/renderer/dashboard/CalibrationView.tsx`, `src/renderer/components/PatternCanvas.tsx`
- Test: `tests/renderer/pattern.test.ts`, `tests/renderer/calibrationView.test.tsx`

**Interfaces:**
- Produces: test window on chosen display (borderless, covers display, Esc closes, not click-through so Esc works); patterns black, white, grayscale 11-step gradient, checkerboard; boundary visualisation (outlines only, no fill); before/after wipe toggle that disables fills for 5 s; live preview toggle (overlays stay hidden, dashboard map receives regions).

- [ ] Tests: pattern renderer draws expected colors at sample coordinates (via a 2D context stub or canvas pixel check in jsdom with `canvas` not available → test pure pattern pixel functions returning RGBA arrays); calibration view buttons call the right IPC; Esc handling closes window.
- [ ] Implement. Manual check: each pattern fills the selected display; overlays are visible over black/checkerboard in "after" mode, not "before"; clicking outside the pattern window impossible until Esc.
- [ ] Commit.

**Phase 6 gate:** typecheck, tests, build pass; UI reviewed in the running app for the three views; no dead controls.

---

## Phase 7 — Performance and optimisation

Deliverable: measured performance on the target laptop with optimisations that show a real gain.

### Task 7.1: Profiling harness

**Files:**
- Create: `scripts/benchPipeline.ts`, `scripts/profileApp.md` (procedure)
- Test: none (measurement script)

- [ ] Add a debug overlay/status export (JSON snapshot) with p50/p95 per pipeline stage (downsample, luma, threshold, morphology, CC, features, smoothing, IPC) and memory per process at 10 s intervals to log.
- [ ] Measure 10-minute runs: dark page, bright page, video-like changing scene, low-resource mode. Record in `docs/verification.md`: FPS, stage timings, CPU %, RAM per process, region counts.
- [ ] Commit.

### Task 7.2: Targeted optimisations based on measurements

**Files:** vary by finding; candidate files: `src/core/analysis/*`, `src/core/detection/*`, `src/renderer/capture/analysis.worker.ts`, `src/main/overlays/overlayManager.ts`
- [ ] Optimise only measured bottlenecks: e.g., integer luma with precomputed lookup, threshold+count in one pass, run-length connected components, skipping smoothing when region set is unchanged, avoiding overlay redraws when frame is identical, tighter IPC payloads.
- [ ] Each optimisation keeps the full test suite green and has before/after numbers in `docs/verification.md`.
- [ ] Evaluate a WebGL2 luma+threshold shader behind an interface; keep it only if it beats the CPU worker by > 25% p95 without increasing failures. Otherwise record rejection.
- [ ] Tune adaptive defaults from data; keep them in defaults.ts with a note.
- [ ] Commit.

### Task 7.3: Multi-display and mixed DPI validation

**Files:** `docs/verification.md`
- [ ] Test on built-in display at 100%, 125%, 150%, 175%; if a second display is available, test both side by side with different scaling and a negative-origin layout.
- [ ] Verify with the boundary visualisation that rectangles align within 1 DIP on the same content element.
- [ ] Record actual observations.

**Phase 7 gate:** targets in spec 7.10 met or deviations documented with reasons. No claim without logged numbers.

---

## Phase 8 — Reliability, packaging and docs

Deliverable: installer, portable exe, recovery tests, README and final checklist.

### Task 8.1: Offline pattern test for capture accuracy

**Files:** `scripts/captureAccuracy.ts` or dev-only page in `src/renderer/testpattern/`
- [ ] Add a dev-only "measurement" calibration pattern: black rectangle of known DIP size and position on a white field. Run engine; compare detected region rect with the known rect. Assert within 2 DIP in a script and record device results.
- [ ] Commit.

### Task 8.2: Crash and recovery scenarios

**Files:** `tests/main/recovery.test.ts`, `docs/verification.md`
- [ ] Automated (fakes): leftover session flag boots safe; settings corrupted while running reloads defaults; display unplug during overlay run; two instances blocked by single-instance lock; overlay creation fails → error logged, state fault, no partial window left.
- [ ] Manual: kill overlay renderer process via Task Manager while overlays active → overlays vanish within 1.5 s; kill main process → OS removes windows; simulated capture stop (disable display) → overlays cleared; restart after forced kill → safe mode notice. Record results.
- [ ] Commit.

### Task 8.3: Packaging

**Files:** `electron-builder.yml`, `assets/icon.ico`, `assets/tray.png`, `package.json` scripts, `README.md`
- [ ] Configure NSIS per-user installer (x64) and portable target; asar; appId; product name; no auto-update; no network permissions needed; include fonts and licenses.
- [ ] Build installer; install on the laptop; verify: first run defaults, engine off, settings persist across restart, tray icon works, shortcut works, uninstall removes app and leaves user settings (or removes them, documented).
- [ ] Test the installed build at 150% scaling and in borderless fullscreen. Record results.
- [ ] Commit.

### Task 8.4: Final review and checklist

**Files:** `README.md`, `docs/verification.md`, `docs/architecture-notes.md`
- [ ] Write README: what it is, what it is not (backlight stays on), requirements, install, safety shortcut, controls explained, limitations (exclusive fullscreen, DRM, rectangles, old Windows), build from source.
- [ ] Produce a requirement-by-requirement checklist from the user brief with test or observation evidence for each line. Any unmet item is listed as unmet with reason.
- [ ] Whole-branch code review with the code-reviewer template; fix critical and important findings.
- [ ] Final verification run: `npm test`, `typecheck`, `build`, `package`; record exit codes.

---

## Requirement coverage map

| Brief section | Tasks |
|---|---|
| 4A ScreenCapture | 2.1, 2.2, 2.3, 5.2, 5.3 |
| 4B PixelAnalysis | 3.1, 3.4 |
| 4C RegionDetection | 3.2, 3.3, 3.4, 3.5 |
| 4D OverlayManager | 4.1, 4.2, 4.3, 5.3 |
| 4E PerformanceMonitor | 5.4, 6.2, 7.1 |
| 4F SettingsManager | 1.3, 6.3, 8.2 |
| 5 Intelligent detection | 3.1-3.5, 5.1, 5.2 |
| 6 Overlay rendering and emergency | 4.1-4.3, 8.2 |
| 7 UI: dashboard, controls, calibration, preview | 6.1-6.4 |
| 8 Performance | 7.1-7.3, 5.1, 5.4 |
| 9 Safety and reliability | 4.3, 5.2, 8.2 |
| 11 Testing | every task, plus 2.2, 4.1, 7.3, 8.1-8.3 hardware checks |
| 12 Structure | 1.1 |
| 13 Working rules | global constraints, phase gates, docs/verification.md |
