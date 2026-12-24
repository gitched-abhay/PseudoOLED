import { afterEach, describe, expect, it, vi } from 'vitest'
import { OverlayManager, type OverlayWindowLike, type OverlayWindowOptions } from '../../src/main/overlays/overlayManager'
import type { DisplayInfo, OverlayFrame } from '@shared/types'

const DISPLAY: DisplayInfo = {
  id: '1',
  label: 'Main',
  boundsDip: { x: 0, y: 0, width: 1920, height: 1080 },
  scaleFactor: 1.5,
  physical: { width: 2880, height: 1620 },
  internal: true
}

class FakeWindow implements OverlayWindowLike {
  options: OverlayWindowOptions
  destroyed = false
  shown = false
  topmost = false
  ignoreMouse = false
  contentProtection = false
  bounds: { x: number; y: number; width: number; height: number }
  sent: Array<{ channel: string; payload: unknown }> = []
  private finishLoad: (() => void) | null = null
  calls: string[] = []
  webContents = {
    send: (channel: string, payload?: unknown) => {
      this.sent.push({ channel, payload })
    },
    isDestroyed: () => this.destroyed,
    once: (_event: 'did-finish-load', cb: () => void) => {
      this.finishLoad = cb
    }
  }

  constructor(options: OverlayWindowOptions) {
    this.options = options
    this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height }
  }
  completeLoad(): void {
    this.finishLoad?.()
    this.finishLoad = null
  }
  setIgnoreMouseEvents(ignore: boolean): void {
    this.ignoreMouse = ignore
    this.calls.push('ignoreMouse')
  }
  setAlwaysOnTop(flag: boolean, level?: string): void {
    this.topmost = flag
    this.calls.push(`alwaysOnTop:${level}`)
  }
  isAlwaysOnTop(): boolean {
    return this.topmost
  }
  setContentProtection(enable: boolean): void {
    this.contentProtection = enable
    this.calls.push('contentProtection')
  }
  setBounds(b: { x: number; y: number; width: number; height: number }): void {
    this.bounds = { ...b }
    this.calls.push('setBounds')
  }
  showInactive(): void {
    this.shown = true
    this.calls.push('showInactive')
  }
  hide(): void {
    this.shown = false
    this.calls.push('hide')
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
  destroy(): void {
    this.destroyed = true
  }
  moveTop(): void {
    this.calls.push('moveTop')
  }
}

function setup(watchdogMs = 1500) {
  const windows: FakeWindow[] = []
  const manager = new OverlayManager({
    displays: () => [DISPLAY],
    watchdogMs,
    createWindow: (opts) => {
      const w = new FakeWindow(opts)
      windows.push(w)
      return w
    }
  })
  return { windows, manager }
}

