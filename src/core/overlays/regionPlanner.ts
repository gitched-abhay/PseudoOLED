import type { Rect, TrackedRegion } from '@shared/types'

/**
 * Convert tracked regions (absolute DIP) into overlay-window rectangles (display-relative DIP).
 * Applies the edge padding, clamps to the display and skips pending tracks.
 */
export function planOverlayRects(regions: TrackedRegion[], boundsDip: Rect, paddingDip: number): Rect[] {
  const p = Math.max(0, paddingDip)
  const out: Rect[] = []
  const bx2 = boundsDip.x + boundsDip.width
  const by2 = boundsDip.y + boundsDip.height
  for (const r of regions) {
    if (r.state === 'pending') continue
    if (r.rectDip.width <= 0 || r.rectDip.height <= 0) continue
    const x1 = Math.max(boundsDip.x, Math.floor(r.rectDip.x - p))
    const y1 = Math.max(boundsDip.y, Math.floor(r.rectDip.y - p))
    const x2 = Math.min(bx2, Math.ceil(r.rectDip.x + r.rectDip.width + p))
    const y2 = Math.min(by2, Math.ceil(r.rectDip.y + r.rectDip.height + p))
    if (x2 <= x1 || y2 <= y1) continue
    out.push({ x: x1 - boundsDip.x, y: y1 - boundsDip.y, width: x2 - x1, height: y2 - y1 })
  }
  return out
}

export interface AccuracyMeasurement {
  detectedDip: Rect | null
  maxEdgeErrorDip: number | null
}

/** Compare detected regions with a known rectangle placed by the measurement pattern. */
export function measureAccuracy(expectedAbs: Rect, detectedAbs: Rect[]): AccuracyMeasurement {
  const ex2 = expectedAbs.x + expectedAbs.width
  const ey2 = expectedAbs.y + expectedAbs.height
  let best: Rect | null = null
  let bestOverlap = 0
  for (const r of detectedAbs) {
    const ox = Math.min(ex2, r.x + r.width) - Math.max(expectedAbs.x, r.x)
    const oy = Math.min(ey2, r.y + r.height) - Math.max(expectedAbs.y, r.y)
    const overlap = Math.max(0, ox) * Math.max(0, oy)
    if (overlap > bestOverlap) {
      bestOverlap = overlap
      best = r
    }
  }
  if (!best) return { detectedDip: null, maxEdgeErrorDip: null }
  const err = Math.max(
    Math.abs(best.x - expectedAbs.x),
    Math.abs(best.y - expectedAbs.y),
    Math.abs(best.x + best.width - ex2),
    Math.abs(best.y + best.height - ey2)
  )
  return { detectedDip: { ...best }, maxEdgeErrorDip: err }
}
