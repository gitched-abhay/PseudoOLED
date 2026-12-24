import { describe, expect, it } from 'vitest'
import {
  CalibrationController,
  measurementRectLocal,
  toAbsolute,
  type PatternPayload,
  type PatternWindowLike
} from '../../src/main/windows/testPatternWindow'
import type { DisplayInfo, Rect } from '@shared/types'

const D1: DisplayInfo = {
  id: '1',
  label: 'Main',
  boundsDip: { x: 0, y: 0, width: 1920, height: 1080 },
  scaleFactor: 1.5,
  physical: { width: 2880, height: 1620 },
  internal: true
}

class FakePatternWindow implements PatternWindowLike {
  destroyed = false
  focused = 0
  sent: Array<{ channel: string; payload: unknown }> = []
  load: (() => void) | null = null
  local: Rect
  webContents = {
    send: (channel: string, payload?: unknown) => {
      this.sent.push({ channel, payload })
    },
    once: (_event: 'did-finish-load', cb: () => void) => {
      this.load = cb
    },
    isDestroyed: () => this.destroyed
  }
  constructor(local: Rect) {
    this.local = local
  }
  completeLoad(): void {
    this.load?.()
    this.load = null
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
  destroy(): void {
    this.destroyed = true
  }
  focus(): void {
    this.focused++
  }
  hide(): void {
    this.destroyed = true
  }
}

function setup(displays: DisplayInfo[] = [D1]) {
  const windows: FakePatternWindow[] = []
  const cal = new CalibrationController({
    displays: () => displays,
    createWindow: (_display, local) => {
      const w = new FakePatternWindow(local)
      windows.push(w)
      return w
    }
  })
  return { cal, windows }
}

describe('measurementRectLocal', () => {
  it('places the known rectangle inside the display', () => {
    const r = measurementRectLocal(D1)
    expect(r).toEqual({ x: 192, y: 216, width: 300, height: 200 })
    expect(r.x + r.width).toBeLessThanOrEqual(1920)
    expect(r.y + r.height).toBeLessThanOrEqual(1080)
  })
  it('converts to absolute screen DIP', () => {
    expect(toAbsolute({ ...D1, boundsDip: { x: 1920, y: 100, width: 1920, height: 1080 } }, { x: 10, y: 20, width: 30, height: 40 })).toEqual({
      x: 1930,
      y: 120,
      width: 30,
      height: 40
    })
  })
})

describe('CalibrationController', () => {
  it('shows a pattern window, sends the payload on load and focuses it', () => {
    const { cal, windows } = setup()
    const spec = cal.show('checker', '1')
    expect(spec).toEqual({ type: 'checker', displayId: '1' })
    expect(windows).toHaveLength(1)
    expect(windows[0].sent).toHaveLength(0)
    windows[0].completeLoad()
    expect(windows[0].sent[0].channel).toBe('testpattern:set')
    const payload = windows[0].sent[0].payload as PatternPayload
    expect(payload.type).toBe('checker')
    expect(payload.measurementRectDip).toBeNull()
    expect(windows[0].focused).toBe(1)
    expect(cal.currentSpec()).toEqual({ type: 'checker', displayId: '1' })
    expect(cal.measurementTarget('1')).toBeNull()
  })

  it('exposes the measurement target only while the measurement pattern is open', () => {
    const { cal } = setup()
    cal.show('measurement', '1')
    expect(cal.measurementTarget('1')).toEqual({ x: 192, y: 216, width: 300, height: 200 })
    expect(cal.measurementTarget('2')).toBeNull()
    cal.close()
    expect(cal.measurementTarget('1')).toBeNull()
    expect(cal.currentSpec()).toBeNull()
  })

  it('replaces an open pattern and ignores unknown displays', () => {
    const { cal, windows } = setup()
    cal.show('black', '1')
    cal.show('white', '1')
    expect(windows).toHaveLength(2)
    expect(windows[0].destroyed).toBe(true)
    expect(cal.currentSpec()?.type).toBe('white')
    expect(cal.show('black', 'missing')).toBeNull()
    cal.show('black', '1')
    cal.closeAll()
    expect(cal.currentSpec()).toBeNull()
    cal.close()
  })

  it('does not send to a destroyed window', () => {
    const { cal, windows } = setup()
    cal.show('gradient', '1')
    windows[0].destroy()
    windows[0].completeLoad()
    expect(windows[0].sent).toHaveLength(0)
    expect(windows[0].focused).toBe(0)
  })
})
