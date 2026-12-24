import type { AnalysisGeometry } from '@core/coords/coordinateMapper'
import type { DetectionConfig } from '@shared/types'

/** 1280x720 DIP display analysed at 320x180: 4 DIP per analysis pixel. */
export const GEO_320: AnalysisGeometry = {
  analysisSize: { width: 320, height: 180 },
  captureSize: { width: 1280, height: 720 },
  boundsDip: { x: 0, y: 0, width: 1280, height: 720 },
  scaleFactor: 1
}

export function makeConfig(overrides: Partial<DetectionConfig> = {}): DetectionConfig {
  return {
    sensitivity: 0.5,
    luminanceThreshold: 24,
    hysteresis: 8,
    minRegionWidthDip: 24,
    minRegionHeightDip: 24,
    minRegionAreaDip2: 1024,
    minFillRatio: 0.35,
    confidenceThreshold: 0.45,
    morphCloseRadiusDip: 4,
    maxRegions: 24,
    temporalAlpha: 0.35,
    birthFrames: 1,
    deathFrames: 8,
    holesDip: [],
    ...overrides
  }
}
