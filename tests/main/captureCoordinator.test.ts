import { afterEach, describe, expect, it, vi } from 'vitest'
import { CaptureCoordinator, type CaptureWindowLike, type CaptureSourceInfo } from '../../src/main/capture/captureCoordinator'
import type { CaptureRuntimeConfig, DisplayInfo, RegionFrame } from '@shared/types'

const D1: DisplayInfo = {
  id: '1',
  label: 'Main',
  boundsDip: { x: 0, y: 0, width: 1920, height: 1080 },
  scaleFactor: 1,
  physical: { width: 1920, height: 1080 },
  internal: true
}
const D2: DisplayInfo = { ...D1, id: '2', label: 'Side', physical: { width: 1280, height: 720 }, boundsDip: { x: 1920, y: 0, width: 1280, height: 720 } }

const CONFIG: CaptureRuntimeConfig = {
  detection: {
    sensitivity: 0.5,
    luminanceThreshold: 24,
    hysteresis: 8,
    minRegionWidthDip: 24,
    minRegionHeightDip: 24,
    minRegionAreaDip2: 1024,
    minFillRatio: 0.35,
    confidenceThreshold: 0.45,
    morphCloseRadiusDip: 4,
    maxRegions: 24,
    temporalAlpha: 0.35,
    birthFrames: 2,
    deathFrames: 8,
    holesDip: []
  },
  analysisFps: 30,
  analysisLongestEdge: 640,
  lowResourceMode: false
}

class FakeCaptureWindow implements CaptureWindowLike {
  destroyed = false
  sent: Array<{ channel: string; payload: unknown }> = []
  private load: (() => void) | null = null
  webContents = {
    send: (channel: string, payload?: unknown) => {
      this.sent.push({ channel, payload })
    },
    once: (_event: 'did-finish-load', cb: () => void) => {
      this.load = cb
    },
    isDestroyed: () => this.destroyed
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
  destroy(): void {
    this.destroyed = true
  }
  completeLoad(): void {
    this.load?.()
    this.load = null
  }
}

function setup(sources: CaptureSourceInfo[] = [{ id: 'screen:0:0', display_id: '1' }, { id: 'screen:1:0', display_id: '2' }]) {
  const windows: FakeCaptureWindow[] = []
  const coord = new CaptureCoordinator({
    createWindow: () => {
      const w = new FakeCaptureWindow()
      windows.push(w)
      return w
    },
    getSources: async () => sources,
    getConfig: () => CONFIG,
    watchdogMs: 1500
  })
  return { coord, windows }
}

function flush(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0))
}

afterEach(() => {
  vi.useRealTimers()
})

