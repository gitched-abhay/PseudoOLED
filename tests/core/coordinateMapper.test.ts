import { describe, expect, it } from 'vitest'
import {
  clampRectToDisplay,
  dipToAnalysisRect,
  intersectRect,
  mapAnalysisRectToDip,
  type AnalysisGeometry
} from '@core/coords/coordinateMapper'

function geom(overrides: Partial<AnalysisGeometry> = {}): AnalysisGeometry {
  return {
    analysisSize: { width: 640, height: 360 },
    captureSize: { width: 1920, height: 1080 },
    boundsDip: { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor: 1,
    ...overrides
  }
}

describe('mapAnalysisRectToDip', () => {
  it('maps at 100% scaling', () => {
    const r = mapAnalysisRectToDip({ x: 64, y: 36, width: 192, height: 108 }, geom())
    expect(r).toEqual({ x: 192, y: 108, width: 576, height: 324 })
  })

  it('maps at 150% scaling', () => {
    const g = geom({
      captureSize: { width: 3840, height: 2160 },
      boundsDip: { x: 0, y: 0, width: 2560, height: 1440 },
      scaleFactor: 1.5,
      analysisSize: { width: 640, height: 360 }
    })
    const r = mapAnalysisRectToDip({ x: 0, y: 0, width: 640, height: 360 }, g)
    expect(r).toEqual({ x: 0, y: 0, width: 2560, height: 1440 })
    const quarter = mapAnalysisRectToDip({ x: 160, y: 90, width: 160, height: 90 }, g)
    expect(quarter).toEqual({ x: 640, y: 360, width: 640, height: 360 })
  })

  it('maps at 200% scaling', () => {
    const g = geom({
      captureSize: { width: 7680, height: 4320 },
      boundsDip: { x: 0, y: 0, width: 3840, height: 2160 },
      scaleFactor: 2,
      analysisSize: { width: 640, height: 360 }
    })
    const r = mapAnalysisRectToDip({ x: 32, y: 18, width: 96, height: 54 }, g)
    expect(r).toEqual({ x: 192, y: 108, width: 576, height: 324 })
  })

  it('handles a negative-origin secondary display', () => {
    const g = geom({
      boundsDip: { x: -1920, y: 0, width: 1920, height: 1080 }
    })
    const r = mapAnalysisRectToDip({ x: 64, y: 36, width: 192, height: 108 }, g)
    expect(r).toEqual({ x: -1728, y: 108, width: 576, height: 324 })
    const full = mapAnalysisRectToDip({ x: 0, y: 0, width: 640, height: 360 }, g)
    expect(full).toEqual({ x: -1920, y: 0, width: 1920, height: 1080 })
  })

  it('absorbs Chromium downscaling the capture stream to 0.75x', () => {
    const g = geom({
      analysisSize: { width: 480, height: 270 },
      captureSize: { width: 1440, height: 810 },
      boundsDip: { x: 0, y: 0, width: 1920, height: 1080 },
      scaleFactor: 1
    })
    // analysis 480 wide -> capture 1440 -> DIP 1920: factor 4
    const r = mapAnalysisRectToDip({ x: 120, y: 67.5, width: 120, height: 67.5 }, g)
    expect(r).toEqual({ x: 480, y: 270, width: 480, height: 270 })
  })

  it('rounds right and bottom edges outward', () => {
    const g = geom({ analysisSize: { width: 641, height: 361 } })
    const r = mapAnalysisRectToDip({ x: 1, y: 1, width: 1, height: 1 }, g)
    // x: 1 * 1920/641 = 2.995 -> floor 2? edge 2 -> exact 2.995 -> left 2, right ceil(5.99)=6
    expect(r.x).toBe(2)
    expect(r.width).toBe(4)
    expect(r.y).toBe(2)
  })

  it('returns a zero rect for degenerate geometry', () => {
    const r = mapAnalysisRectToDip({ x: 1, y: 1, width: 5, height: 5 }, geom({ analysisSize: { width: 0, height: 0 } }))
    expect(r.width).toBe(0)
    expect(r.height).toBe(0)
  })
})

describe('dipToAnalysisRect', () => {
  it('inverts the mapping within 1 px tolerance', () => {
    const g = geom({
      captureSize: { width: 3840, height: 2160 },
      boundsDip: { x: 0, y: 0, width: 2560, height: 1440 },
      scaleFactor: 1.5
    })
    const src = { x: 100, y: 50, width: 300, height: 200 }
    const dip = mapAnalysisRectToDip(src, g)
    const back = dipToAnalysisRect(dip, g)
    expect(Math.abs(back.x - src.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(back.y - src.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(back.width - src.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(back.height - src.height)).toBeLessThanOrEqual(1)
  })

  it('maps a full frame to full bounds', () => {
    const g = geom()
    const full = mapAnalysisRectToDip({ x: 0, y: 0, width: 640, height: 360 }, g)
    expect(full).toEqual(g.boundsDip)
  })
})

describe('clampRectToDisplay', () => {
  it('clamps edges to the display', () => {
    const bounds = { x: -1920, y: 0, width: 1920, height: 1080 }
    expect(clampRectToDisplay({ x: -2000, y: -10, width: 200, height: 100 }, bounds)).toEqual({
      x: -1920,
      y: 0,
      width: 120,
      height: 90
    })
  })

  it('returns a zero rect for a disjoint rect', () => {
    const r = clampRectToDisplay({ x: 3000, y: 0, width: 100, height: 100 }, { x: 0, y: 0, width: 1920, height: 1080 })
    expect(r.width).toBe(0)
    expect(r.height).toBe(0)
  })
})

describe('intersectRect', () => {
  it('returns null for disjoint rects and the overlap otherwise', () => {
    expect(intersectRect({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: 5, height: 5 })).toBeNull()
    expect(intersectRect({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 10, height: 10 })).toEqual({
      x: 5,
      y: 5,
      width: 5,
      height: 5
    })
  })
})