function frame(rects: OverlayFrame['rectsDip'], seq = 1): OverlayFrame {
  return { seq, rectsDip: rects, opacity: 1, mode: 'fill', tsMs: 0 }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('OverlayManager', () => {
  it('creates one hardened window per display and sets required Windows flags', () => {
    const { windows, manager } = setup()
    manager.sync(DISPLAY, frame([{ x: 10, y: 20, width: 100, height: 50 }]))
    expect(windows).toHaveLength(1)
    const w = windows[0]
    expect(w.options).toMatchObject({ x: 0, y: 0, width: 1920, height: 1080, displayId: '1' })
    expect(w.ignoreMouse).toBe(true)
    expect(w.calls).toContain('alwaysOnTop:screen-saver')
    expect(w.contentProtection).toBe(true)
    expect(w.topmost).toBe(true)
    expect(w.shown).toBe(true)
    expect(w.bounds).toEqual({ x: 0, y: 0, width: 1920, height: 1080 })
    expect(manager.visibleCount()).toBe(1)
  })

  it('queues frames until the page has loaded', () => {
    const { windows, manager } = setup()
    manager.sync(DISPLAY, frame([{ x: 0, y: 0, width: 10, height: 10 }]))
    const w = windows[0]
    expect(w.sent).toHaveLength(0)
    w.completeLoad()
    expect(w.sent).toHaveLength(1)
    expect(w.sent[0].channel).toBe('overlay:frame')
    expect((w.sent[0].payload as OverlayFrame).seq).toBe(1)
    manager.sync(DISPLAY, frame([{ x: 0, y: 0, width: 10, height: 10 }], 99))
    expect(w.sent).toHaveLength(2)
    expect((w.sent[1].payload as OverlayFrame).seq).toBe(2)
  })

  it('reuses the window for later frames and re-asserts topmost when lost', () => {
    const { windows, manager } = setup()
    manager.sync(DISPLAY, frame([{ x: 0, y: 0, width: 10, height: 10 }]))
    windows[0].completeLoad()
    manager.sync(DISPLAY, frame([{ x: 5, y: 5, width: 10, height: 10 }]))
    expect(windows).toHaveLength(1)
    windows[0].topmost = false
    manager.sync(DISPLAY, frame([{ x: 6, y: 6, width: 10, height: 10 }]))
    expect(windows[0].topmost).toBe(true)
    expect(windows[0].calls.filter((c) => c === 'alwaysOnTop:screen-saver').length).toBe(2)
  })

  it('hides on an empty frame without destroying the window', () => {
    const { windows, manager } = setup()
    manager.sync(DISPLAY, frame([{ x: 0, y: 0, width: 10, height: 10 }]))
    windows[0].completeLoad()
    manager.sync(DISPLAY, frame([]))
    expect(windows[0].shown).toBe(false)
    expect(windows[0].destroyed).toBe(false)
    expect(manager.visibleCount()).toBe(0)
    expect(windows[0].sent.at(-1)?.channel).toBe('overlay:frame')
  })

  it('removes the overlay when frames stop for longer than the watchdog', () => {
    vi.useFakeTimers()
    const { windows, manager } = setup(1500)
    manager.sync(DISPLAY, frame([{ x: 0, y: 0, width: 10, height: 10 }]))
    const w = windows[0]
    w.completeLoad()
    vi.advanceTimersByTime(1499)
    expect(w.destroyed).toBe(false)
    vi.advanceTimersByTime(1)
    expect(w.destroyed).toBe(true)
    expect(manager.visibleCount()).toBe(0)
  })

  it('does not recreate for empty frames on an unknown display', () => {
    const { windows, manager } = setup()
    manager.sync(DISPLAY, frame([]))
    expect(windows).toHaveLength(0)
    expect(manager.visibleCount()).toBe(0)
  })

  it('clear and clearAll destroy windows and are idempotent', () => {
    const { windows, manager } = setup()
    manager.sync(DISPLAY, frame([{ x: 0, y: 0, width: 10, height: 10 }]))
    windows[0].completeLoad()
    manager.clear('1')
    expect(windows[0].destroyed).toBe(true)
    expect(windows[0].sent.at(-1)?.channel).toBe('overlay:clear')
    manager.clear('1')
    manager.clear('missing')
    manager.sync(DISPLAY, frame([{ x: 0, y: 0, width: 10, height: 10 }]))
    expect(windows).toHaveLength(2)
    manager.clearAll()
    manager.clearAll()
    expect(windows.every((w) => w.destroyed)).toBe(true)
    expect(manager.visibleCount()).toBe(0)
  })

  it('recreates the window if it was destroyed from outside', () => {
    const { windows, manager } = setup()
    manager.sync(DISPLAY, frame([{ x: 0, y: 0, width: 10, height: 10 }]))
    windows[0].destroy()
    manager.sync(DISPLAY, frame([{ x: 0, y: 0, width: 10, height: 10 }]))
    expect(windows).toHaveLength(2)
    expect(manager.visibleCount()).toBe(1)
  })

  it('moves the window when the display bounds change', () => {
    const { windows, manager } = setup()
    manager.sync(DISPLAY, frame([{ x: 0, y: 0, width: 10, height: 10 }]))
    const moved: DisplayInfo = { ...DISPLAY, boundsDip: { x: 1920, y: 0, width: 1920, height: 1080 } }
    manager.sync(moved, frame([{ x: 0, y: 0, width: 10, height: 10 }]))
    expect(windows[0].bounds).toEqual({ x: 1920, y: 0, width: 1920, height: 1080 })
  })
})
