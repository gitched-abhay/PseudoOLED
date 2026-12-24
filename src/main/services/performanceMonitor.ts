import { METRICS_PUSH_MS } from '@shared/defaults'
import type { CaptureHeartbeat, MetricsSnapshot, RegionFrame } from '@shared/types'
import { FpsCounter } from '@core/performance/fpsCounter'
import { RollingStats } from '@core/performance/rollingStats'
import { GpuSampler } from './gpuCounters'
import { nullLogger, type LoggerLike } from './logger'

export interface AppMetricLike {
  cpu?: { percentCPUUsage?: number }
  memory?: { workingSetSize?: number }
}

export interface PerformanceMonitorOptions {
  getAppMetrics: () => AppMetricLike[]
  logger?: LoggerLike
  gpu?: GpuSampler
  pushMs?: number
  now?: () => number
  onPush?: (metrics: MetricsSnapshot) => void
}

/**
 * Collects honest runtime metrics: analysis FPS from region frames, capture FPS from renderer
 * heartbeats, p50/p95 processing latency, CPU and memory from Electron app metrics, GPU load
 * when the sampler can read it or null.
 */
export class PerformanceMonitor {
  private readonly opts: PerformanceMonitorOptions
  private readonly logger: LoggerLike
  private readonly gpu: GpuSampler | null
  private readonly now: () => number
  private readonly analysisFrames = new FpsCounter(1000)
  private readonly captureFpsByDisplay = new Map<string, { fps: number; tsMs: number }>()
  private readonly analysisFpsByDisplay = new Map<string, number>()
  private readonly latency = new RollingStats(240)
  private readonly frameIntervals = new RollingStats(240)
  private regionCount = 0
  private dropCount = 0
  private lastRegionFrameTs = 0
  private timer: ReturnType<typeof setInterval> | null = null
  private lastLogTs = 0

  constructor(options: PerformanceMonitorOptions) {
    this.opts = options
    this.logger = options.logger ?? nullLogger
    this.gpu = options.gpu ?? null
    this.now = options.now ?? (() => Date.now())
  }

  start(): void {
    if (this.timer) return
    const pushMs = this.opts.pushMs ?? METRICS_PUSH_MS
    this.timer = setInterval(() => {
      this.gpu?.sample()
      this.emit()
    }, pushMs)
    if (typeof this.timer === 'object' && this.timer && 'unref' in this.timer) {
      ;(this.timer as { unref(): void }).unref()
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  recordFrame(frame: RegionFrame): void {
    const now = this.now()
    if (this.lastRegionFrameTs > 0) {
      const gap = now - this.lastRegionFrameTs
      if (gap > 0) this.frameIntervals.push(gap)
    }
    this.lastRegionFrameTs = now
    this.analysisFrames.tick(now)
    if (frame.processingMs >= 0) this.latency.push(frame.processingMs)
    this.regionCount = frame.regions.length
    if (frame.seq > 0) this.dropCount = Math.max(0, this.dropCount)
  }

  recordHeartbeat(hb: CaptureHeartbeat): void {
    this.captureFpsByDisplay.set(hb.displayId, { fps: hb.captureFps, tsMs: this.now() })
    this.analysisFpsByDisplay.set(hb.displayId, hb.analysisFps)
  }

  noteDroppedFrame(): void {
    this.dropCount++
  }

  resetForIdle(): void {
    this.regionCount = 0
    this.lastRegionFrameTs = 0
    this.analysisFrames.reset()
    this.latency.clear()
    this.frameIntervals.clear()
  }

  snapshot(): MetricsSnapshot {
    const now = this.now()
    let cpu = 0
    let memoryKb = 0
    try {
      for (const m of this.opts.getAppMetrics()) {
        cpu += m.cpu?.percentCPUUsage ?? 0
        memoryKb += m.memory?.workingSetSize ?? 0
      }
    } catch {
      // Metrics are best-effort and must never break the engine.
    }
    // Capture FPS is the average over displays that reported a heartbeat in the last 3 s.
    let captureFps = 0
    let fresh = 0
    for (const entry of this.captureFpsByDisplay.values()) {
      if (now - entry.tsMs <= 3000) {
        captureFps += entry.fps
        fresh++
      }
    }
    if (fresh > 0) captureFps = captureFps / fresh
    const analysisFromHeartbeats = Array.from(this.analysisFpsByDisplay.values())
    const analysisFps =
      this.lastRegionFrameTs > 0 && now - this.lastRegionFrameTs <= 3000
        ? this.analysisFrames.sample(now)
        : 0
    void analysisFromHeartbeats
    return {
      analysisFps: Math.round(analysisFps * 10) / 10,
      captureFps: Math.round(captureFps * 10) / 10,
      latencyMsP50: Math.round(this.latency.percentile(50) * 100) / 100,
      latencyMsP95: Math.round(this.latency.percentile(95) * 100) / 100,
      cpuPercent: Math.round(cpu * 10) / 10,
      memoryMb: Math.round(memoryKb / 1024),
      gpuPercent: this.gpu ? this.gpu.value : null,
      regionCount: this.regionCount,
      dropCount: this.dropCount,
      tsMs: now
    }
  }

  private emit(): void {
    const metrics = this.snapshot()
    this.opts.onPush?.(metrics)
    const now = this.now()
    if (now - this.lastLogTs >= 10_000) {
      this.lastLogTs = now
      this.logger.debug('metrics', {
        fps: metrics.analysisFps,
        captureFps: metrics.captureFps,
        p95: metrics.latencyMsP95,
        cpu: metrics.cpuPercent,
        memMb: metrics.memoryMb,
        gpu: metrics.gpuPercent,
        regions: metrics.regionCount
      })
    }
  }
}
