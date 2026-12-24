import { screen } from 'electron'
import type { DisplayInfo } from '@shared/types'

export interface DisplaySource {
  id: number
  bounds: { x: number; y: number; width: number; height: number }
  scaleFactor: number
  label?: string
  internal?: boolean
}

export interface ScreenAdapter {
  getAllDisplays(): DisplaySource[]
  on(event: 'display-added' | 'display-removed' | 'display-metrics-changed', cb: () => void): unknown
}

export function toDisplayInfo(d: DisplaySource): DisplayInfo {
  const scaleFactor = d.scaleFactor > 0 ? d.scaleFactor : 1
  return {
    id: String(d.id),
    label: d.label && d.label.length > 0 ? d.label : `Display ${d.id}`,
    boundsDip: { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height },
    scaleFactor,
    physical: {
      width: Math.max(1, Math.round(d.bounds.width * scaleFactor)),
      height: Math.max(1, Math.round(d.bounds.height * scaleFactor))
    },
    internal: Boolean(d.internal)
  }
}

/** Wraps Electron screen so display enumeration and hot-plug events can be tested. */
export class DisplayManager {
  private readonly adapter: ScreenAdapter

  constructor(adapter: ScreenAdapter = screen as unknown as ScreenAdapter) {
    this.adapter = adapter
  }

  list(): DisplayInfo[] {
    return this.adapter.getAllDisplays().map(toDisplayInfo)
  }

  find(id: string): DisplayInfo | undefined {
    return this.list().find((d) => d.id === id)
  }

  /** Call cb after any display is added, removed or changes metrics. */
  onChange(cb: () => void): void {
    const events: Array<'display-added' | 'display-removed' | 'display-metrics-changed'> = [
      'display-added',
      'display-removed',
      'display-metrics-changed'
    ]
    for (const event of events) {
      this.adapter.on(event, cb)
    }
  }
}
