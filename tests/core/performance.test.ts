import { describe, expect, it } from 'vitest'
import { RollingStats } from '@core/performance/rollingStats'
import { FpsCounter } from '@core/performance/fpsCounter'
import { PerformanceMonitor } from '../../src/main/services/performanceMonitor'
import type { RegionFrame } from '@shared/types'

describe('RollingStats', () => {
  it('computes nearest-rank percentiles on known sets', () => {
    const s = new RollingStats(100)
    for (let i = 1; i <= 100; i++) s.push(i)
    expect(s.percentile(50)).toBe(50)
    expect(s.percentile(95)).toBe(95)
    expect(s.percentile(100)).toBe(100)
    expect(s.percentile(0)).toBe(1)
    expect(s.percentile(99.5)).toBe(100)
  })

  it('keeps only the newest values and computes the mean', () => {
    const s = new RollingStats(3)
    s.push(10)
    s.push(20)
    s.push(30)
    s.push(40)
    expect(s.count).toBe(3)
    expect(s.mean()).toBe(30)
    expect(s.percentile(50)).toBe(30)
    expect(s.latest()).toBe(40)
    s.clear()
    expect(s.count).toBe(0)
    expect(s.percentile(50)).toBe(0)
  })

  it('ignores non-finite values and handles an empty window', () => {
    const s = new RollingStats(4)
    s.push(Number.NaN)
    s.push(Number.POSITIVE_INFINITY)
    expect(s.count).toBe(0)
    expect(s.mean()).toBe(0)
  })
})

describe('FpsCounter', () => {
  it('reports the event rate over a one second window', () => {
    const c = new FpsCounter(1000)
    // 30 events, 33.33 ms apart, from 0 to 966 ms
    let last = 0
    for (let i = 0; i < 30; i++) last = c.tick(Math.round(i * (1000 / 30)))
    expect(c.fps()).toBe(30)
    expect(last).toBe(30)
  })

  it('prunes events that fall out of the window', () => {
    const c = new FpsCounter(1000)
    for (let i = 0; i < 10; i++) c.tick(i * 100) // 0..900
    // cutoff = 500: events at 0..500 (6 events) fall out; 600,700,800,900 remain
    expect(c.sample(1500)).toBe(4)
    expect(c.sample(5000)).toBe(0)
    c.reset()
    expect(c.fps()).toBe(0)
  })
})

describe('PerformanceMonitor', () => {
  it('aggregates frame latency, FPS, CPU, memory and an honest null GPU', () => {
    let now = 0
    const monitor = new PerformanceMonitor({
      now: () => now,
      getAppMetrics: () => [
        { cpu: { percentCPUUsage: 1.2 }, memory: { workingSetSize: 100 * 1024 } },
        { cpu: { percentCPUUsage: 0.3 }, memory: { workingSetSize: 50 * 1024 } }
      ],
      gpu: undefined
    })
    const makeFrame = (seq: number, ms: number): RegionFrame => ({
      seq,
      displayId: '1',
      tsMs: now,
      regions: [],
      stats: { meanLuma: 0, overlayAreaRatio: 0, frameHash: seq },
      processingMs: ms
    })
    for (let i = 0; i <= 30; i++) {
      now = i * 33
      monitor.recordFrame(makeFrame(i, 5 + i))
    }
    monitor.recordHeartbeat({ displayId: '1', captureFps: 60, analysisFps: 30 })
    const snap = monitor.snapshot()
    expect(snap.gpuPercent).toBeNull()
    expect(snap.cpuPercent).toBeCloseTo(1.5, 5)
    expect(snap.memoryMb).toBe(150)
    expect(snap.analysisFps).toBe(31)
    expect(snap.captureFps).toBe(60)
    // latencies 5..35: nearest-rank p50 = 20, p95 = 34
    expect(snap.latencyMsP50).toBeCloseTo(20, 1)
    expect(snap.latencyMsP95).toBeCloseTo(34, 1)
    expect(snap.regionCount).toBe(0)
  })

  it('returns zero activity when idle and tolerates metric errors', () => {
    const monitor = new PerformanceMonitor({
      now: () => 10_000,
      getAppMetrics: () => {
        throw new Error('no metrics')
      }
    })
    const snap = monitor.snapshot()
    expect(snap.analysisFps).toBe(0)
    expect(snap.captureFps).toBe(0)
    expect(snap.cpuPercent).toBe(0)
    expect(snap.memoryMb).toBe(0)
    expect(snap.latencyMsP95).toBe(0)
  })
})
