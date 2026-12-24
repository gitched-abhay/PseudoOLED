import type { Rect } from '@shared/types'
import type { AnalysisGeometry } from '@core/coords/coordinateMapper'
import type { RawRegion } from './features'

export type RegionRecompute = (rect: Rect, pixelCount: number, luminanceSum: number) => RawRegion

/**
 * Merge raw regions whose boxes overlap or sit within maxGapDip of each other.
 * A merge is refused when the joined box would be more than 1.25x the sum of the two areas,
 * which stops distant thin regions from being joined into one big cover.
 */
export function mergeRawRegions(
  regions: RawRegion[],
  maxGapDip: number,
  geometry: AnalysisGeometry,
  recompute: RegionRecompute
): RawRegion[] {
  if (regions.length < 2) return regions.slice()
  const dipPerPxX = geometry.analysisSize.width > 0 ? geometry.boundsDip.width / geometry.analysisSize.width : 1
  const gapPx = Math.max(0, maxGapDip) / Math.max(1e-9, dipPerPxX)
  const list = regions.slice()
  let changed = true
  while (changed) {
    changed = false
    outer: for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]
        const b = list[j]
        const x1 = Math.min(a.rect.x, b.rect.x)
        const y1 = Math.min(a.rect.y, b.rect.y)
        const x2 = Math.max(a.rect.x + a.rect.width, b.rect.x + b.rect.width)
        const y2 = Math.max(a.rect.y + a.rect.height, b.rect.y + b.rect.height)
        const nearX = a.rect.x <= b.rect.x + b.rect.width + gapPx && b.rect.x <= a.rect.x + a.rect.width + gapPx
        const nearY = a.rect.y <= b.rect.y + b.rect.height + gapPx && b.rect.y <= a.rect.y + a.rect.height + gapPx
        if (!nearX || !nearY) continue
        const mergedAreaDip2 =
          (x2 - x1) * (y2 - y1) * dipPerPxX * dipPerPxX
        if (mergedAreaDip2 > 1.25 * (a.areaDip2 + b.areaDip2)) continue
        const rect: Rect = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }
        const merged = recompute(rect, a.pixelCount + b.pixelCount, a.luminanceSum + b.luminanceSum)
        list.splice(j, 1)
        list.splice(i, 1, merged)
        changed = true
        break outer
      }
    }
  }
  return list
}
