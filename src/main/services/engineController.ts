import { FeedbackGuard } from '@core/detection/feedbackGuard'
import { measureAccuracy, planOverlayRects } from '@core/overlays/regionPlanner'
import { effectiveFps, effectiveLongestEdge, PREVIEW_PUSH_MS } from '@shared/defaults'
import type {
  AccuracyResult,
  CaptureRuntimeConfig,
  DetectionConfig,
  DisplayInfo,
  EngineSnapshot,
  EngineState,
  ExclusionZone,
  OverlayFrame,
  PreviewFrame,
  Rect,
  RegionFrame,
  Settings
} from '@shared/types'
import { nullLogger, type LoggerLike } from './logger'

export interface EngineOverlays {
  sync(display: DisplayInfo, frame: OverlayFrame): void
  clear(displayId: string): void
  clearAll(): void
  visibleCount(): number
}

export interface EngineCapture {
  startDisplay(display: DisplayInfo): Promise<void>
  stopDisplay(displayId: string): void
  stopAll(): void
  refreshConfig(): void
}

export interface EngineSafety {
  markActive(): void
  markClean(): void
}

export interface EngineDeps {
  settings: () => Settings
  displays: () => DisplayInfo[]
  overlays: EngineOverlays
  capture: EngineCapture
  safety: EngineSafety
  /** Screen-DIP rectangles of our own visible windows that overlays must not cover. */
  getAppWindowRects?: () => Rect[]
  logger?: LoggerLike
  now?: () => number
  onStateChanged?: () => void
  onPreview?: (preview: PreviewFrame) => void
  onAccuracy?: (result: AccuracyResult) => void
  overlaySupported?: boolean
}

interface RunningDisplay {
  display: DisplayInfo
  failures: number
  retryTimer: ReturnType<typeof setTimeout> | null
  guard: FeedbackGuard
  lastOverlayCount: number
}

const MAX_FAILURES = 3
const RETRY_DELAYS_MS = [1000, 2000, 5000]

/**
 * Owns the engine state machine (idle / running / paused / safe / fault) and connects
 * region frames to overlay frames. All OS effects go through the injected interfaces.
 */
export class EngineController {
  private readonly deps: EngineDeps
  private readonly logger: LoggerLike
  private readonly now: () => number
  private readonly overlaySupported: boolean
  private state: EngineState = 'idle'
  private safeMode = false
  private reason: string | null = null
  private readonly running = new Map<string, RunningDisplay>()
  private sessionActive = false
  private desiredKey = ''
  private readonly measurementTargets = new Map<string, Rect>()
  private readonly lastRegions = new Map<string, Rect[]>()
  private suppressedUntil = 0
  private lastPreviewTs = 0
  private seqCounter = 0

  constructor(deps: EngineDeps) {
    this.deps = deps
    this.logger = deps.logger ?? nullLogger
    this.now = deps.now ?? (() => Date.now())
    this.overlaySupported = deps.overlaySupported ?? true
  }

  /** Call once at startup with the crash-recovery result. */
  initSafeMode(safeMode: boolean): void {
    this.safeMode = safeMode
    if (safeMode) {
      this.state = 'safe'
      this.reason = 'PseudoOLED closed unexpectedly while overlays were active. Overlays are off for safety.'
    }
  }

  getState(): EngineState {
    return this.state
  }

  snapshot(): EngineSnapshot {
    const s = this.deps.settings()
    return {
      state: this.state,
      enabled: s.enabled,
      reason: this.reason,
      displayIds: Array.from(this.running.keys()),
      overlayCount: this.deps.overlays.visibleCount(),
      threshold: s.luminanceThreshold,
      safeMode: this.safeMode,
      overlaySupported: this.overlaySupported
    }
  }

  /** Displays the user selected (empty selection = all connected displays). */
  desiredDisplays(): DisplayInfo[] {
    const s = this.deps.settings()
    const all = this.deps.displays()
    if (s.selectedDisplayIds.length === 0) return all
    const wanted = new Set(s.selectedDisplayIds)
    return all.filter((d) => wanted.has(d.id))
  }

