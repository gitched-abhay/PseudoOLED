import { describe, expect, it } from 'vitest'
import { computeVirtualLayout } from '@core/overlays/layout'
import { patternPixel, GRADIENT_STEPS } from '../../src/renderer/testpattern/patternMath'
import { heartbeatExpired, interpolateRects, rectIou } from '../../src/renderer/overlay/overlayMath'
import type { DisplayInfo } from '@shared/types'

const D1: DisplayInfo = { id: '1', label: 'Main', boundsDip: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5, physical: { width: 2880, height: 1620 }, internal: true }
const D2: DisplayInfo = { id: '2', label: 'Side', boundsDip: { x: 1920, y: 180, width: 1280, height: 720 }, scaleFactor: 1, physical: { width: 1280, height: 720 }, internal: false }

describe('computeVirtualLayout', () => {
  it('returns an empty layout for no displays', () => {
    const l = computeVirtualLayout([], {}, [])
    expect(l.displays).toEqual([])
    expect(l.virtual.width).toBe(1)
  })

  it('places displays and regions in the virtual desktop, including negative origins', () => {
    const left: DisplayInfo = { ...D1, id: 'L', boundsDip: { x: -1920, y: 0, width: 1920, height: 1080 } }
    const layout = computeVirtualLayout([D1, left], { '1': [{ x: 10, y: 20, width: 100, height: 50 }], L: [] }, [
      { displayId: '1', rectDip: { x: 5, y: 6, width: 7, height: 8 } }
    ])
    expect(layout.virtual).toEqual({ x: -1920, y: 0, width: 3840, height: 1080 })
    expect(layout.displays.find((d) => d.id === 'L')?.bounds).toEqual({ x: 0, y: 0, width: 1920, height: 1080 })
    expect(layout.displays.find((d) => d.id === '1')?.bounds).toEqual({ x: 1920, y: 0, width: 1920, height: 1080 })
    expect(layout.displays.find((d) => d.id === '1')?.regions).toEqual([{ x: 1930, y: 20, width: 100, height: 50 }])
    expect(layout.displays.find((d) => d.id === '1')?.zones).toEqual([{ x: 1925, y: 6, width: 7, height: 8 }])
  })

  it('handles a second display below and to the right', () => {
    const layout = computeVirtualLayout([D1, D2], {}, [])
    expect(layout.virtual).toEqual({ x: 0, y: 0, width: 3200, height: 1080 })
    expect(layout.displays[1].bounds).toEqual({ x: 1920, y: 180, width: 1280, height: 720 })
  })
})

describe('patternPixel', () => {
  it('draws black and white patterns', () => {
    expect(patternPixel('black', 10, 10, 100, 100, null)).toEqual({ r: 0, g: 0, b: 0 })
    expect(patternPixel('white', 10, 10, 100, 100, null)).toEqual({ r: 255, g: 255, b: 255 })
  })

  it('draws an 11-step gradient from black to white', () => {
    const values = new Set<number>()
    for (let x = 0; x < 1100; x++) values.add(patternPixel('gradient', x, 0, 1100, 100, null).r)
    expect(values.size).toBe(GRADIENT_STEPS)
    expect(patternPixel('gradient', 0, 0, 1100, 100, null).r).toBe(0)
    expect(patternPixel('gradient', 1099, 0, 1100, 100, null).r).toBe(255)
  })

  it('draws a checkerboard with 64 DIP squares', () => {
    expect(patternPixel('checker', 0, 0, 640, 480, null).r).toBe(255)
    expect(patternPixel('checker', 64, 0, 640, 480, null).r).toBe(0)
    expect(patternPixel('checker', 64, 64, 640, 480, null).r).toBe(255)
  })

  it('draws the measurement rectangle as black on white', () => {
    const rect = { x: 100, y: 100, width: 200, height: 150 }
    expect(patternPixel('measurement', 100, 100, 800, 600, rect)).toEqual({ r: 0, g: 0, b: 0 })
    expect(patternPixel('measurement', 299, 249, 800, 600, rect)).toEqual({ r: 0, g: 0, b: 0 })
    expect(patternPixel('measurement', 300, 250, 800, 600, rect)).toEqual({ r: 255, g: 255, b: 255 })
    expect(patternPixel('measurement', 99, 100, 800, 600, rect)).toEqual({ r: 255, g: 255, b: 255 })
  })
})

describe('overlay math', () => {
  const prev = [{ x: 0, y: 0, width: 100, height: 100 }]
  const next = [{ x: 40, y: 20, width: 200, height: 300 }]

  it('interpolates rects at t = 0, 0.5, 1', () => {
    expect(interpolateRects(prev, next, 0)).toEqual(prev)
    expect(interpolateRects(prev, next, 1)).toEqual(next)
    expect(interpolateRects(prev, next, 0.5)).toEqual([{ x: 20, y: 10, width: 150, height: 200 }])
  })

  it('clamps t and appends extra new rects, dropping removed ones', () => {
    expect(interpolateRects(prev, next, 2)).toEqual(next)
    expect(interpolateRects([...prev, { x: 500, y: 0, width: 10, height: 10 }], next, 0)).toEqual(prev)
    expect(interpolateRects(prev, [...next, { x: 500, y: 0, width: 10, height: 10 }], 0)).toContainEqual({ x: 500, y: 0, width: 10, height: 10 })
  })

  it('expires the heartbeat at exactly 1500 ms and resets on a new frame', () => {
    expect(heartbeatExpired(0, 999999)).toBe(false)
    expect(heartbeatExpired(1000, 2499)).toBe(false)
    expect(heartbeatExpired(1000, 2500)).toBe(true)
    expect(heartbeatExpired(2000, 2500)).toBe(false)
  })

  it('computes IoU for overlap tests', () => {
    expect(rectIou(prev[0], prev[0])).toBeCloseTo(1, 10)
    expect(rectIou(prev[0], { x: 200, y: 200, width: 10, height: 10 })).toBe(0)
    expect(rectIou({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 0, width: 10, height: 10 })).toBeCloseTo(50 / 150, 10)
  })
})
