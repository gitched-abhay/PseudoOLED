import type { DisplayInfo, ExclusionZone, Rect } from '@shared/types'

export interface VirtualDisplay {
  id: string
  label: string
  /** Display bounds relative to the virtual desktop origin (DIP). */
  bounds: Rect
  /** Detected region rectangles relative to the virtual desktop origin (DIP). */
  regions: Rect[]
  /** Exclusion zones relative to the virtual desktop origin (DIP). */
  zones: Rect[]
  scaleFactor: number
}

export interface VirtualLayout {
  virtual: Rect
  displays: VirtualDisplay[]
}

/**
 * Lay out every display in one virtual desktop rectangle. Handles negative origins and
 * mixed-DPI setups (coordinates stay in DIP throughout).
 */
export function computeVirtualLayout(
  displays: DisplayInfo[],
  regionsByDisplay: Record<string, Rect[]>,
  zones: ExclusionZone[]
): VirtualLayout {
  if (displays.length === 0) {
    return { virtual: { x: 0, y: 0, width: 1, height: 1 }, displays: [] }
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const d of displays) {
    minX = Math.min(minX, d.boundsDip.x)
    minY = Math.min(minY, d.boundsDip.y)
    maxX = Math.max(maxX, d.boundsDip.x + d.boundsDip.width)
    maxY = Math.max(maxY, d.boundsDip.y + d.boundsDip.height)
  }
  const virtual: Rect = { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }
  const items: VirtualDisplay[] = displays.map((d) => {
    const b = d.boundsDip
    const regions = (regionsByDisplay[d.id] ?? [])
      .map((r) => ({ x: r.x - minX, y: r.y - minY, width: r.width, height: r.height }))
      .filter((r) => r.width > 0 && r.height > 0)
    const dispZones = zones
      .filter((z) => z.displayId === d.id)
      .map((z) => ({
        x: b.x + z.rectDip.x - minX,
        y: b.y + z.rectDip.y - minY,
        width: z.rectDip.width,
        height: z.rectDip.height
      }))
    return {
      id: d.id,
      label: d.label,
      bounds: { x: b.x - minX, y: b.y - minY, width: b.width, height: b.height },
      regions,
      zones: dispZones,
      scaleFactor: d.scaleFactor
    }
  })
  return { virtual, displays: items }
}
