import { describe, expect, it } from 'vitest'
import { thresholdDark } from '@core/analysis/threshold'

function run(luma: number[], prev: number[] | null, w: number, h: number, low = 24, high = 8): number[] {
  const out = new Uint8Array(w * h)
  thresholdDark(new Uint8Array(luma), out, w, h, { low, high }, prev ? new Uint8Array(prev) : null)
  return Array.from(out)
}

describe('thresholdDark', () => {
  it('marks pixels at or below the low threshold as dark', () => {
    expect(run([0, 24, 25], null, 3, 1)).toEqual([1, 1, 0])
  })

  it('keeps a pixel in the hysteresis band only when a 4-neighbour was dark before', () => {
    // pixels 1 and 2 are 25 (> 24, <= 32); prev has only pixel 0 dark
    expect(run([25, 25, 25], [1, 0, 0], 3, 1)).toEqual([0, 1, 0])
  })

  it('never marks pixels above low + hysteresis', () => {
    expect(run([33, 33, 33], [1, 1, 1], 3, 1)).toEqual([0, 0, 0])
    // 32 is inside the band: kept only where a previous 4-neighbour was dark
    expect(run([32, 32, 32], [1, 0, 1], 3, 1)).toEqual([0, 1, 0])
  })

  it('does not accept diagonal neighbours', () => {
    // 2x2: only (1,1) in band, prev dark at (0,0) (diagonal)
    expect(run([100, 100, 100, 25], [1, 0, 0, 0], 2, 2)).toEqual([0, 0, 0, 0])
  })

  it('outputs only 0 or 1 and handles an all-bright frame', () => {
    const mask = run([255, 200, 100, 40], null, 4, 1)
    expect(mask).toEqual([0, 0, 0, 0])
    for (const v of mask) expect(v === 0 || v === 1).toBe(true)
  })
})
