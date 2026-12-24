import { describe, expect, it } from 'vitest'
import { closeMask, dilateMask, erodeMask, openMask } from '@core/detection/morphology'

function naive(src: Uint8Array, w: number, h: number, r: number, mode: 'erode' | 'dilate'): Uint8Array {
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let value = mode === 'erode' ? 1 : 0
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const s = src[ny * w + nx]
          if (mode === 'erode' && s === 0) value = 0
          if (mode === 'dilate' && s === 1) value = 1
        }
      }
      out[y * w + x] = value
    }
  }
  return out
}

function grid(w: number, h: number, pixels: Array<[number, number]>): Uint8Array {
  const m = new Uint8Array(w * h)
  for (const [x, y] of pixels) m[y * w + x] = 1
  return m
}

function block(m: Uint8Array, w: number, x: number, y: number, bw: number, bh: number): void {
  for (let py = y; py < y + bh; py++) for (let px = x; px < x + bw; px++) m[py * w + px] = 1
}

describe('morphology', () => {
  it('opening removes a 1 px speck and keeps a 5x5 square', () => {
    const w = 12
    const h = 12
    const m = grid(w, h, [[1, 1]])
    block(m, w, 4, 4, 5, 5)
    const out = openMask(m, w, h, 1)
    expect(out[1 * w + 1]).toBe(0)
    expect(out[4 * w + 4]).toBe(1)
    expect(out[8 * w + 8]).toBe(1)
  })

  it('closing joins blocks 2 px apart and fills a 1 px hole', () => {
    const w = 12
    const h = 5
    const m = new Uint8Array(w * h)
    for (let y = 1; y < 4; y++) {
      m[y * w + 1] = 1
      m[y * w + 2] = 1
      m[y * w + 5] = 1
      m[y * w + 6] = 1
    }
    const joined = closeMask(m, w, h, 1)
    const row = Array.from(joined.slice(2 * w + 1, 2 * w + 7))
    expect(row.every((v) => v === 1)).toBe(true)

    const hole = new Uint8Array(5 * 5)
    hole.fill(1)
    hole[2 * 5 + 2] = 0
    const filled = closeMask(hole, 5, 5, 1)
    expect(filled[2 * 5 + 2]).toBe(1)
  })

  it('radius 0 is a no-op copy', () => {
    const m = grid(4, 4, [[1, 2]])
    const out = erodeMask(m, 4, 4, 0)
    expect(Array.from(out)).toEqual(Array.from(m))
    expect(out).not.toBe(m)
    expect(Array.from(dilateMask(m, 4, 4, 0))).toEqual(Array.from(m))
    expect(Array.from(openMask(m, 4, 4, 0))).toEqual(Array.from(m))
    expect(Array.from(closeMask(m, 4, 4, 0))).toEqual(Array.from(m))
  })

  it('does not wrap around edges', () => {
    const m = grid(6, 3, [[5, 1]])
    const d = dilateMask(m, 6, 3, 1)
    expect(d[2 * 6 + 0]).toBe(0)
    expect(d[0 * 6 + 0]).toBe(0)
    expect(d[1 * 6 + 4]).toBe(1)
  })

  it('matches a naive reference on random masks', () => {
    let seed = 12345
    const rand = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    for (let trial = 0; trial < 20; trial++) {
      const w = 13
      const h = 11
      const r = 1 + (trial % 3)
      const m = new Uint8Array(w * h)
      for (let i = 0; i < m.length; i++) m[i] = rand() < 0.45 ? 1 : 0
      expect(Array.from(erodeMask(m, w, h, r))).toEqual(Array.from(naive(m, w, h, r, 'erode')))
      expect(Array.from(dilateMask(m, w, h, r))).toEqual(Array.from(naive(m, w, h, r, 'dilate')))
      expect(Array.from(openMask(m, w, h, r))).toEqual(Array.from(naive(naive(m, w, h, r, 'erode'), w, h, r, 'dilate')))
      expect(Array.from(closeMask(m, w, h, r))).toEqual(Array.from(naive(naive(m, w, h, r, 'dilate'), w, h, r, 'erode')))
    }
  })

  it('outputs only 0 or 1', () => {
    const m = new Uint8Array([1, 1, 0, 1, 0, 0, 1, 1, 1])
    for (const v of openMask(m, 3, 3, 1)) expect(v === 0 || v === 1).toBe(true)
  })
})