describe('CaptureCoordinator', () => {
  it('creates one hidden window and sends a start payload with the display source', async () => {
    const { coord, windows } = setup()
    const p = coord.startDisplay(D1)
    await flush()
    expect(windows).toHaveLength(1)
    expect(windows[0].sent).toHaveLength(0) // waiting for capture:ready
    coord.handleCaptureReady()
    await p
    expect(windows[0].sent).toHaveLength(1)
    expect(windows[0].sent[0].channel).toBe('capture:start')
    expect(windows[0].sent[0].payload).toMatchObject({
      displayId: '1',
      sourceId: 'screen:0:0',
      physical: { width: 1920, height: 1080 },
      boundsDip: { x: 0, y: 0, width: 1920, height: 1080 },
      config: CONFIG
    })
    expect(coord.activeDisplays()).toEqual(['1'])
  })

  it('ignores a duplicate start and uses the same window for a second display', async () => {
    const { coord, windows } = setup()
    const p1 = coord.startDisplay(D1)
    await flush()
    coord.handleCaptureReady()
    await p1
    const p2 = coord.startDisplay(D1)
    await p2
    expect(windows[0].sent).toHaveLength(1)
    const p3 = coord.startDisplay(D2)
    await flush()
    await p3
    expect(windows).toHaveLength(1)
    expect(windows[0].sent).toHaveLength(2)
    expect(windows[0].sent[1].payload).toMatchObject({ displayId: '2', sourceId: 'screen:1:0' })
  })

  it('reports a fault when no source matches the display', async () => {
    const { coord } = setup([{ id: 'screen:0:0', display_id: '1' }])
    const faults: Array<{ displayId: string; message: string }> = []
    coord.on('fault', (f) => faults.push(f))
    const p = coord.startDisplay(D2)
    await flush()
    await p
    expect(faults).toHaveLength(1)
    expect(faults[0].message).toContain('No capture source')
    expect(coord.activeDisplays()).toEqual([])
  })

  it('forwards frames and heartbeats and resets the watchdog', async () => {
    vi.useFakeTimers()
    const { coord, windows } = setup()
    const p = coord.startDisplay(D1)
    await Promise.resolve()
    await Promise.resolve()
    coord.handleCaptureReady()
    await p
    const frames: RegionFrame[] = []
    const beats: string[] = []
    coord.on('frame', (f) => frames.push(f))
    coord.on('heartbeat', (h) => beats.push(h.displayId))
    vi.advanceTimersByTime(1000)
    coord.handleHeartbeat({ displayId: '1', captureFps: 60, analysisFps: 30 })
    vi.advanceTimersByTime(1000)
    coord.handleFrame({ seq: 1, displayId: '1', tsMs: 1, regions: [], stats: { meanLuma: 0, overlayAreaRatio: 0, frameHash: 1 }, processingMs: 1 })
    vi.advanceTimersByTime(1000)
    expect(coord.activeDisplays()).toEqual(['1'])
    expect(frames).toHaveLength(1)
    expect(beats).toEqual(['1'])
  })

  it('emits a fault and stops the display when frames stop', async () => {
    vi.useFakeTimers()
    const { coord, windows } = setup()
    const faults: string[] = []
    coord.on('fault', (f) => faults.push(f.message))
    const p = coord.startDisplay(D1)
    await Promise.resolve()
    await Promise.resolve()
    coord.handleCaptureReady()
    await p
    coord.handleStarted({ displayId: '1', frameWidth: 1920, frameHeight: 1080 })
    vi.advanceTimersByTime(1500)
    expect(faults).toEqual(['No frames from the capture stream'])
    expect(coord.activeDisplays()).toEqual([])
    expect(windows[0].sent.at(-1)?.channel).toBe('capture:stop')
  })

  it('allows a longer grace period for the stream to start, then uses the strict watchdog', async () => {
    vi.useFakeTimers()
    const { coord, windows } = setup()
    const faults: string[] = []
    coord.on('fault', (f) => faults.push(f.message))
    const p = coord.startDisplay(D1)
    await Promise.resolve()
    await Promise.resolve()
    coord.handleCaptureReady()
    await p
    // Waiting for the first stream does not trip the 1500 ms frame watchdog.
    vi.advanceTimersByTime(5000)
    expect(faults).toEqual([])
    expect(coord.activeDisplays()).toEqual(['1'])
    coord.handleStarted({ displayId: '1', frameWidth: 1920, frameHeight: 1080 })
    vi.advanceTimersByTime(1500)
    expect(faults).toEqual(['No frames from the capture stream'])
    expect(coord.activeDisplays()).toEqual([])
  })

  it('faults when the stream never starts within the grace period', async () => {
    vi.useFakeTimers()
    const { coord, windows } = setup()
    const faults: string[] = []
    coord.on('fault', (f) => faults.push(f.message))
    const p = coord.startDisplay(D1)
    await Promise.resolve()
    await Promise.resolve()
    coord.handleCaptureReady()
    await p
    vi.advanceTimersByTime(6000)
    expect(faults).toEqual(['No frames from the capture stream'])
    expect(coord.activeDisplays()).toEqual([])
  })

  it('stopAll sends capture:stop and refreshConfig pushes config', async () => {
    const { coord, windows } = setup()
    const p1 = coord.startDisplay(D1)
    await flush()
    coord.handleCaptureReady()
    await p1
    coord.refreshConfig()
    expect(windows[0].sent.at(-1)).toMatchObject({ channel: 'capture:config', payload: { displayId: '1', config: CONFIG } })
    coord.stopAll()
    expect(windows[0].sent.at(-1)).toMatchObject({ channel: 'capture:stop', payload: { displayId: '1' } })
    expect(coord.activeDisplays()).toEqual([])
    coord.destroy()
    expect(windows[0].destroyed).toBe(true)
  })
})
