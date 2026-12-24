import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EngineController, type EngineCapture, type EngineOverlays, type EngineSafety } from '../../src/main/services/engineController'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { DisplayInfo, FrameStats, OverlayFrame, RegionFrame, Settings, TrackedRegion } from '@shared/types'

const D1: DisplayInfo = {
  id: '1',
  label: 'Main',
  boundsDip: { x: 0, y: 0, width: 1920, height: 1080 },
  scaleFactor: 1.5,
  physical: { width: 2880, height: 1620 },
  internal: true
}
const D2: DisplayInfo = {
  id: '2',
  label: 'Side',
  boundsDip: { x: 1920, y: 0, width: 1920, height: 1080 },
  scaleFactor: 1,
  physical: { width: 1920, height: 1080 },
  internal: false
}

function region(id: number, x: number, y: number, w: number, h: number, state: TrackedRegion['state'] = 'stable'): TrackedRegion {
  return { id, rectDip: { x, y, width: w, height: h }, confidence: 0.9, meanLuma: 2, state, hits: 3, misses: 0 }
}

function frame(displayId: string, regions: TrackedRegion[], seq = 1, stats: Partial<FrameStats> = {}): RegionFrame {
  return {
    seq,
    displayId,
    tsMs: 100,
    regions,
    stats: { meanLuma: 5, overlayAreaRatio: 0.2, frameHash: seq, ...stats },
    processingMs: 4
  }
}

