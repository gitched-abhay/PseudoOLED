import type { Rect } from '@shared/types'

/**
 * Subtract hole rectangles from each rect. The remaining area is split into non-overlapping
 * rectangles (up to four pieces per hole). Zero-size pieces are dropped.
 */
export function subtractRects(rects: Rect[], holes: Rect[]): Rect[] {
  if (holes.length === 0) return rects.slice()
  let current = rects.slice()
  for (const hole of holes) {
    if (hole.width <= 0 || hole.height <= 0) continue
    const next: Rect[] = []
    for (const r of current) {
      const rRight = r.x + r.width
      const rBottom = r.y + r.height
      const hRight = hole.x + hole.width
      const hBottom = hole.y + hole.height
      const inX1 = Math.max(r.x, hole.x)
      const inX2 = Math.min(rRight, hRight)
      const inY1 = Math.max(r.y, hole.y)
      const inY2 = Math.min(rBottom, hBottom)
      if (inX2 <= inX1 || inY2 <= inY1) {
        next.push(r)
        continue
      }
      const push = (x: number, y: number, w: number, h: number): void => {
        if (w > 0 && h > 0) next.push({ x, y, width: w, height: h })
      }
      // Full-height left and right strips, then top and bottom strips inside the hole's x range.
      push(r.x, r.y, inX1 - r.x, r.height)
      push(inX2, r.y, rRight - inX2, r.height)
      push(inX1, r.y, inX2 - inX1, inY1 - r.y)
      push(inX1, inY2, inX2 - inX1, rBottom - inY2)
    }
    current = next
  }
  return current
}