  /** Detection config for one display, including exclusion zones and our own window bounds. */
  getCaptureConfig(displayId: string): CaptureRuntimeConfig {
    const s = this.deps.settings()
    const display = this.deps.displays().find((d) => d.id === displayId)
    const holes: Rect[] = []
    if (display) {
      for (const z of s.exclusionZones) {
        if (z.displayId !== displayId) continue
        holes.push({
          x: display.boundsDip.x + z.rectDip.x,
          y: display.boundsDip.y + z.rectDip.y,
          width: z.rectDip.width,
          height: z.rectDip.height
        })
      }
    }
    for (const r of this.deps.getAppWindowRects?.() ?? []) holes.push(r)
    const detection: DetectionConfig = {
      sensitivity: s.sensitivity,
      luminanceThreshold: s.luminanceThreshold,
      hysteresis: s.hysteresis,
      minRegionWidthDip: s.minRegionWidthDip,
      minRegionHeightDip: s.minRegionHeightDip,
      minRegionAreaDip2: s.minRegionAreaDip2,
      minFillRatio: s.minFillRatio,
      confidenceThreshold: s.confidenceThreshold,
      morphCloseRadiusDip: s.morphCloseRadiusDip,
      maxRegions: s.maxRegions,
      temporalAlpha: s.temporalAlpha,
      birthFrames: s.birthFrames,
      deathFrames: s.deathFrames,
      holesDip: holes
    }
    return {
      detection,
      analysisFps: effectiveFps(s),
      analysisLongestEdge: effectiveLongestEdge(s),
      lowResourceMode: s.lowResourceMode
    }
  }

  async enable(): Promise<void> {
    if (!this.overlaySupported) {
      this.state = 'fault'
      this.reason = 'Overlay mode needs Windows 10 version 2004 (build 19041) or later.'
      this.emit()
      return
    }
    if (this.state === 'running') return
    this.safeMode = false
    this.reason = null
    this.state = 'running'
    this.desiredKey = ''
    this.logger.info('engine: starting')
    this.reconcileDisplays()
    this.emit()
  }

  pause(): void {
    if (this.state !== 'running') return
    this.state = 'paused'
    this.reason = null
    this.stopAllDisplays()
    this.deps.overlays.clearAll()
    this.markClean()
    this.logger.info('engine: paused')
    this.emit()
  }

  resume(): Promise<void> {
    if (this.state !== 'paused' && this.state !== 'safe') return Promise.resolve()
    return this.enable()
  }

  disable(): void {
    this.stopAllDisplays()
    this.deps.overlays.clearAll()
    this.markClean()
    this.state = 'idle'
    this.safeMode = false
    this.reason = null
    this.lastRegions.clear()
    this.logger.info('engine: stopped')
    this.emit()
  }

  /** Global shortcut, tray, or any emergency path: overlays off now, engine paused. */
  emergencyDisable(reason: string): void {
    this.stopAllDisplays()
    this.deps.overlays.clearAll()
    this.markClean()
    if (this.state === 'running' || this.state === 'fault') {
      this.state = 'paused'
      this.reason = reason === 'tray' ? 'Stopped from the tray menu.' : 'Emergency disable shortcut was pressed.'
    }
    this.lastRegions.clear()
    this.emit()
  }

  /** Hide overlays for a short comparison window while detection keeps running. */
  suppress(ms: number): void {
    this.suppressedUntil = this.now() + Math.max(0, ms)
    for (const [id, entry] of this.running) {
      entry.lastOverlayCount = 0
      this.deps.overlays.sync(entry.display, { seq: ++this.seqCounter, rectsDip: [], opacity: 0, mode: 'fill', tsMs: this.now() })
      void id
    }
  }

  setMeasurementTarget(displayId: string, expectedAbs: Rect | null): void {
    if (expectedAbs) this.measurementTargets.set(displayId, expectedAbs)
    else this.measurementTargets.delete(displayId)
  }