function setup(overrides: Partial<Settings> = {}, displays: DisplayInfo[] = [D1, D2]) {
  let settings: Settings = { ...DEFAULT_SETTINGS, ...overrides }
  const synced: Array<{ displayId: string; frame: OverlayFrame }> = []
  const cleared: string[] = []
  const started: string[] = []
  const stopped: string[] = []
  let clearAllCount = 0
  const overlays: EngineOverlays = {
    sync: (display, f) => synced.push({ displayId: display.id, frame: f }),
    clear: (id) => cleared.push(id),
    clearAll: () => {
      clearAllCount++
    },
    visibleCount: () => synced.filter((s) => s.frame.rectsDip.length > 0).length
  }
  const capture: EngineCapture = {
    startDisplay: vi.fn(async (d: DisplayInfo) => {
      started.push(d.id)
    }),
    stopDisplay: vi.fn((id: string) => {
      stopped.push(id)
    }),
    stopAll: vi.fn(() => {
      stopped.push('*')
    }),
    refreshConfig: vi.fn()
  }
  const safety: EngineSafety & { active: number; clean: number } = {
    active: 0,
    clean: 0,
    markActive() {
      this.active++
    },
    markClean() {
      this.clean++
    }
  }
  const changes: number[] = []
  let appRects: Array<{ x: number; y: number; width: number; height: number }> = []
  const engine = new EngineController({
    settings: () => settings,
    displays: () => displays,
    overlays,
    capture,
    safety,
    getAppWindowRects: () => appRects,
    onStateChanged: () => changes.push(1)
  })
  return {
    engine,
    overlays,
    capture,
    safety,
    synced,
    cleared,
    started,
    stopped,
    changes,
    get clearAllCount() {
      return clearAllCount
    },
    get settings() {
      return settings
    },
    setSettings(patch: Partial<Settings>) {
      settings = { ...settings, ...patch }
    },
    setDisplays(d: DisplayInfo[]) {
      displays = d
    },
    setAppRects(r: typeof appRects) {
      appRects = r
    }
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('EngineController', () => {
  it('starts in idle and capture starts only on enable', async () => {
    const t = setup()
    expect(t.engine.snapshot().state).toBe('idle')
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)]))
    expect(t.synced).toHaveLength(0)
    await t.engine.enable()
    expect(t.engine.snapshot().state).toBe('running')
    expect(t.started.sort()).toEqual(['1', '2'])
    t.engine.onRegionFrame(frame('1', [region(1, 10, 20, 300, 200)]))
    expect(t.synced).toHaveLength(1)
    expect(t.synced[0].displayId).toBe('1')
    expect(t.synced[0].frame.rectsDip).toEqual([{ x: 8, y: 18, width: 304, height: 204 }])
    expect(t.synced[0].frame.mode).toBe('fill')
    expect(t.synced[0].frame.opacity).toBe(1)
    expect(t.safety.active).toBe(1)
  })

  it('marks the session once and cleans it on pause/disable', async () => {
    const t = setup()
    await t.engine.enable()
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)]))
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 2))
    expect(t.safety.active).toBe(1)
    t.engine.pause()
    expect(t.engine.snapshot().state).toBe('paused')
    expect(t.clearAllCount).toBe(1)
    expect(t.stopped).toContain('*')
    expect(t.safety.clean).toBe(1)
    await t.engine.resume()
    expect(t.engine.snapshot().state).toBe('running')
    t.engine.disable()
    expect(t.engine.snapshot().state).toBe('idle')
    expect(t.safety.clean).toBe(1)
  })

  it('starts only the selected displays and reconciles selection changes', async () => {
    const t = setup({ selectedDisplayIds: ['2'] })
    await t.engine.enable()
    expect(t.started).toEqual(['2'])
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)]))
    expect(t.synced).toHaveLength(0)
    t.setSettings({ selectedDisplayIds: ['1'] })
    t.engine.onSettingsChanged()
    expect(t.stopped).toContain('2')
    expect(t.cleared).toContain('2')
    expect(t.capture.startDisplay).toHaveBeenCalledTimes(2)
    expect(t.capture.refreshConfig).toHaveBeenCalled()
  })

  it('suppresses overlays in preview mode without destroying detection', async () => {
    const t = setup({ previewMode: true })
    await t.engine.enable()
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)]))
    expect(t.synced.every((s) => s.frame.rectsDip.length === 0)).toBe(true)
    expect(t.safety.active).toBe(0)
    t.setSettings({ previewMode: false })
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 2))
    expect(t.synced.at(-1)?.frame.rectsDip.length).toBe(1)
  })

  it('uses boundary mode and low-resource animation flag from settings', async () => {
    const t = setup({ showBoundaries: true, lowResourceMode: true, overlayOpacity: 0.8 })
    await t.engine.enable()
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)]))
    expect(t.synced[0].frame.mode).toBe('boundary')
    expect(t.synced[0].frame.animate).toBe(false)
    expect(t.synced[0].frame.opacity).toBe(0.8)
  })

  it('builds capture config with effective fps and holes from zones and own windows', async () => {
    const t = setup({
      lowResourceMode: true,
      analysisFps: 60,
      exclusionZones: [{ displayId: '1', rectDip: { x: 10, y: 20, width: 100, height: 50 } }]
    }, [D2])
    t.setAppRects([{ x: 100, y: 100, width: 400, height: 300 }])
    const cfg = t.engine.getCaptureConfig('2')
    expect(cfg.analysisFps).toBe(10)
    expect(cfg.analysisLongestEdge).toBe(320)
    // zone belongs to display 1, app window rect applies to every display
    expect(cfg.detection.holesDip).toEqual([{ x: 100, y: 100, width: 400, height: 300 }])
    expect(cfg.detection.luminanceThreshold).toBe(24)
  })

  it('includes local exclusion zones for the matching display in absolute DIP', async () => {
    const t = setup({ exclusionZones: [{ displayId: '2', rectDip: { x: 5, y: 10, width: 50, height: 60 } }] })
    const cfg = t.engine.getCaptureConfig('2')
    expect(cfg.detection.holesDip).toEqual([{ x: 1925, y: 10, width: 50, height: 60 }])
  })

  it('emergency disable stops everything and pauses even when called twice', async () => {
    const t = setup()
    await t.engine.enable()
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)]))
    t.engine.emergencyDisable('shortcut')
    expect(t.engine.snapshot().state).toBe('paused')
    expect(t.safety.clean).toBe(1)
    t.engine.emergencyDisable('shortcut')
    expect(t.engine.snapshot().state).toBe('paused')
  })

  it('clears the display and retries with backoff after a capture fault', async () => {
    const t = setup({ selectedDisplayIds: ['1'] })
    await t.engine.enable()
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)]))
    t.engine.onCaptureFault('1', 'stream ended')
    expect(t.cleared).toContain('1')
    expect(t.engine.snapshot().state).toBe('running')
    const before = (t.capture.startDisplay as ReturnType<typeof vi.fn>).mock.calls.length
    vi.advanceTimersByTime(999)
    expect((t.capture.startDisplay as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before)
    vi.advanceTimersByTime(1)
    expect((t.capture.startDisplay as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before + 1)
  })

  it('enters fault after three consecutive capture failures', async () => {
    const t = setup({ selectedDisplayIds: ['1'] })
    await t.engine.enable()
    t.engine.onCaptureFault('1', 'no frames')
    t.engine.onCaptureFault('1', 'no frames')
    expect(t.engine.snapshot().state).toBe('running')
    t.engine.onCaptureFault('1', 'no frames')
    expect(t.engine.snapshot().state).toBe('fault')
    expect(t.engine.snapshot().reason).toContain('Screen capture failed')
    expect(t.engine.snapshot().displayIds).toEqual([])
    expect(t.safety.clean).toBeGreaterThanOrEqual(0)
  })

  it('disables overlays for a display on repeated feedback suspicion, then faults after three', async () => {
    const t = setup({ selectedDisplayIds: ['1'] })
    await t.engine.enable()
    // Baseline frame: bright content, no overlays on screen yet.
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 1, { overlayAreaRatio: 0.2, meanLuma: 120, frameHash: 1 }))
    expect(t.engine.snapshot().state).toBe('running')
    // Overlays are on and the captured frame collapses to near black across the display.
    const suspect = { overlayAreaRatio: 0.95, meanLuma: 4, frameHash: 7 }
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 2, suspect))
    expect(t.engine.snapshot().state).toBe('running')
    expect(t.synced.at(-1)?.frame.rectsDip).toEqual([])
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 3, suspect))
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 4, suspect))
    expect(t.engine.snapshot().state).toBe('fault')
    expect(t.engine.snapshot().reason).toContain('feedback loop')
  })

  it('a good frame resets the feedback streak', async () => {
    const t = setup({ selectedDisplayIds: ['1'] })
    await t.engine.enable()
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 1, { overlayAreaRatio: 0.2, meanLuma: 120, frameHash: 1 }))
    const suspect = { overlayAreaRatio: 0.95, meanLuma: 4, frameHash: 7 }
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 2, suspect))
    // Normal frame: luma is back, the streak ends.
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 3, { overlayAreaRatio: 0.2, meanLuma: 110, frameHash: 8 }))
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 4, suspect))
    t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 5, suspect))
    expect(t.engine.snapshot().state).toBe('running')
  })

  it('does not fault a dark-themed page that keeps its normal luma', async () => {
    const t = setup({ selectedDisplayIds: ['1'] })
    await t.engine.enable()
    const darkPage = { overlayAreaRatio: 0.93, meanLuma: 27, frameHash: 3 }
    for (let i = 1; i <= 6; i++) {
      t.engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], i, darkPage))
    }
    expect(t.engine.snapshot().state).toBe('running')
    expect(t.synced.at(-1)?.frame.rectsDip).not.toEqual([])
  })

  it('safe mode keeps the engine in safe state until the user enables it', async () => {
    const t = setup()
    t.engine.initSafeMode(true)
    expect(t.engine.snapshot().state).toBe('safe')
    expect(t.engine.snapshot().safeMode).toBe(true)
    await t.engine.enable()
    expect(t.engine.snapshot().state).toBe('running')
    expect(t.engine.snapshot().safeMode).toBe(false)
  })

  it('blocks enable on an unsupported OS build', async () => {
    const overlays: EngineOverlays = { sync: () => undefined, clear: () => undefined, clearAll: () => undefined, visibleCount: () => 0 }
    const engine = new EngineController({
      settings: () => ({ ...DEFAULT_SETTINGS }),
      displays: () => [],
      overlays,
      capture: { startDisplay: async () => undefined, stopDisplay: () => undefined, stopAll: () => undefined, refreshConfig: () => undefined },
      safety: { markActive: () => undefined, markClean: () => undefined },
      overlaySupported: false
    })
    await engine.enable()
    expect(engine.snapshot().state).toBe('fault')
    expect(engine.snapshot().reason).toContain('build 19041')
  })

  it('suppress hides overlays for the given time and then resumes', async () => {
    let now = 1000
    const t = setup({ selectedDisplayIds: ['1'] })
    const engine = new EngineController({
      settings: () => t.settings,
      displays: () => [D1, D2],
      overlays: t.overlays,
      capture: t.capture,
      safety: t.safety,
      now: () => now
    })
    await engine.enable()
    engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)]))
    expect(t.synced.at(-1)?.frame.rectsDip.length).toBe(1)
    engine.suppress(3000)
    engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 2))
    expect(t.synced.at(-1)?.frame.rectsDip).toEqual([])
    now += 3001
    engine.onRegionFrame(frame('1', [region(1, 0, 0, 100, 100)], 3))
    expect(t.synced.at(-1)?.frame.rectsDip.length).toBe(1)
  })

  it('emits accuracy results when a measurement target is set', async () => {
    const results: Array<{ maxEdgeErrorDip: number | null }> = []
    const settings = { ...DEFAULT_SETTINGS, selectedDisplayIds: ['1'] }
    const overlays: EngineOverlays = { sync: () => undefined, clear: () => undefined, clearAll: () => undefined, visibleCount: () => 0 }
    const engine = new EngineController({
      settings: () => settings,
      displays: () => [D1],
      overlays,
      capture: { startDisplay: async () => undefined, stopDisplay: () => undefined, stopAll: () => undefined, refreshConfig: () => undefined },
      safety: { markActive: () => undefined, markClean: () => undefined },
      onAccuracy: (r) => results.push(r)
    })
    await engine.enable()
    engine.setMeasurementTarget('1', { x: 100, y: 100, width: 200, height: 150 })
    engine.onRegionFrame(frame('1', [region(1, 101, 100, 200, 150)]))
    expect(results).toHaveLength(1)
    expect(results[0].maxEdgeErrorDip).toBe(1)
  })
})
