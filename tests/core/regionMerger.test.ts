import { describe, expect, it } from 'vitest'
import { computeRawRegion, type RawRegion } from '@core/detection/features'
import { mergeRawRegions } from '@core/detection/regionMerger'
import { GEO_320 } from '../helpers/detection'

const OPTS = { luminanceThreshold: 24, hysteresis: 8, minRegionAreaDip2: 1024 }
const recompute = (rect: { x: number; y: number; width: number; height: number }, pixelCount: number, luminanceSum: number): RawRegion =>
  computeRawRegion(rect, pixelCount, luminanceSum, GEO_320, OPTS)

function box(x: number, y: number, w: number, h: number, pixelCount = w * h, luminanceSum = 0): RawRegion {
  return recompute({ x, y, width: w, height: h }, pixelCount, luminanceSum)
}

describe('mergeRawRegions', () => {
  it('merges overlapping boxes and sums counts', () => {
    const out = mergeRawRegions([box(0, 0, 10, 10), box(5, 5, 10, 10)], 8, GEO_320, recompute)
    expect(out).toHaveLength(1)
    expect(out[0].rect).toEqual({ x: 0, y: 0, width: 15, height: 15 })
    expect(out[0].pixelCount).toBe(200)
  })

  it('merges boxes within the gap and leaves wider gaps alone', () => {
    const a = box(0, 0, 10, 10)
    const b = box(12, 0, 10, 10) // 2 analysis px gap = 8 DIP
    expect(mergeRawRegions([a, b], 8, GEO_320, recompute)).toHaveLength(1)
    const apart = mergeRawRegions([box(0, 0, 10, 10), box(12, 0, 10, 10)], 4, GEO_320, recompute)
    expect(apart).toHaveLength(2)
  })

  it('blocks a merge when the merged area is more than 1.25x the sum of parts', () => {
    const a = box(0, 0, 2, 2)
    const b = box(8, 8, 2, 2)
    const out = mergeRawRegions([a, b], 32, GEO_320, recompute)
    expect(out).toHaveLength(2)
  })

  it('merges chains the same way regardless of input order', () => {
    const a = box(0, 0, 4, 4)
    const b = box(5, 0, 4, 4)
    const c = box(10, 0, 4, 4)
    const forward = mergeRawRegions([a, b, c], 4, GEO_320, recompute)
    const reverse = mergeRawRegions([c, b, a], 4, GEO_320, recompute)
    expect(forward).toHaveLength(1)
    expect(reverse).toHaveLength(1)
    expect(forward[0].rect).toEqual({ x: 0, y: 0, width: 14, height: 4 })
    expect(reverse[0].rect).toEqual(forward[0].rect)
    expect(forward[0].pixelCount).toBe(48)
  })

  it('sums luminance when merging', () => {
    const out = mergeRawRegions([box(0, 0, 10, 10, 100, 50), box(5, 0, 10, 10, 100, 70)], 8, GEO_320, recompute)
    expect(out[0].luminanceSum).toBe(120)
    expect(out[0].meanLuma).toBeCloseTo(0.6, 10)
  })
})
