import type { Rect } from '@shared/types'
import type { AnalysisGeometry } from '@core/coords/coordinateMapper'

/** Internal detection result in analysis pixels, with enough data to recompute features after merges. */
export interface RawRegion {
  /** Rectangle in analysis pixels. */
  rect: Rect
  pixelCount: number
  luminanceSum: number
  /** Bounding-box area in DIP squared. */
  areaDip2: number
  fillRatio: number
  /** Mean luma of the dark pixels only (not the whole box). */
  meanLuma: number
  confidence: number
}

export interface FeatureOptions {
  luminanceThreshold: number
  hysteresis: number
  minRegionAreaDip2: number
}

export const CONFIDENCE_WEIGHTS = { darkness: 0.4, fill: 0.3, size: 0.2, history: 0.1 } as const

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

/**
 * Confidence = 0.4 * darkness + 0.3 * fill + 0.2 * size + 0.1 * history.
 * Temporal history is added later by tracking; detection uses 0.
 */
export function computeRawRegion(
  rect: Rect,
  pixelCount: number,
  luminanceSum: number,
  geometry: AnalysisGeometry,
  opts: FeatureOptions
): RawRegion {
  const bboxArea = Math.max(1, rect.width * rect.height)
  const fillRatio = clamp01(pixelCount / bboxArea)
  const meanLuma = pixelCount > 0 ? luminanceSum / pixelCount : 0
  const darknessRange = Math.max(1, opts.luminanceThreshold + opts.hysteresis)
  const darkness = clamp01(1 - meanLuma / darknessRange)
  const dipPerPxX = geometry.analysisSize.width > 0 ? geometry.boundsDip.width / geometry.analysisSize.width : 0
  const dipPerPxY = geometry.analysisSize.height > 0 ? geometry.boundsDip.height / geometry.analysisSize.height : 0
  const areaDip2 = rect.width * dipPerPxX * rect.height * dipPerPxY
  const sizeFactor = opts.minRegionAreaDip2 > 0 ? clamp01(areaDip2 / (opts.minRegionAreaDip2 * 4)) : 1
  const confidence = clamp01(
    CONFIDENCE_WEIGHTS.darkness * darkness +
      CONFIDENCE_WEIGHTS.fill * fillRatio +
      CONFIDENCE_WEIGHTS.size * sizeFactor +
      CONFIDENCE_WEIGHTS.history * 0
  )
  return { rect, pixelCount, luminanceSum, areaDip2, fillRatio, meanLuma, confidence }
}
