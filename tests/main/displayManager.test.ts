import { describe, expect, it } from 'vitest'
import { DisplayManager, toDisplayInfo, type DisplaySource, type ScreenAdapter } from '../../src/main/capture/displayManager'

function makeAdapter(displays: DisplaySource[]) {
  const listeners = new Map<string, Array<() => void>>()
  const adapter: ScreenAdapter = {
    getAllDisplays: () => displays,
    on: (event, cb) => {
      listeners.set(event, [...(listeners.get(event) ?? []), cb])
    }
  }
  const fire = (event: string): void => {
    for (const cb of listeners.get(event) ?? []) cb()
  }
  return { adapter, fire, displays, listeners }
}

describe('toDisplayInfo', () => {
  it('maps bounds, scale factor and physical size', () => {
    const info = toDisplayInfo({ id: 123, bounds: { x: 0, y: 0, width: 2560, height: 1440 }, scaleFactor: 1.5, label: 'Panel', internal: true })
    expect(info).toEqual({
      id: '123',
      label: 'Panel',
      boundsDip: { x: 0, y: 0, width: 2560, height: 1440 },
      scaleFactor: 1.5,
      physical: { width: 3840, height: 2160 },
      internal: true
    })
  })

  it('keeps negative origins and falls back for missing label or bad scale', () => {
    const info = toDisplayInfo({ id: 7, bounds: { x: -1920, y: -200, width: 1920, height: 1080 }, scaleFactor: 0 })
    expect(info.boundsDip).toEqual({ x: -1920, y: -200, width: 1920, height: 1080 })
    expect(info.scaleFactor).toBe(1)
    expect(info.label).toBe('Display 7')
    expect(info.physical).toEqual({ width: 1920, height: 1080 })
  })
})

describe('DisplayManager', () => {
  it('lists single and mixed-DPI displays', () => {
    const { adapter } = makeAdapter([
      { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5, internal: true },
      { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, scaleFactor: 1 }
    ])
    const dm = new DisplayManager(adapter)
    const list = dm.list()
    expect(list.map((d) => d.id)).toEqual(['1', '2'])
    expect(list[0].physical).toEqual({ width: 2880, height: 1620 })
    expect(list[1].boundsDip.x).toBe(1920)
    expect(dm.find('2')?.label).toBe('Display 2')
    expect(dm.find('9')).toBeUndefined()
  })

  it('fires a change callback for add, remove and metrics events', () => {
    const { adapter, fire, displays, listeners } = makeAdapter([
      { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }
    ])
    const dm = new DisplayManager(adapter)
    let calls = 0
    dm.onChange(() => calls++)
    expect(listeners.get('display-added')).toHaveLength(1)
    expect(listeners.get('display-removed')).toHaveLength(1)
    expect(listeners.get('display-metrics-changed')).toHaveLength(1)
    fire('display-added')
    displays.push({ id: 2, bounds: { x: -1280, y: 0, width: 1280, height: 720 }, scaleFactor: 1 })
    fire('display-metrics-changed')
    expect(calls).toBe(2)
    expect(dm.list()).toHaveLength(2)
    displays.splice(1, 1)
    fire('display-removed')
    expect(calls).toBe(3)
    expect(dm.find('2')).toBeUndefined()
  })
})
