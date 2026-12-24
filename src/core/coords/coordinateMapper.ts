import type { Rect, Size } from '@shared/types'

export interface AnalysisGeometry {
  /** Size of the downscaled analysis frame in pixels. */
  analysisSize: Size
  /** Actual video frame size reported by the capture stream. */
  captureSize: Size
  /** Display bounds in DIP. */
  boundsDip: Rect
  /** Display scale factor (physical px per DIP). */
  scaleFactor: number
}

const EPS = 1e-6

/**
 * Map a rectangle from analysis pixels to integer DIP coordinates on the display.
 * Edges round outward (floor the start, ceil the end) so a region is never clipped.
 */
export function mapAnalysisRectToDip(rect: Rect, g: AnalysisGeometry): Rect {
  const aw = g.analysisSize.width
  const ah = g.analysisSize.height
  if (aw <= 0 || ah <= 0 || g.boundsDip.width <= 0 || g.boundsDip.height <= 0) {
    return { x: g.boundsDip.x, y: g.boundsDip.y, width: 0, height: 0 }
  }
  // analysis px -> capture px
  const capX = g.captureSize.width > 0 ? g.captureSize.width / aw : 1
  const capY = g.captureSize.height > 0 ? g.captureSize.height / ah : 1
  // capture px -> DIP. This equals bounds.width / analysis.width, but also absorbs
  // Chromium downscaling the capture stream below the display's physical size.
  const pxPerDipX = g.captureSize.width > 0 ? g.captureSize.width / g.boundsDip.width : g.scaleFactor
  const pxPerDipY = g.captureSize.height > 0 ? g.captureSize.height / g.boundsDip.height : g.scaleFactor

  const leftDip = g.boundsDip.x + (rect.x * capX) / pxPerDipX
  const topDip = g.boundsDip.y + (rect.y * capY) / pxPerDipY
  const rightDip = g.boundsDip.x + ((rect.x + rect.width) * capX) / pxPerDipX
  const bottomDip = g.boundsDip.y + ((rect.y + rect.height) * capY) / pxPerDipY

  const left = Math.floor(leftDip + EPS)
  const top = Math.floor(topDip + EPS)
  const right = Math.ceil(rightDip - EPS)
  const bottom = Math.ceil(bottomDip - EPS)
  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top)
  }
}

/** Map a DIP rectangle (display coordinates) back to analysis pixels. */
export function dipToAnalysisRect(rect: Rect, g: AnalysisGeometry): Rect {
  if (g.boundsDip.width <= 0 || g.boundsDip.height <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 }
  }
  const sx = g.analysisSize.width / g.boundsDip.width
  const sy = g.analysisSize.height / g.boundsDip.height
  return {
    x: (rect.x - g.boundsDip.x) * sx,
    y: (rect.y - g.boundsDip.y) * sy,
    width: rect.width * sx,
    height: rect.height * sy
  }
}

/** Clamp a rectangle to the display bounds. Returns a zero-size rect at the origin edge when disjoint. */
export function clampRectToDisplay(rect: Rect, boundsDip: Rect): Rect {
  const left = Math.max(boundsDip.x, rect.x)
  const top = Math.max(boundsDip.y, rect.y)
  const right = Math.min(boundsDip.x + boundsDip.width, rect.x + rect.width)
  const bottom = Math.min(boundsDip.y + boundsDip.height, rect.y + rect.height)
  if (right <= left || bottom <= top) {
    return { x: left, y: top, width: 0, height: 0 }
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function intersectRect(a: Rect, b: Rect): Rect | null {
  const left = Math.max(a.x, b.x)
  const top = Math.max(a.y, b.y)
  const right = Math.min(a.x + a.width, b.x + b.width)
  const bottom = Math.min(a.y + a.height, b.y + b.height)
  if (right <= left || bottom <= top) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function rectArea(r: Rect): number {
  return Math.max(0, r.width) * Math.max(0, r.height)
}
