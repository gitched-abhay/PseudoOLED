import { describe, expect, it } from 'vitest'
import { computeRawRegion } from '@core/detection/features'
import { filterRawRegions, toDetectedRegions } from '@core/detection/regionFilter'
import type { RawRegion } from '@core/detection/features'
import { GEO_320 } from '../helpers/detection'

const OPTS = { luminanceThreshold: 24, hysteresis: 8, minRegionAreaDip2: 1024 }

function featured(rect: { x: number; y: number; width: number; height: number }, pixelCount: number, luminanceSum: number) {
  return computeRawRegion(rect, pixelCount, luminanceSum, GEO_320, OPTS)
}

function raw(overrides: Partial<RawRegion> & { rect: RawRegion['rect'] }): RawRegion {
  return {
    pixelCount: 100,
    luminanceSum: 0,
    areaDip2: overrides.rect.width * overrides.rect.height * 16,
    fillRatio: 1,
    meanLuma: 0,
    confidence: 1,
    ...overrides
  }
}

describe('computeRawRegion', () => {
  it('gives a solid pure-dark rectangle the maximum detection confidence of 0.9', () => {
    const r = featured({ x: 0, y: 0, width: 100, height: 50 }, 5000, 0)
    expect(r.fillRatio).toBe(1)
    expect(r.meanLuma).toBe(0)
    expect(r.areaDip2).toBe(80000)
    // history weight 0.1 is zero at detection time
    expect(r.confidence).toBeCloseTo(0.9, 10)
  })

  it('weights fill ratio 0.3', () => {
    const r = featured({ x: 0, y: 0, width: 100, height: 50 }, 2500, 0)
    expect(r.fillRatio).toBe(0.5)
    expect(r.confidence).toBeCloseTo(0.4 + 0.15 + 0.2, 10)
  })

  it('turns darkness to zero when the mean luma reaches low + hysteresis', () => {
    const r = featured({ x: 0, y: 0, width: 100, height: 50 }, 5000, 5000 * 32)
    expect(r.meanLuma).toBe(32)
    expect(r.confidence).toBeCloseTo(0.3 + 0.2, 10)
  })

  it('scales the size factor by area over four times the minimum area', () => {
    const r = featured({ x: 0, y: 0, width: 10, height: 10 }, 100, 0)
    expect(r.areaDip2).toBe(1600)
    expect(r.confidence).toBeCloseTo(0.4 + 0.3 + 0.2 * (1600 / 4096), 10)
  })

  it('gives partial darkness at half the darkness range', () => {
    const r = featured({ x: 0, y: 0, width: 100, height: 50 }, 5000, 5000 * 16)
    expect(r.confidence).toBeCloseTo(0.4 * 0.5 + 0.3 + 0.2, 10)
  })
})

describe('filterRawRegions', () => {
  const opts = {
    minWidthDip: 24,
    minHeightDip: 24,
    minAreaDip2: 1024,
    minFillRatio: 0.35,
    confidenceThreshold: 0.45,
    maxRegions: 24
  }

  it('rejects regions below the minimum dimensions', () => {
    // 5 analysis px = 20 DIP
    const list = [
      raw({ rect: { x: 0, y: 0, width: 5, height: 20 } }),
      raw({ rect: { x: 0, y: 0, width: 20, height: 5 } }),
      raw({ rect: { x: 0, y: 0, width: 8, height: 8 } })
    ]
    const out = filterRawRegions(list, opts, GEO_320)
    expect(out).toHaveLength(1)
    expect(out[0].rect.width).toBe(8)
  })

  it('rejects regions below minimum area, fill or confidence', () => {
    const list = [
      raw({ rect: { x: 0, y: 0, width: 7, height: 7 }, areaDip2: 784 }), // 49*16 < 1024
      raw({ rect: { x: 0, y: 0, width: 10, height: 10 }, fillRatio: 0.34 }),
      raw({ rect: { x: 0, y: 0, width: 10, height: 10 }, confidence: 0.44 })
    ]
    expect(filterRawRegions(list, opts, GEO_320)).toHaveLength(0)
  })

  it('keeps regions exactly at the limits', () => {
    const list = [
      raw({ rect: { x: 0, y: 0, width: 6, height: 6 }, areaDip2: 576 }), // 36*16 = 576 < 1024 -> rejected
      raw({ rect: { x: 0, y: 0, width: 8, height: 8 }, areaDip2: 1024, fillRatio: 0.35, confidence: 0.45 })
    ]
    const out = filterRawRegions(list, opts, GEO_320)
    expect(out).toHaveLength(1)
    expect(out[0].areaDip2).toBe(1024)
  })

  it('sorts by area times confidence and caps the count', () => {
    const list = [
      raw({ rect: { x: 0, y: 0, width: 10, height: 10 }, areaDip2: 1600, confidence: 0.5 }), // 800
      raw({ rect: { x: 1, y: 0, width: 10, height: 10 }, areaDip2: 2000, confidence: 0.9 }), // 1800
      raw({ rect: { x: 2, y: 0, width: 10, height: 10 }, areaDip2: 3000, confidence: 0.6 }) // 1800
    ]
    const out = filterRawRegions(list, { ...opts, maxRegions: 2 }, GEO_320)
    expect(out).toHaveLength(2)
    expect(out.map((r) => r.areaDip2 * r.confidence)).toEqual([1800, 1800])
    expect(out.map((r) => r.rect.x).sort()).toEqual([1, 2])
  })

  it('returns nothing for degenerate geometry', () => {
    const out = filterRawRegions([raw({ rect: { x: 0, y: 0, width: 10, height: 10 } })], opts, {
      ...GEO_320,
      analysisSize: { width: 0, height: 0 }
    })
    expect(out).toEqual([])
  })
})

describe('toDetectedRegions', () => {
  it('maps rects to DIP and keeps the feature values', () => {
    const r = featured({ x: 10, y: 20, width: 30, height: 20 }, 600, 0)
    const [d] = toDetectedRegions([r], GEO_320)
    expect(d.rect).toEqual({ x: 40, y: 80, width: 120, height: 80 })
    expect(d.confidence).toBeCloseTo(r.confidence, 10)
    expect(d.fillRatio).toBe(1)
    expect(d.areaDip2).toBe(r.areaDip2)
  })
})