  clearMeasurementTargets(): void {
    this.measurementTargets.clear()
  }

  /** Called by the IPC layer when settings change while the engine runs. */
  onSettingsChanged(): void {
    if (this.state !== 'running') return
    this.deps.capture.refreshConfig()
    this.reconcileDisplays()
  }

  /** Called on display hot-plug or metrics changes. */
  onDisplaysChanged(): void {
    if (this.state === 'running') {
      const ids = new Set(this.deps.displays().map((d) => d.id))
      for (const [id, entry] of Array.from(this.running.entries())) {
        if (!ids.has(id)) {
          this.stopDisplay(id)
          this.deps.overlays.clear(id)
          this.lastRegions.delete(id)
          void entry
        }
      }
      this.desiredKey = ''
      this.reconcileDisplays()
      this.deps.capture.refreshConfig()
    }
    this.emit()
  }

  onRegionFrame(frame: RegionFrame): void {
    if (this.state !== 'running') return
    const entry = this.running.get(frame.displayId)
    if (!entry) return
    const display = this.deps.displays().find((d) => d.id === frame.displayId) ?? entry.display
    entry.display = display
    entry.failures = 0

    this.lastRegions.set(display.id, frame.regions.map((r) => r.rectDip))
    this.maybePreview()

    const guard = entry.guard
    const suspect =
      guard.check({
        overlayAreaRatio: frame.stats.overlayAreaRatio,
        meanLuma: frame.stats.meanLuma,
        frameHash: frame.stats.frameHash,
        overlayCount: entry.lastOverlayCount
      }) === 'suspect'
    if (suspect) {
      this.deps.overlays.sync(display, { seq: ++this.seqCounter, rectsDip: [], opacity: 0, mode: 'fill', tsMs: frame.tsMs })
      entry.lastOverlayCount = 0
      if (guard.consecutive >= 3) {
        this.logger.error('engine: feedback loop suspected, stopping all overlays', {
          displayId: display.id,
          consecutive: guard.consecutive
        })
        this.fail('Overlays were disabled because the screen looked unchanged while overlays were active. This can be a feedback loop.')
      }
      return
    }

    const s = this.deps.settings()
    if (this.now() < this.suppressedUntil || s.previewMode) {
      if (entry.lastOverlayCount !== 0) {
        this.deps.overlays.sync(display, { seq: ++this.seqCounter, rectsDip: [], opacity: 0, mode: 'fill', tsMs: frame.tsMs })
        entry.lastOverlayCount = 0
      }
      return
    }

    const rects = planOverlayRects(frame.regions, display.boundsDip, s.overlayPaddingDip)
    const overlayFrame: OverlayFrame = {
      seq: ++this.seqCounter,
      rectsDip: rects,
      opacity: s.overlayOpacity,
      mode: s.showBoundaries ? 'boundary' : 'fill',
      tsMs: frame.tsMs,
      animate: !s.lowResourceMode
    }
    this.deps.overlays.sync(display, overlayFrame)
    entry.lastOverlayCount = rects.length
    if (rects.length > 0 && !this.sessionActive) {
      this.deps.safety.markActive()
      this.sessionActive = true
    }

    const target = this.measurementTargets.get(display.id)
    if (target) {
      const m = measureAccuracy(target, frame.regions.map((r) => r.rectDip))
      this.deps.onAccuracy?.({
        displayId: display.id,
        expectedDip: target,
        detectedDip: m.detectedDip,
        maxEdgeErrorDip: m.maxEdgeErrorDip,
        tsMs: frame.tsMs
      })
    }
  }

