import { describe, expect, it } from 'vitest'
import { computeLuminance, meanLuminance } from '@core/analysis/luminance'
import { makeFrame } from '../helpers/frames'

describe('computeLuminance', () => {
  it('uses Rec.709 on 8-bit values', () => {
    const out = new Uint8Array(1)
    computeLuminance(makeFrame(1, 1, [255, 255, 255]), out, 1, 1)
    expect(out[0]).toBe(255)
    computeLuminance(makeFrame(1, 1, [0, 0, 0]), out, 1, 1)
    expect(out[0]).toBe(0)
    computeLuminance(makeFrame(1, 1, [255, 0, 0]), out, 1, 1)
    expect(out[0]).toBe(54)
    computeLuminance(makeFrame(1, 1, [0, 255, 0]), out, 1, 1)
    expect(out[0]).toBe(182)
    computeLuminance(makeFrame(1, 1, [0, 0, 255]), out, 1, 1)
    expect(out[0]).toBe(18)
    computeLuminance(makeFrame(1, 1, [100, 150, 200]), out, 1, 1)
    expect(out[0]).toBe(143)
  })

  it('ignores alpha and does not mutate the input', () => {
    const frame = new Uint8ClampedArray([0, 0, 0, 0])
    const copy = Array.from(frame)
    const out = new Uint8Array(2)
    computeLuminance(new Uint8ClampedArray([255, 255, 255, 0, 0, 0, 0, 255]), out, 2, 1)
    expect(Array.from(out)).toEqual([255, 0])
    computeLuminance(frame, new Uint8Array(1), 1, 1)
    expect(Array.from(frame)).toEqual(copy)
  })

  it('computes the mean luminance', () => {
    expect(meanLuminance(new Uint8Array([0, 100, 200]))).toBe(100)
    expect(meanLuminance(new Uint8Array(0))).toBe(0)
  })
})
