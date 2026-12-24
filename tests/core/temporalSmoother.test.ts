import { describe, expect, it } from 'vitest'
import { RegionSmoother, type SmoothOptions } from '@core/detection/temporalSmoother'
import type { DetectedRegion } from '@shared/types'

const OPTS: SmoothOptions = { alpha: 0.35, birthFrames: 2, deathFrames: 8, iouThreshold: 0.3, centroidDistanceDip: 24 }

function det(x: number, y: number, w = 100, h = 100, confidence = 0.8, meanLuma = 5): DetectedRegion {
  return { rect: { x, y, width: w, height: h }, areaDip2: w * h, fillRatio: 0.9, meanLuma, confidence }
}

describe('RegionSmoother', () => {
  it('hides a single-frame flash and drops the pending track', () => {
    const s = new RegionSmoother()
    expect(s.update([det(0, 0)], 0, OPTS)).toEqual([])
    expect(s.update([], 33, OPTS)).toEqual([])
    // The next real detection starts from hits = 1 again.
    expect(s.update([det(0, 0)], 66, OPTS)).toEqual([])
    const visible = s.update([det(0, 0)], 99, OPTS)
    expect(visible).toHaveLength(1)
    expect(visible[0].state).toBe('birth')
  })

  it('labels the birth frame and then stable, keeping one id', () => {
    const s = new RegionSmoother()
    s.update([det(10, 10)], 0, OPTS)
    const born = s.update([det(10, 10)], 33, OPTS)
    expect(born).toHaveLength(1)
    expect(born[0]).toMatchObject({ id: 1, state: 'birth', hits: 2, misses: 0 })
    const stable = s.update([det(10, 10)], 66, OPTS)
    expect(stable[0]).toMatchObject({ id: 1, state: 'stable', hits: 3 })
  })

  it('moves bounds toward the detection by alpha and rounds to integers', () => {
    const s = new RegionSmoother()
    s.update([det(100, 100)], 0, OPTS)
    s.update([det(100, 100)], 33, OPTS)
    const next = s.update([det(140, 100)], 66, OPTS)
    expect(next[0].id).toBe(1)
    expect(next[0].rectDip.x).toBe(114)
    for (const v of Object.values(next[0].rectDip)) expect(Number.isInteger(v)).toBe(true)
  })

  it('treats a jump larger than the centroid distance as a new track and fades the old one out', () => {
    const opts = { ...OPTS, deathFrames: 3 }
    const s = new RegionSmoother()
    s.update([det(100, 100)], 0, opts)
    s.update([det(100, 100)], 33, opts)
    const first = s.update([det(1000, 100)], 66, opts)
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({ id: 1, state: 'dying', misses: 1 })
    // pending tracks are hidden: only the dying old track is returned until the new one is born
    const second = s.update([det(1000, 100)], 99, opts)
    expect(second.map((r) => r.id).sort()).toEqual([1, 2])
    expect(second.find((r) => r.id === 2)?.state).toBe('birth')
    expect(second.find((r) => r.id === 1)).toMatchObject({ state: 'dying', misses: 2 })
    const third = s.update([det(1000, 100)], 132, opts)
    expect(third.find((r) => r.id === 2)?.state).toBe('stable')
    expect(third.find((r) => r.id === 1)).toBeUndefined()
  })

  it('keeps dying tracks until the death frame count is reached and never reuses ids', () => {
    const opts = { ...OPTS, deathFrames: 4 }
    const s = new RegionSmoother()
    s.update([det(0, 0)], 0, opts)
    s.update([det(0, 0)], 33, opts)
    for (let miss = 1; miss <= 3; miss++) {
      const out = s.update([], 66 + miss * 33, opts)
      expect(out).toHaveLength(1)
      expect(out[0]).toMatchObject({ id: 1, state: 'dying', misses: miss })
    }
    expect(s.update([], 300, opts)).toEqual([])
    s.update([det(500, 500)], 400, opts)
    const born = s.update([det(500, 500)], 433, opts)
    expect(born[0].id).toBe(2)
  })

  it('assigns overlapping detections greedily by best IoU', () => {
    const s = new RegionSmoother()
    // Track A at 0..100, track B at 80..180.
    s.update([det(0, 0, 100, 100, 0.8, 1), det(80, 0, 100, 100, 0.8, 2)], 0, OPTS)
    const born = s.update([det(0, 0, 100, 100, 0.8, 1), det(80, 0, 100, 100, 0.8, 2)], 33, OPTS)
    const idAtZero = born.find((r) => r.rectDip.x === 0)?.id as number
    const idAtEighty = born.find((r) => r.rectDip.x === 80)?.id as number
    expect(idAtZero).not.toBe(idAtEighty)
    // Detection X (80..180) matches B perfectly; detection Y (60..100) matches A with 0.4.
    const next = s.update([det(80, 0, 100, 100, 0.9, 50), det(60, 0, 40, 100, 0.9, 60)], 66, OPTS)
    expect(next).toHaveLength(2)
    const trackB = next.find((r) => r.id === idAtEighty)
    const trackA = next.find((r) => r.id === idAtZero)
    expect(trackB?.rectDip.x).toBe(80)
    expect(trackB?.meanLuma).toBe(50)
    expect(trackA?.rectDip.x).toBe(21) // 0 + 0.35 * 60
    expect(trackA?.meanLuma).toBe(60)
  })

  it('matches by centroid distance when IoU is zero but the centroid is close', () => {
    const s = new RegionSmoother()
    const small = det(100, 100, 100, 100)
    s.update([small], 0, OPTS)
    s.update([small], 33, OPTS)
    // A small region at the same centre: IoU = 400/10000 = 0.04 (< 0.3), centroid distance = 0.
    const next = s.update([det(140, 140, 20, 20)], 66, OPTS)
    expect(next).toHaveLength(1)
    expect(next[0].id).toBe(1)
    expect(next[0].state).toBe('stable')
  })

  it('carries confidence and mean luma from the detection', () => {
    const s = new RegionSmoother()
    s.update([det(0, 0, 100, 100, 0.7, 11)], 0, OPTS)
    const out = s.update([det(0, 0, 100, 100, 0.91, 3)], 33, OPTS)
    expect(out[0].confidence).toBe(0.91)
    expect(out[0].meanLuma).toBe(3)
  })
})
