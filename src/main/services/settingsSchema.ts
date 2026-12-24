import { z } from 'zod'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { Settings } from '@shared/types'

const rectSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().min(0),
  height: z.number().finite().min(0)
})

const zoneSchema = z.object({
  displayId: z.string().min(1),
  rectDip: rectSchema
})

const settingsObject = z.object({
  version: z.literal(1).default(1),
  enabled: z.boolean().default(DEFAULT_SETTINGS.enabled),
  paused: z.boolean().default(DEFAULT_SETTINGS.paused),
  selectedDisplayIds: z.array(z.string()).default(DEFAULT_SETTINGS.selectedDisplayIds),
  sensitivity: z.number().finite().min(0).max(1).default(DEFAULT_SETTINGS.sensitivity),
  luminanceThreshold: z.number().finite().int().min(1).max(120).default(DEFAULT_SETTINGS.luminanceThreshold),
  hysteresis: z.number().finite().int().min(0).max(40).default(DEFAULT_SETTINGS.hysteresis),
  minRegionWidthDip: z.number().finite().int().min(1).max(2000).default(DEFAULT_SETTINGS.minRegionWidthDip),
  minRegionHeightDip: z.number().finite().int().min(1).max(2000).default(DEFAULT_SETTINGS.minRegionHeightDip),
  minRegionAreaDip2: z.number().finite().min(0).max(10_000_000).default(DEFAULT_SETTINGS.minRegionAreaDip2),
  minFillRatio: z.number().finite().min(0).max(1).default(DEFAULT_SETTINGS.minFillRatio),
  confidenceThreshold: z.number().finite().min(0).max(1).default(DEFAULT_SETTINGS.confidenceThreshold),
  morphCloseRadiusDip: z.number().finite().int().min(0).max(24).default(DEFAULT_SETTINGS.morphCloseRadiusDip),
  overlayOpacity: z.number().finite().min(0.1).max(1).default(DEFAULT_SETTINGS.overlayOpacity),
  overlayPaddingDip: z.number().finite().int().min(0).max(16).default(DEFAULT_SETTINGS.overlayPaddingDip),
  analysisFps: z.number().finite().int().min(5).max(60).default(DEFAULT_SETTINGS.analysisFps),
  analysisLongestEdge: z.number().finite().int().min(240).max(1920).default(DEFAULT_SETTINGS.analysisLongestEdge),
  temporalAlpha: z.number().finite().min(0.05).max(1).default(DEFAULT_SETTINGS.temporalAlpha),
  birthFrames: z.number().finite().int().min(1).max(30).default(DEFAULT_SETTINGS.birthFrames),
  deathFrames: z.number().finite().int().min(1).max(120).default(DEFAULT_SETTINGS.deathFrames),
  maxRegions: z.number().finite().int().min(1).max(64).default(DEFAULT_SETTINGS.maxRegions),
  exclusionZones: z.array(zoneSchema).max(64).default(DEFAULT_SETTINGS.exclusionZones),
  emergencyShortcut: z.string().min(1).max(80).default(DEFAULT_SETTINGS.emergencyShortcut),
  lowResourceMode: z.boolean().default(DEFAULT_SETTINGS.lowResourceMode),
  previewMode: z.boolean().default(DEFAULT_SETTINGS.previewMode),
  showBoundaries: z.boolean().default(DEFAULT_SETTINGS.showBoundaries),
  startMinimizedToTray: z.boolean().default(DEFAULT_SETTINGS.startMinimizedToTray),
  startWithWindows: z.boolean().default(DEFAULT_SETTINGS.startWithWindows)
})

export const settingsSchema = settingsObject as unknown as z.ZodType<Settings>

/** Validate an untrusted settings object. Unknown keys are stripped. */
export function parseSettings(raw: unknown): Settings {
  return settingsSchema.parse(raw)
}

export function safeParseSettings(raw: unknown): { ok: true; value: Settings } | { ok: false; error: string } {
  const result = settingsSchema.safeParse(raw)
  if (result.success) return { ok: true, value: result.data }
  return { ok: false, error: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }
}

/** Validate a partial settings update by merging it over the current settings. */
export function mergeSettings(current: Settings, partial: unknown): Settings {
  if (!partial || typeof partial !== 'object' || Array.isArray(partial)) {
    throw new Error('Settings update must be an object')
  }
  const merged = { ...current, ...(partial as Record<string, unknown>) }
  return parseSettings(merged)
}
