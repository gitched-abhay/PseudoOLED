import type { DetectedRegion } from '@shared/types'
import type { AnalysisGeometry } from '@core/coords/coordinateMapper'
import { mapAnalysisRectToDip } from '@core/coords/coordinateMapper'
import type { RawRegion } from './features'

export interface FilterOptions {
  minWidthDip: number
  minHeightDip: number
  minAreaDip2: number
  minFillRatio: number
  confidenceThreshold: number
  maxRegions: number
}

/** Filter raw regions by size, fill and confidence, then keep the strongest maxRegions. */
export function filterRawRegions(regions: RawRegion[], opts: FilterOptions, geometry: AnalysisGeometry): RawRegion[] {
  const dipPerPxX = geometry.analysisSize.width > 0 ? geometry.boundsDip.width / geometry.analysisSize.width : 0
  const dipPerPxY = geometry.analysisSize.height > 0 ? geometry.boundsDip.height / geometry.analysisSize.height : 0
  if (dipPerPxX <= 0 || dipPerPxY <= 0) return []
  const kept: RawRegion[] = []
  for (const r of regions) {
    const widthDip = r.rect.width * dipPerPxX
    const heightDip = r.rect.height * dipPerPxY
    if (widthDip < opts.minWidthDip) continue
    if (heightDip < opts.minHeightDip) continue
    if (r.areaDip2 < opts.minAreaDip2) continue
    if (r.fillRatio < opts.minFillRatio) continue
    if (r.confidence < opts.confidenceThreshold) continue
    kept.push(r)
  }
  kept.sort(
    (a, b) =>
      b.areaDip2 * b.confidence - a.areaDip2 * a.confidence || a.rect.y - b.rect.y || a.rect.x - b.rect.x
  )
  return kept.slice(0, Math.max(0, opts.maxRegions))
}

/** Convert raw analysis-pixel regions into DIP regions. */
export function toDetectedRegions(regions: RawRegion[], geometry: AnalysisGeometry): DetectedRegion[] {
  return regions.map((r) => ({
    rect: mapAnalysisRectToDip(r.rect, geometry),
    areaDip2: r.areaDip2,
    fillRatio: r.fillRatio,
    meanLuma: r.meanLuma,
    confidence: r.confidence
  }))
}
