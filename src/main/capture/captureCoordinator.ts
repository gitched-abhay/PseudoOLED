import { IPC } from '@shared/ipcChannels'
import { WATCHDOG_MS } from '@shared/defaults'
import type {
  CaptureHeartbeat,
  CaptureRuntimeConfig,
  CaptureStartPayload,
  CaptureStarted,
  DisplayInfo,
  RegionFrame
} from '@shared/types'
import { nullLogger, type LoggerLike } from '../services/logger'

export interface CaptureWindowLike {
  webContents: {
    send(channel: string, payload?: unknown): void
    once(event: 'did-finish-load', cb: () => void): void
    isDestroyed(): boolean
  }
  isDestroyed(): boolean
  destroy(): void
}

export interface CaptureSourceInfo {
  id: string
  display_id: string
}

export interface CaptureCoordinatorDeps {
  createWindow(): CaptureWindowLike
  getSources(): Promise<CaptureSourceInfo[]>
  getConfig(displayId: string): CaptureRuntimeConfig
  logger?: LoggerLike
  watchdogMs?: number
  /** Grace period for a stream to start before the first frame or heartbeat arrives. */
  startTimeoutMs?: number
  loadTimeoutMs?: number
  now?: () => number
}

interface CaptureEvents {
  frame: RegionFrame
  fault: { displayId: string; message: string }
  heartbeat: CaptureHeartbeat
  started: CaptureStarted
}

interface ActiveCapture {
  display: DisplayInfo
  timer: ReturnType<typeof setTimeout> | null
  startedAt: number
}

/**
 * Main-process half of screen capture. Owns the hidden capture window, maps displays to
 * desktopCapturer sources, forwards config, and watches each stream for silence.
 */
export class CaptureCoordinator {
  private readonly deps: CaptureCoordinatorDeps
  private readonly logger: LoggerLike
  private readonly watchdogMs: number
  private readonly startTimeoutMs: number
  private readonly loadTimeoutMs: number
  private readonly now: () => number
  private win: CaptureWindowLike | null = null
  private readyPromise: Promise<CaptureWindowLike> | null = null
  private windowReady = false
  private readyWaiters: Array<() => void> = []
  private readonly active = new Map<string, ActiveCapture>()
  private readonly handlers: { [K in keyof CaptureEvents]: Array<(payload: CaptureEvents[K]) => void> } = {
    frame: [],
    fault: [],
    heartbeat: [],
    started: []
  }

  constructor(deps: CaptureCoordinatorDeps) {
    this.deps = deps
    this.logger = deps.logger ?? nullLogger
    this.watchdogMs = deps.watchdogMs ?? WATCHDOG_MS
    this.startTimeoutMs = deps.startTimeoutMs ?? 6000
    this.loadTimeoutMs = deps.loadTimeoutMs ?? 4000
    this.now = deps.now ?? (() => Date.now())
  }

  on<K extends keyof CaptureEvents>(event: K, cb: (payload: CaptureEvents[K]) => void): () => void {
    this.handlers[event].push(cb)
    return () => {
      const list = this.handlers[event] as Array<(payload: CaptureEvents[K]) => void>
      const index = list.indexOf(cb)
      if (index >= 0) list.splice(index, 1)
    }
  }

  activeDisplays(): string[] {
    return Array.from(this.active.keys())
  }

  async startDisplay(display: DisplayInfo): Promise<void> {
    if (this.active.has(display.id)) return
    let win: CaptureWindowLike
    try {
      win = await this.ensureWindow()
      const sources = await this.deps.getSources()
      if (this.active.has(display.id)) return
      if (win.isDestroyed()) {
        this.win = null
        this.emitFault(display.id, 'Capture window is not available')
        return
      }
      const source = sources.find((s) => s.display_id === display.id)
      if (!source) {
        this.emitFault(display.id, `No capture source found for display ${display.id}`)
        return
      }
      const payload: CaptureStartPayload = {
        displayId: display.id,
        sourceId: source.id,
        physical: display.physical,
        boundsDip: display.boundsDip,
        config: this.deps.getConfig(display.id)
      }
      const entry: ActiveCapture = { display, timer: null, startedAt: this.now() }
      this.active.set(display.id, entry)
      // First load of the hidden capture window and getUserMedia can take a few seconds.
      this.resetWatchdog(entry, Math.max(this.watchdogMs, this.startTimeoutMs))
      win.webContents.send(IPC.captureStart, payload)
      this.logger.info('capture: start requested', {
        displayId: display.id,
        sourceId: source.id,
        physical: display.physical
      })
    } catch (error) {
      this.emitFault(display.id, error instanceof Error ? error.message : String(error))
    }
  }