  onCaptureFault(displayId: string, message: string): void {
    if (this.state !== 'running') return
    const entry = this.running.get(displayId)
    if (!entry) return
    this.logger.warn('engine: capture fault', { displayId, message })
    this.deps.overlays.clear(displayId)
    this.deps.capture.stopDisplay(displayId)
    entry.lastOverlayCount = 0
    entry.failures++
    if (entry.failures >= MAX_FAILURES) {
      this.running.delete(displayId)
      this.lastRegions.delete(displayId)
      if (this.running.size === 0) {
        this.fail(`Screen capture failed: ${message}`)
      } else {
        this.emit()
      }
      return
    }
    const delay = RETRY_DELAYS_MS[Math.min(entry.failures - 1, RETRY_DELAYS_MS.length - 1)]
    entry.retryTimer = setTimeout(() => {
      entry.retryTimer = null
      if (this.state !== 'running' || this.running.get(displayId) !== entry) return
      entry.guard.reset()
      entry.display = this.deps.displays().find((d) => d.id === displayId) ?? entry.display
      this.deps.capture.startDisplay(entry.display).catch((error: unknown) => {
        this.onCaptureFault(displayId, String(error))
      })
    }, delay)
    unref(entry.retryTimer)
    this.emit()
  }

  /** Shutdown: stop all timers, windows and flags without emitting state changes. */
  shutdown(): void {
    this.stopAllDisplays()
    this.deps.overlays.clearAll()
    this.markClean()
    this.state = 'idle'
  }

  private fail(message: string): void {
    this.stopAllDisplays()
    this.deps.overlays.clearAll()
    this.markClean()
    this.reason = message
    this.state = 'fault'
    this.lastRegions.clear()
    this.emit()
  }

  private markClean(): void {
    if (this.sessionActive) {
      this.deps.safety.markClean()
      this.sessionActive = false
    }
  }

  private reconcileDisplays(): void {
    const desired = this.desiredDisplays()
    const key = desired.map((d) => d.id).sort().join(',')
    const desiredIds = new Set(desired.map((d) => d.id))
    for (const id of Array.from(this.running.keys())) {
      if (!desiredIds.has(id)) {
        this.stopDisplay(id)
        this.deps.overlays.clear(id)
        this.lastRegions.delete(id)
      }
    }
    if (key === this.desiredKey && desired.every((d) => this.running.has(d.id))) return
    this.desiredKey = key
    for (const d of desired) {
      if (this.running.has(d.id)) {
        const entry = this.running.get(d.id) as RunningDisplay
        entry.display = d
        continue
      }
      const entry: RunningDisplay = {
        display: d,
        failures: 0,
        retryTimer: null,
        guard: new FeedbackGuard(),
        lastOverlayCount: 0
      }
      this.running.set(d.id, entry)
      this.deps.capture.startDisplay(d).catch((error: unknown) => {
        this.onCaptureFault(d.id, error instanceof Error ? error.message : String(error))
      })
    }
    this.logger.info('engine: displays active', { displayIds: Array.from(this.running.keys()) })
  }

  private stopDisplay(id: string): void {
    const entry = this.running.get(id)
    if (!entry) return
    if (entry.retryTimer) clearTimeout(entry.retryTimer)
    entry.retryTimer = null
    this.running.delete(id)
    this.deps.capture.stopDisplay(id)
  }

  private stopAllDisplays(): void {
    for (const id of Array.from(this.running.keys())) {
      const entry = this.running.get(id)
      if (entry?.retryTimer) clearTimeout(entry.retryTimer)
    }
    this.running.clear()
    this.deps.capture.stopAll()
    this.desiredKey = ''
  }

  private maybePreview(): void {
    if (!this.deps.onPreview) return
    const now = this.now()
    if (now - this.lastPreviewTs < PREVIEW_PUSH_MS) return
    this.lastPreviewTs = now
    const preview: PreviewFrame = {
      tsMs: now,
      displays: this.deps.displays().map((display) => ({
        display,
        regions: this.lastRegions.get(display.id) ?? []
      }))
    }
    this.deps.onPreview(preview)
  }

  private emit(): void {
    this.deps.onStateChanged?.()
  }
}

function unref(timer: ReturnType<typeof setTimeout>): void {
  if (typeof timer === 'object' && timer && 'unref' in timer) {
    ;(timer as { unref(): void }).unref()
  }
}
