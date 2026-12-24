import { describe, expect, it } from 'vitest'
import { connectedComponents, type ComponentStats } from '@core/detection/connectedComponents'

function naive(mask: Uint8Array, w: number, h: number): ComponentStats[] {
  const seen = new Uint8Array(w * h)
  const out: ComponentStats[] = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x] || seen[y * w + x]) continue
      const stack: Array<[number, number]> = [[x, y]]
      seen[y * w + x] = 1
      let minX = x
      let maxX = x
      let minY = y
      let maxY = y
      let count = 0
      while (stack.length) {
        const [cx, cy] = stack.pop() as [number, number]
        count++
        minX = Math.min(minX, cx)
        maxX = Math.max(maxX, cx)
        minY = Math.min(minY, cy)
        maxY = Math.max(maxY, cy)
        const neighbours: Array<[number, number]> = [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]
        for (const [nx, ny] of neighbours) {
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          if (mask[ny * w + nx] && !seen[ny * w + nx]) {
            seen[ny * w + nx] = 1
            stack.push([nx, ny])
          }
        }
      }
      out.push({ label: 0, minX, minY, maxX, maxY, pixelCount: count, luminanceSum: 0 })
    }
  }
  return out
}

function canon(stats: ComponentStats[], withSum = false): string[] {
  return stats
    .map((s) => `${s.minX},${s.minY},${s.maxX},${s.maxY},${s.pixelCount}${withSum ? ',' + s.luminanceSum : ''}`)
    .sort()
}

describe('connectedComponents', () => {
  it('returns nothing for an empty mask', () => {
    expect(connectedComponents(new Uint8Array(12), 4, 3)).toEqual([])
  })

  it('finds one block with a tight box and pixel count', () => {
    const w = 8
    const h = 8
    const mask = new Uint8Array(w * h)
    for (let y = 2; y < 4; y++) for (let x = 3; x < 6; x++) mask[y * w + x] = 1
    const stats = connectedComponents(mask, w, h)
    expect(stats).toHaveLength(1)
    expect(stats[0]).toMatchObject({ label: 1, minX: 3, minY: 2, maxX: 5, maxY: 3, pixelCount: 6 })
  })

  it('treats diagonal pixels as separate components', () => {
    const mask = new Uint8Array([1, 0, 0, 0, 1, 0, 0, 0, 0])
    const stats = connectedComponents(mask, 3, 3)
    expect(stats).toHaveLength(2)
    expect(canon(stats)).toEqual(['0,0,0,0,1', '1,1,1,1,1'])
  })

  it('keeps a U-shape as one component with a tight box', () => {
    const w = 5
    const h = 4
    const mask = new Uint8Array(w * h)
    for (let y = 0; y < 4; y++) mask[y * w + 0] = 1
    for (let y = 0; y < 4; y++) mask[y * w + 4] = 1
    for (let x = 0; x < 5; x++) mask[3 * w + x] = 1
    const stats = connectedComponents(mask, w, h)
    expect(stats).toHaveLength(1)
    expect(stats[0]).toMatchObject({ minX: 0, minY: 0, maxX: 4, maxY: 3, pixelCount: 11 })
  })

  it('counts a checkerboard as 8 single-pixel components', () => {
    const w = 4
    const mask = new Uint8Array(w * w)
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if ((x + y) % 2 === 0) mask[y * w + x] = 1
    const stats = connectedComponents(mask, w, w)
    expect(stats).toHaveLength(8)
    expect(stats.every((s) => s.pixelCount === 1)).toBe(true)
  })

  it('matches a naive BFS reference on random masks', () => {
    let seed = 987654
    const rand = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    for (let trial = 0; trial < 25; trial++) {
      const w = 17
      const h = 13
      const mask = new Uint8Array(w * h)
      for (let i = 0; i < mask.length; i++) mask[i] = rand() < 0.4 ? 1 : 0
      const stats = connectedComponents(mask, w, h)
      expect(canon(stats)).toEqual(canon(naive(mask, w, h)))
    }
  })

  it('sums luminance and orders labels by top then left', () => {
    const w = 4
    const mask = new Uint8Array([0, 0, 1, 1, 1, 0, 0, 0])
    const luma = new Uint8Array([0, 0, 10, 20, 30, 0, 0, 0])
    const stats = connectedComponents(mask, w, 2, luma)
    expect(stats).toHaveLength(2)
    expect(stats.map((s) => s.label)).toEqual([1, 2])
    expect(stats[0]).toMatchObject({ minX: 2, minY: 0, pixelCount: 2, luminanceSum: 30 })
    expect(stats[1]).toMatchObject({ minX: 0, minY: 1, pixelCount: 1, luminanceSum: 30 })
  })
})
