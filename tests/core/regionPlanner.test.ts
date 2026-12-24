import { describe, expect, it } from 'vitest'
import { measureAccuracy, planOverlayRects } from '@core/overlays/regionPlanner'
import type { TrackedRegion } from '@shared/types'

function tracked(id: number, x: number, y: number, w: number, h: number, state: TrackedRegion['state'] = 'stable'): TrackedRegion {
  return { id, rectDip: { x, y, width: w, height: h }, confidence: 0.9, meanLuma: 2, state, hits: 3, misses: 0 }
}

describe('planOverlayRects', () => {
  it('adds padding, clamps to the display and converts to window-relative coordinates', () => {
    const bounds = { x: 1920, y: 0, width: 1920, height: 1080 }
    const out = planOverlayRects([tracked(1, 1930, 10, 2550, 1080)], bounds, 2)
    // x: 1930-2=1928 -> local 8; right: 1930+2550+2=4482 clamps to 3840 -> local 1920; y: 10-2=8 -> local 8
    expect(out).toEqual([{ x: 8, y: 8, width: 1912, height: 1072 }])
  })

  it('skips pending tracks and zero-size rects', () => {
    const out = planOverlayRects([tracked(1, 0, 0, 0, 100), tracked(2, 0, 0, 100, 100, 'pending')], { x: 0, y: 0, width: 1920, height: 1080 }, 0)
    expect(out).toEqual([])
  })

  it('keeps dying tracks until the renderer fades them out', () => {
    const out = planOverlayRects([tracked(1, 100, 100, 200, 100, 'dying')], { x: 0, y: 0, width: 1920, height: 1080 }, 0)
    expect(out).toEqual([{ x: 100, y: 100, width: 200, height: 100 }])
  })
})

describe('measureAccuracy', () => {
  it('reports the largest edge error against the best overlapping region', () => {
    const expected = { x: 100, y: 100, width: 200, height: 150 }
    const m = measureAccuracy(expected, [
      { x: 0, y: 0, width: 50, height: 50 },
      { x: 102, y: 99, width: 199, height: 152 }
    ])
    expect(m.detectedDip).toEqual({ x: 102, y: 99, width: 199, height: 152 })
    // edges: left 2, top 1, right |301-300|=1, bottom |251-250|=1
    expect(m.maxEdgeErrorDip).toBe(2)
  })

  it('returns nulls when nothing overlaps', () => {
    const m = measureAccuracy({ x: 0, y: 0, width: 100, height: 100 }, [{ x: 500, y: 500, width: 100, height: 100 }])
    expect(m).toEqual({ detectedDip: null, maxEdgeErrorDip: null })
    expect(measureAccuracy({ x: 0, y: 0, width: 100, height: 100 }, [])).toEqual({ detectedDip: null, maxEdgeErrorDip: null })
  })
})
