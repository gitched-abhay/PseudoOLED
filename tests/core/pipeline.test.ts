import { describe, expect, it } from 'vitest'
import { createPipelineState, runPipeline } from '@core/detection/pipeline'
import type { Rect, TrackedRegion } from '@shared/types'
import { GEO_320, makeConfig } from '../helpers/detection'
import { fillRect, makeFrame } from '../helpers/frames'

const W = 320
const H = 180

function run(frame: Uint8ClampedArray, config = makeConfig(), state = createPipelineState(), tsMs = 0): TrackedRegion[] {
  return runPipeline(frame, W, H, tsMs, { detection: config, geometry: GEO_320 }, state).regions
}

function totalArea(regions: TrackedRegion[]): number {
  return regions.reduce((s, r) => s + r.rectDip.width * r.rectDip.height, 0)
}

function intersects(a: Rect, b: Rect): boolean {
  return (
    Math.max(a.x, b.x) < Math.min(a.x + a.width, b.x + b.width) &&
    Math.max(a.y, b.y) < Math.min(a.y + a.height, b.y + b.height)
  )
}

describe('detection pipeline', () => {
  it('detects a solid near-black frame as one full-display region', () => {
    const frame = makeFrame(W, H, [10, 10, 10])
    const result = runPipeline(frame, W, H, 0, { detection: makeConfig(), geometry: GEO_320 }, createPipelineState())
    expect(result.regions).toHaveLength(1)
    expect(result.regions[0].rectDip).toEqual({ x: 0, y: 0, width: 1280, height: 720 })
    expect(result.regions[0].state).toBe('birth')
    // luma 10 -> darkness 1 - 10/32 = 0.6875 -> confidence 0.4*0.6875 + 0.3 + 0.2 = 0.775
    expect(result.regions[0].confidence).toBeCloseTo(0.775, 6)
    expect(result.stats.overlayAreaRatio).toBe(1)
    expect(result.stats.meanLuma).toBe(10)
  })

  it('detects a dark website background and leaves the bright header out', () => {
    const frame = makeFrame(W, H, [0, 0, 0])
    fillRect(frame, W, H, 0, 0, W, 50, [255, 255, 255])
    const regions = run(frame)
    expect(regions).toHaveLength(1)
    expect(regions[0].rectDip).toEqual({ x: 0, y: 200, width: 1280, height: 520 })
    for (const r of regions) expect(r.rectDip.y).toBeGreaterThanOrEqual(200)
  })

  it('ignores small black text on a white background', () => {
    const frame = makeFrame(W, H)
    for (let line = 0; line < 3; line++) {
      for (let glyph = 0; glyph < 30; glyph++) {
        fillRect(frame, W, H, 20 + glyph * 8, 40 + line * 20, 2, 2, [0, 0, 0])
        fillRect(frame, W, H, 20 + glyph * 8, 41 + line * 20, 2, 1, [0, 0, 0])
      }
    }
    expect(run(frame)).toEqual([])
  })

  it('ignores tiny isolated dark pixels', () => {
    const frame = makeFrame(W, H)
    for (let i = 0; i < 30; i++) fillRect(frame, W, H, 3 + i * 10, 2 + i * 5, 1, 1, [0, 0, 0])
    expect(run(frame)).toEqual([])
  })

  it('tiles a dark panel around a large bright icon without covering it', () => {
    const frame = makeFrame(W, H)
    fillRect(frame, W, H, 20, 30, 100, 75, [0, 0, 0])
    fillRect(frame, W, H, 60, 55, 12, 12, [255, 255, 255]) // 48x48 DIP icon
    const regions = run(frame)
    const panel: Rect = { x: 80, y: 120, width: 400, height: 300 }
    const icon: Rect = { x: 240, y: 220, width: 48, height: 48 }
    expect(regions.length).toBeGreaterThanOrEqual(2)
    for (const r of regions) {
      expect(intersects(r.rectDip, icon)).toBe(false)
      expect(r.rectDip.x).toBeGreaterThanOrEqual(panel.x)
      expect(r.rectDip.y).toBeGreaterThanOrEqual(panel.y)
      expect(r.rectDip.x + r.rectDip.width).toBeLessThanOrEqual(panel.x + panel.width)
      expect(r.rectDip.y + r.rectDip.height).toBeLessThanOrEqual(panel.y + panel.height)
    }
    expect(totalArea(regions)).toBe(400 * 300 - 48 * 48)
  })

  it('tiles a dark frame around three bright blocks without covering them', () => {
    const frame = makeFrame(W, H, [0, 0, 0])
    const blocks = [
      [40, 30],
      [140, 30],
      [90, 110]
    ]
    for (const [x, y] of blocks) fillRect(frame, W, H, x, y, 60, 60, [255, 255, 255])
    const regions = run(frame)
    const holes: Rect[] = blocks.map(([x, y]) => ({ x: x * 4, y: y * 4, width: 240, height: 240 }))
    expect(regions.length).toBeGreaterThanOrEqual(3)
    expect(regions.length).toBeLessThanOrEqual(24)
    for (const r of regions) for (const hole of holes) expect(intersects(r.rectDip, hole)).toBe(false)
    expect(totalArea(regions)).toBe((W * H - 3 * 60 * 60) * 16)
  })

  it('never returns more than maxRegions rectangles from many dark blobs', () => {
    const frame = makeFrame(W, H)
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        fillRect(frame, W, H, 10 + col * 75, 10 + row * 55, 20, 20, [0, 0, 0])
      }
    }
    const regions = run(frame, makeConfig({ maxRegions: 3 }))
    expect(regions).toHaveLength(3)
  })

  it('hides single-frame flashes and shows the region on the second frame', () => {
    const state = createPipelineState()
    const frame = makeFrame(W, H, [0, 0, 0])
    expect(run(frame, makeConfig({ birthFrames: 2 }), state, 0)).toEqual([])
    const second = run(frame, makeConfig({ birthFrames: 2 }), state, 33)
    expect(second).toHaveLength(1)
    expect(second[0].state).toBe('birth')
  })

  it('subtracts exclusion holes and reports stats', () => {
    const frame = makeFrame(W, H, [0, 0, 0])
    const config = makeConfig({ holesDip: [{ x: 0, y: 0, width: 640, height: 720 }] })
    const result = runPipeline(frame, W, H, 0, { detection: config, geometry: GEO_320 }, createPipelineState())
    expect(result.regions).toHaveLength(1)
    expect(result.regions[0].rectDip).toEqual({ x: 640, y: 0, width: 640, height: 720 })
    expect(result.stats.overlayAreaRatio).toBeCloseTo(0.5, 5)
    expect(result.timings.total).toBeGreaterThanOrEqual(0)
  })
})
