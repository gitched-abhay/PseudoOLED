import { IPC } from '@shared/ipcChannels'
import type { DisplayInfo, PatternSpec, PatternType, Rect } from '@shared/types'
import { nullLogger, type LoggerLike } from '../services/logger'

export interface PatternWindowLike {
  isDestroyed(): boolean
  destroy(): void
  focus(): void
  hide(): void
  webContents: {
    send(channel: string, payload?: unknown): void
    once(event: 'did-finish-load', cb: () => void): void
    isDestroyed(): boolean
  }
}

export interface CalibrationDeps {
  createWindow(display: DisplayInfo, measurementLocalDip: Rect): PatternWindowLike
  displays: () => DisplayInfo[]
  logger?: LoggerLike
}

export interface PatternPayload {
  type: PatternType
  /** Measurement rectangle in display-local DIP (only for type 'measurement'). */
  measurementRectDip: Rect | null
  hint: string
}

/** The known black rectangle the measurement pattern draws (display-local DIP). */
export function measurementRectLocal(display: DisplayInfo): Rect {
  const w = display.boundsDip.width
  const h = display.boundsDip.height
  const rw = Math.max(50, Math.min(300, Math.floor(w * 0.3)))
  const rh = Math.max(50, Math.min(200, Math.floor(h * 0.3)))
  return { x: Math.round(w * 0.1), y: Math.round(h * 0.2), width: rw, height: rh }
}

export function toAbsolute(display: DisplayInfo, local: Rect): Rect {
  return { x: display.boundsDip.x + local.x, y: display.boundsDip.y + local.y, width: local.width, height: local.height }
}

/**
 * Opens one full-display test pattern window for calibration. The pattern window is a normal
 * focusable window (not click-through) so Escape closes it, and it is capturable (it does not
 * use content protection) so the detection engine can see it.
 */
export class CalibrationController {
  private readonly deps: CalibrationDeps
  private readonly logger: LoggerLike
  private current: { spec: PatternSpec; win: PatternWindowLike; targetAbs: Rect | null } | null = null

  constructor(deps: CalibrationDeps) {
    this.deps = deps
    this.logger = deps.logger ?? nullLogger
  }

  currentSpec(): PatternSpec | null {
    return this.current?.spec ?? null
  }

  /** Absolute screen-DIP rectangle expected from the measurement pattern on this display. */
  measurementTarget(displayId: string): Rect | null {
    if (!this.current || this.current.spec.displayId !== displayId) return null
    return this.current.targetAbs
  }

  show(type: PatternType, displayId: string): PatternSpec | null {
    const display = this.deps.displays().find((d) => d.id === displayId)
    if (!display) return null
    this.close()
    const local = measurementRectLocal(display)
    const win = this.deps.createWindow(display, local)
    const spec: PatternSpec = { type, displayId }
    const targetAbs = type === 'measurement' ? toAbsolute(display, local) : null
    const payload: PatternPayload = { type, measurementRectDip: type === 'measurement' ? local : null, hint: 'Press Esc to close' }
    win.webContents.once('did-finish-load', () => {
      if (win.isDestroyed()) return
      win.webContents.send(IPC.testpatternSet, payload)
      win.focus()
    })
    // A second did-finish-load listener would double-send; the renderer also asks on mount.
    this.current = { spec, win, targetAbs }
    this.logger.info('calibration: pattern shown', { type, displayId })
    return spec
  }

  close(): void {
    if (!this.current) return
    const { win } = this.current
    this.current = null
    if (!win.isDestroyed()) {
      try {
        win.hide()
        win.destroy()
      } catch {
        // Already gone.
      }
    }
  }

  closeAll(): void {
    this.close()
  }
}
