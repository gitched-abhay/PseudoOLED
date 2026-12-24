import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  effectiveFps,
  effectiveLongestEdge,
  sensitivityToThreshold,
  MIN_WINDOWS_BUILD
} from '@shared/defaults'

describe('defaults', () => {
  it('match the global constraints', () => {
    expect(DEFAULT_SETTINGS.enabled).toBe(false)
    expect(DEFAULT_SETTINGS.sensitivity).toBe(0.5)
    expect(DEFAULT_SETTINGS.luminanceThreshold).toBe(24)
    expect(DEFAULT_SETTINGS.hysteresis).toBe(8)
    expect(DEFAULT_SETTINGS.minRegionWidthDip).toBe(24)
    expect(DEFAULT_SETTINGS.minRegionHeightDip).toBe(24)
    expect(DEFAULT_SETTINGS.minRegionAreaDip2).toBe(1024)
    expect(DEFAULT_SETTINGS.minFillRatio).toBe(0.35)
    expect(DEFAULT_SETTINGS.confidenceThreshold).toBe(0.45)
    expect(DEFAULT_SETTINGS.morphCloseRadiusDip).toBe(4)
    expect(DEFAULT_SETTINGS.overlayOpacity).toBe(1.0)
    expect(DEFAULT_SETTINGS.overlayPaddingDip).toBe(2)
    expect(DEFAULT_SETTINGS.analysisFps).toBe(30)
    expect(DEFAULT_SETTINGS.analysisLongestEdge).toBe(640)
    expect(DEFAULT_SETTINGS.temporalAlpha).toBe(0.35)
    expect(DEFAULT_SETTINGS.birthFrames).toBe(2)
    expect(DEFAULT_SETTINGS.deathFrames).toBe(8)
    expect(DEFAULT_SETTINGS.maxRegions).toBe(24)
    expect(DEFAULT_SETTINGS.emergencyShortcut).toBe('CommandOrControl+Alt+Shift+X')
    expect(MIN_WINDOWS_BUILD).toBe(19041)
  })

  it('maps sensitivity 0.5 to threshold 24', () => {
    expect(sensitivityToThreshold(0)).toBe(40)
    expect(sensitivityToThreshold(0.5)).toBe(24)
    expect(sensitivityToThreshold(1)).toBe(8)
    expect(sensitivityToThreshold(2)).toBe(8)
    expect(sensitivityToThreshold(-1)).toBe(40)
  })

  it('applies low-resource mode limits', () => {
    expect(effectiveFps({ analysisFps: 30, lowResourceMode: true })).toBe(10)
    expect(effectiveFps({ analysisFps: 5, lowResourceMode: true })).toBe(5)
    expect(effectiveFps({ analysisFps: 60, lowResourceMode: false })).toBe(60)
    expect(effectiveLongestEdge({ analysisLongestEdge: 640, lowResourceMode: true })).toBe(320)
    expect(effectiveLongestEdge({ analysisLongestEdge: 480, lowResourceMode: true })).toBe(320)
    expect(effectiveLongestEdge({ analysisLongestEdge: 240, lowResourceMode: true })).toBe(240)
  })
})
