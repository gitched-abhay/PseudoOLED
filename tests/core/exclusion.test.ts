import { describe, expect, it } from 'vitest'
import { subtractRects } from '@core/detection/exclusion'
import { rectArea } from '@core/coords/coordinateMapper'
import type { Rect } from '@shared/types'

function key(r: Rect): string {
  return `${r.x},${r.y},${r.width},${r.height}`
}

describe('subtractRects', () => {
  it('removes a rect fully inside a hole', () => {
    expect(subtractRects([{ x: 10, y: 10, width: 20, height: 20 }], [{ x: 0, y: 0, width: 100, height: 100 }])).toEqual([])
  })

  it('splits a partial overlap into four exact pieces', () => {
    const out = subtractRects([{ x: 0, y: 0, width: 100, height: 100 }], [{ x: 25, y: 25, width: 50, height: 50 }])
    expect(out.map(key).sort()).toEqual(
      ['0,0,25,100', '25,0,50,25', '25,75,50,25', '75,0,25,100'].sort()
    )
    expect(out.reduce((s, r) => s + rectArea(r), 0)).toBe(10000 - 2500)
  })

  it('keeps the complement area across multiple holes', () => {
    const holes: Rect[] = [
      { x: 0, y: 0, width: 30, height: 30 },
      { x: 50, y: 50, width: 20, height: 20 },
      { x: 120, y: 0, width: 20, height: 20 } // outside
    ]
    const out = subtractRects([{ x: 0, y: 0, width: 100, height: 100 }], holes)
    const total = out.reduce((s, r) => s + rectArea(r), 0)
    expect(total).toBe(10000 - 900 - 400)
    for (const piece of out) {
      for (const hole of holes.slice(0, 2)) {
        const overlap = Math.max(0, Math.min(piece.x + piece.width, hole.x + hole.width) - Math.max(piece.x, hole.x)) *
          Math.max(0, Math.min(piece.y + piece.height, hole.y + hole.height) - Math.max(piece.y, hole.y))
        expect(overlap).toBe(0)
        expect(piece.width).toBeGreaterThan(0)
        expect(piece.height).toBeGreaterThan(0)
      }
    }
  })

  it('is a no-op for empty holes and rects', () => {
    const r = { x: 0, y: 0, width: 10, height: 10 }
    expect(subtractRects([r], [])).toEqual([r])
    expect(subtractRects([], [{ x: 0, y: 0, width: 1, height: 1 }])).toEqual([])
  })

  it('handles a hole touching the rect edge without negative sizes', () => {
    const out = subtractRects([{ x: 10, y: 10, width: 50, height: 50 }], [{ x: 10, y: 10, width: 20, height: 50 }])
    expect(out).toEqual([{ x: 30, y: 10, width: 30, height: 50 }])
  })
})