  stopDisplay(displayId: string): void {
    const entry = this.active.get(displayId)
    if (!entry) return
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = null
    this.active.delete(displayId)
    if (this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      this.win.webContents.send(IPC.captureStop, { displayId })
    }
  }

  stopAll(): void {
    for (const id of Array.from(this.active.keys())) this.stopDisplay(id)
  }

  /** Push the current detection config to every active capture stream. */
  refreshConfig(): void {
    if (!this.win || this.win.isDestroyed() || this.win.webContents.isDestroyed()) return
    for (const [displayId] of this.active) {
      this.win.webContents.send(IPC.captureConfig, { displayId, config: this.deps.getConfig(displayId) })
    }
  }

  handleHeartbeat(heartbeat: CaptureHeartbeat): void {
    const entry = this.active.get(heartbeat.displayId)
    if (!entry) return
    this.resetWatchdog(entry)
    this.emit('heartbeat', heartbeat)
  }

  handleFrame(frame: RegionFrame): void {
    const entry = this.active.get(frame.displayId)
    if (!entry) return
    this.resetWatchdog(entry)
    this.emit('frame', frame)
  }

  /** The hidden capture page has loaded and registered its listeners. */
  handleCaptureReady(): void {
    this.windowReady = true
    const waiters = this.readyWaiters
    this.readyWaiters = []
    for (const waiter of waiters) waiter()
  }

  handleStarted(payload: CaptureStarted): void {
    const entry = this.active.get(payload.displayId)
    if (!entry) return
    this.logger.info('capture: stream started', payload)
    // Stream is up: from here on the strict frame watchdog applies.
    this.resetWatchdog(entry)
    this.emit('started', payload)
  }

  handleFault(displayId: string, message: string): void {
    this.stopDisplay(displayId)
    this.emitFault(displayId, message)
  }

  destroy(): void {
    this.stopAll()
    if (this.win && !this.win.isDestroyed()) {
      try {
        if (!this.win.webContents.isDestroyed()) this.win.webContents.send(IPC.captureShutdown, {})
        this.win.destroy()
      } catch {
        // Teardown races are not actionable.
      }
    }
    this.win = null
    this.windowReady = false
    this.readyPromise = null
    const waiters = this.readyWaiters
    this.readyWaiters = []
    for (const waiter of waiters) waiter()
  }

  private ensureWindow(): Promise<CaptureWindowLike> {
    if (this.win && !this.win.isDestroyed()) {
      if (this.windowReady) return Promise.resolve(this.win)
      return this.waitForReady(this.win)
    }
    if (this.readyPromise) return this.readyPromise
    const win = this.deps.createWindow()
    this.win = win
    this.windowReady = false
    this.readyPromise = this.waitForReady(win)
    return this.readyPromise
  }

  /**
   * Resolve once the capture page reports that its listeners are registered (capture:ready),
   * or after a fallback timeout so a broken page still fails loudly instead of hanging.
   */
  private waitForReady(win: CaptureWindowLike): Promise<CaptureWindowLike> {
    return new Promise<CaptureWindowLike>((resolve) => {
      let settled = false
      const finish = (): void => {
        if (settled) return
        settled = true
        this.readyPromise = null
        resolve(win)
      }
      this.readyWaiters.push(finish)
      const timer = setTimeout(finish, this.loadTimeoutMs)
      if (typeof timer === 'object' && timer && 'unref' in timer) {
        ;(timer as { unref(): void }).unref()
      }
    })
  }

  private resetWatchdog(entry: ActiveCapture, timeoutMs: number = this.watchdogMs): void {
    if (entry.timer) clearTimeout(entry.timer)
    const displayId = entry.display.id
    entry.timer = setTimeout(() => {
      if (this.active.get(displayId) !== entry) return
      this.logger.warn('capture: watchdog expired (no frames or heartbeat)', { displayId })
      this.stopDisplay(displayId)
      this.emitFault(displayId, 'No frames from the capture stream')
    }, timeoutMs)
    if (typeof entry.timer === 'object' && entry.timer && 'unref' in entry.timer) {
      ;(entry.timer as { unref(): void }).unref()
    }
  }

  private emitFault(displayId: string, message: string): void {
    this.logger.warn('capture: fault', { displayId, message })
    this.emit('fault', { displayId, message })
  }

  private emit<K extends keyof CaptureEvents>(event: K, payload: CaptureEvents[K]): void {
    for (const cb of this.handlers[event]) {
      try {
        cb(payload)
      } catch (error) {
        this.logger.error('capture: event handler failed', { event, error: String(error) })
      }
    }
  }
}
