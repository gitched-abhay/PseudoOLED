import type { DisplayInfo, OverlayFrame } from '@shared/types'
import { WATCHDOG_MS } from '@shared/defaults'
import { IPC } from '@shared/ipcChannels'
import { nullLogger, type LoggerLike } from '../services/logger'

export interface OverlayWindowOptions {
  x: number
  y: number
  width: number
  height: number
  displayId: string
}

export interface OverlayWebContents {
  send(channel: string, payload?: unknown): void
  isDestroyed(): boolean
  once(event: 'did-finish-load', cb: () => void): void
}

export interface OverlayWindowLike {
  setIgnoreMouseEvents(ignore: boolean): void
  setAlwaysOnTop(flag: boolean, level?: string): void
  isAlwaysOnTop(): boolean
  setContentProtection(enable: boolean): void
  setBounds(bounds: { x: number; y: number; width: number; height: number }): void
  showInactive(): void
  hide(): void
  isDestroyed(): boolean
  destroy(): void
  moveTop(): void
  webContents: OverlayWebContents
}

export interface OverlayManagerDeps {
  createWindow(options: OverlayWindowOptions): OverlayWindowLike
  displays: () => DisplayInfo[]
  logger?: LoggerLike
  watchdogMs?: number
  now?: () => number
}

interface Entry {
  display: DisplayInfo
  win: OverlayWindowLike
  ready: boolean
  pending: OverlayFrame | null
  seq: number
  timer: ReturnType<typeof setTimeout> | null
  shown: boolean
  lastCount: number
}

/**
 * Owns one transparent, click-through, topmost overlay window per display.
 * All Windows-specific window flags are set here so they can be asserted with a fake window.
 */
export class OverlayManager {
  private readonly entries = new Map<string, Entry>()
  private readonly deps: OverlayManagerDeps
  private readonly logger: LoggerLike
  private readonly watchdogMs: number

  constructor(deps: OverlayManagerDeps) {
    this.deps = deps
    this.logger = deps.logger ?? nullLogger
    this.watchdogMs = deps.watchdogMs ?? WATCHDOG_MS
  }

  visibleCount(): number {
    let n = 0
    for (const entry of this.entries.values()) {
      if (entry.shown && entry.lastCount > 0 && !entry.win.isDestroyed()) n++
    }
    return n
  }

  isShown(displayId: string): boolean {
    const e = this.entries.get(displayId)
    return Boolean(e && e.shown && e.lastCount > 0)
  }

  /**
   * Send the newest frame for a display. Empty rects hide the overlay without destroying the
   * window. Non-empty rects create the window on first use and reset the stale-frame watchdog.
   */
  sync(display: DisplayInfo, frame: OverlayFrame): void {
    let entry = this.entries.get(display.id)
    if (!entry) {
      if (frame.rectsDip.length === 0) return
      entry = this.createEntry(display)
    }
    if (entry.win.isDestroyed()) {
      this.entries.delete(display.id)
      if (frame.rectsDip.length === 0) return
      entry = this.createEntry(display)
    }
    const boundsChanged =
      entry.display.boundsDip.x !== display.boundsDip.x ||
      entry.display.boundsDip.y !== display.boundsDip.y ||
      entry.display.boundsDip.width !== display.boundsDip.width ||
      entry.display.boundsDip.height !== display.boundsDip.height
    entry.display = display
    if (boundsChanged) entry.win.setBounds(display.boundsDip)

    this.resetWatchdog(entry)
    entry.seq++
    const outbound: OverlayFrame = { ...frame, seq: entry.seq }
    this.send(entry, IPC.overlayFrame, outbound)
    entry.lastCount = frame.rectsDip.length
    if (frame.rectsDip.length === 0) {
      entry.shown = false
      entry.win.hide()
    } else {
      // Re-assert topmost if another app took the band, without stealing focus.
      if (!entry.win.isAlwaysOnTop()) {
        entry.win.setAlwaysOnTop(true, 'screen-saver')
        entry.win.moveTop()
      }
      if (!entry.shown) {
        entry.win.showInactive()
        entry.shown = true
      }
    }
  }

  /** Clear and destroy a display's overlay window (fault, disable, display removed). */
  clear(displayId: string): void {
    const entry = this.entries.get(displayId)
    if (!entry) return
    this.destroyEntry(displayId, entry)
  }

  clearAll(): void {
    for (const id of Array.from(this.entries.keys())) {
      const entry = this.entries.get(id)
      if (entry) this.destroyEntry(id, entry)
    }
    this.entries.clear()
  }

  destroyAll(): void {
    this.clearAll()
  }

  private createEntry(display: DisplayInfo): Entry {
    const win = this.deps.createWindow({
      x: display.boundsDip.x,
      y: display.boundsDip.y,
      width: display.boundsDip.width,
      height: display.boundsDip.height,
      displayId: display.id
    })
    win.setIgnoreMouseEvents(true)
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setContentProtection(true)
    win.setBounds(display.boundsDip)
    win.showInactive()
    const entry: Entry = {
      display,
      win,
      ready: false,
      pending: null,
      seq: 0,
      timer: null,
      shown: false,
      lastCount: 0
    }
    win.webContents.once('did-finish-load', () => {
      entry.ready = true
      if (entry.pending) {
        const pending = entry.pending
        entry.pending = null
        if (!win.isDestroyed()) win.webContents.send(IPC.overlayFrame, pending)
      }
    })
    this.entries.set(display.id, entry)
    this.logger.info('overlay: window created', { displayId: display.id, bounds: display.boundsDip })
    return entry
  }

  private send(entry: Entry, channel: string, payload: unknown): void {
    if (entry.win.isDestroyed() || entry.win.webContents.isDestroyed()) return
    if (!entry.ready) {
      entry.pending = payload as OverlayFrame
      return
    }
    entry.win.webContents.send(channel, payload)
  }

  private resetWatchdog(entry: Entry): void {
    if (entry.timer) clearTimeout(entry.timer)
    const displayId = entry.display.id
    entry.timer = setTimeout(() => {
      const current = this.entries.get(displayId)
      if (!current || current !== entry) return
      this.logger.warn('overlay: frame watchdog expired, removing overlay', { displayId })
      this.destroyEntry(displayId, current)
    }, this.watchdogMs)
    if (typeof entry.timer === 'object' && entry.timer && 'unref' in entry.timer) {
      ;(entry.timer as { unref(): void }).unref()
    }
  }

  private destroyEntry(displayId: string, entry: Entry): void {
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = null
    this.entries.delete(displayId)
    const win = entry.win
    if (win.isDestroyed()) return
    try {
      if (!win.webContents.isDestroyed()) win.webContents.send(IPC.overlayClear, {})
    } catch {
      // Window may be mid-teardown.
    }
    try {
      win.hide()
      win.destroy()
    } catch {
      // Already destroyed.
    }
  }
}
