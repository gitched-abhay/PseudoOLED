import { useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { DisplayInfo, ExclusionZone, Rect } from '@shared/types'

export function Switch(props: { checked: boolean; onChange(checked: boolean): void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      className="switch"
      disabled={props.disabled}
      onClick={() => props.onChange(!props.checked)}
    >
      <span className="switch-track" aria-hidden="true" />
    </button>
  )
}

export function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange(value: number): void
  format?(value: number): string
  help?: string
}) {
  const id = useId()
  return (
    <div className="field">
      <div className="field-head">
        <label className="field-label" htmlFor={id}>
          {props.label}
        </label>
        <span className="field-value">{props.format ? props.format(props.value) : String(props.value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      {props.help ? <span className="field-help">{props.help}</span> : null}
    </div>
  )
}

export function Field(props: { label: string; value: string; help?: string; children?: ReactNode }) {
  return (
    <div className="field">
      <div className="field-head">
        <span className="field-label">{props.label}</span>
        <span className="field-value">{props.value}</span>
      </div>
      {props.children}
      {props.help ? <span className="field-help">{props.help}</span> : null}
    </div>
  )
}

export function Sparkline(props: { values: number[]; max?: number }) {
  const w = 120
  const h = 22
  const values = props.values
  if (values.length < 2) {
    return <svg className="metric-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true" />
  }
  const max = props.max ?? Math.max(1, ...values)
  const step = w / (values.length - 1)
  const points = values
    .map((v, i) => `${(i * step).toFixed(2)},${(h - Math.min(1, v / max) * (h - 2) - 1).toFixed(2)}`)
    .join(' ')
  const lastX = (values.length - 1) * step
  const lastY = h - Math.min(1, values[values.length - 1] / max) * (h - 2) - 1
  return (
    <svg className="metric-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} fill="none" stroke="rgba(245,165,36,0.75)" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
      <circle cx={lastX} cy={lastY} r="1.8" fill="#F5A524" />
    </svg>
  )
}

export function ScreenMap(props: {
  displays: DisplayInfo[]
  regionsByDisplay: Record<string, Rect[]>
  zones: ExclusionZone[]
  showRegions: boolean
  showZones: boolean
  showBoundaries: boolean
}) {
  const { displays, regionsByDisplay, zones, showRegions, showZones, showBoundaries } = props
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
  const vw = Math.max(1, maxX - minX)
  const vh = Math.max(1, maxY - minY)
  const stroke = Math.max(1.5, vw / 500)

  return (
    <svg viewBox={`0 0 ${vw} ${vh}`} role="img" aria-label="Screen map with overlay regions">
      {displays.map((d) => {
        const b = d.boundsDip
        const x = b.x - minX
        const y = b.y - minY
        const regions = showRegions ? (regionsByDisplay[d.id] ?? []) : []
        const dz = showZones ? zones.filter((z) => z.displayId === d.id) : []
        return (
          <g key={d.id}>
            <rect x={x} y={y} width={b.width} height={b.height} fill="#0a0b0d" stroke="#2a2f36" strokeWidth={stroke} vectorEffect="non-scaling-stroke" />
            {regions.map((r, i) => (
              <rect
                key={i}
                x={x + r.x}
                y={y + r.y}
                width={r.width}
                height={r.height}
                fill={showBoundaries ? 'rgba(245,165,36,0.12)' : '#000000'}
                stroke={showBoundaries ? '#F5A524' : 'rgba(245,165,36,0.55)'}
                strokeWidth={stroke}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {dz.map((z, i) => (
              <rect
                key={`z${i}`}
                x={x + z.rectDip.x}
                y={y + z.rectDip.y}
                width={z.rectDip.width}
                height={z.rectDip.height}
                fill="rgba(255,107,94,0.12)"
                stroke="#FF6B5E"
                strokeWidth={stroke}
                strokeDasharray="5 4"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        )
      })}
    </svg>
  )
}

/** Click-drag an exclusion zone on a scaled picture of one display. */
export function ZoneEditor(props: {
  display: DisplayInfo
  zones: ExclusionZone[]
  onAdd(rect: Rect): void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<Rect | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const bounds = props.display.boundsDip
  const aspect = Math.max(0.1, bounds.width / Math.max(1, bounds.height))

  const toLocal = (clientX: number, clientY: number): { x: number; y: number } => {
    const el = ref.current
    if (!el) return { x: 0, y: 0 }
    const r = el.getBoundingClientRect()
    const lx = ((clientX - r.left) / Math.max(1, r.width)) * bounds.width
    const ly = ((clientY - r.top) / Math.max(1, r.height)) * bounds.height
    return { x: Math.min(bounds.width, Math.max(0, lx)), y: Math.min(bounds.height, Math.max(0, ly)) }
  }

  const localZones = props.zones.filter((z) => z.displayId === props.display.id).map((z) => z.rectDip)

  return (
    <div
      ref={ref}
      className="zone-editor"
      style={{ aspectRatio: String(aspect) }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = toLocal(e.clientX, e.clientY)
        setDraft({ x: start.current.x, y: start.current.y, width: 0, height: 0 })
      }}
      onPointerMove={(e) => {
        if (!start.current) return
        const p = toLocal(e.clientX, e.clientY)
        const s = start.current
        setDraft({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), width: Math.abs(p.x - s.x), height: Math.abs(p.y - s.y) })
      }}
      onPointerUp={(e) => {
        if (!start.current) return
        const p = toLocal(e.clientX, e.clientY)
        const s = start.current
        start.current = null
        setDraft(null)
        try {
          e.currentTarget.releasePointerCapture(e.pointerId)
        } catch {
          // Capture may already be released.
        }
        const rect: Rect = {
          x: Math.round(Math.min(s.x, p.x)),
          y: Math.round(Math.min(s.y, p.y)),
          width: Math.round(Math.abs(p.x - s.x)),
          height: Math.round(Math.abs(p.y - s.y))
        }
        if (rect.width >= 8 && rect.height >= 8) props.onAdd(rect)
      }}
      onPointerCancel={() => {
        start.current = null
        setDraft(null)
      }}
    >
      {localZones.length === 0 && !draft ? <span className="zone-hint">Drag to mark an area to ignore</span> : null}
      {localZones.map((r, i) => (
        <div
          key={i}
          className="zone-box"
          style={{
            left: `${(r.x / bounds.width) * 100}%`,
            top: `${(r.y / bounds.height) * 100}%`,
            width: `${(r.width / bounds.width) * 100}%`,
            height: `${(r.height / bounds.height) * 100}%`
          }}
        />
      ))}
      {draft ? (
        <div
          className="zone-draft"
          style={{
            left: `${(draft.x / bounds.width) * 100}%`,
            top: `${(draft.y / bounds.height) * 100}%`,
            width: `${(draft.width / bounds.width) * 100}%`,
            height: `${(draft.height / bounds.height) * 100}%`
          }}
        />
      ) : null}
    </div>
  )
}

export function PatternThumb(props: { type: 'black' | 'white' | 'gradient' | 'checker' | 'measurement' }) {
  const t = props.type
  if (t === 'black') return <svg className="pattern-thumb" viewBox="0 0 120 44" preserveAspectRatio="none" aria-hidden="true"><rect width="120" height="44" fill="#000" /></svg>
  if (t === 'white') return <svg className="pattern-thumb" viewBox="0 0 120 44" preserveAspectRatio="none" aria-hidden="true"><rect width="120" height="44" fill="#fff" /></svg>
  if (t === 'gradient')
    return (
      <svg className="pattern-thumb" viewBox="0 0 110 44" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 11 }, (_, i) => (
          <rect key={i} x={i * 10} y="0" width="10" height="44" fill={`rgb(${Math.round((i * 255) / 10)},${Math.round((i * 255) / 10)},${Math.round((i * 255) / 10)})`} />
        ))}
      </svg>
    )
  if (t === 'checker')
    return (
      <svg className="pattern-thumb" viewBox="0 0 120 44" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 24 }, (_, i) => {
          const cx = i % 12
          const cy = Math.floor(i / 12)
          return cy === 0 ? <rect key={`a${i}`} x={cx * 10} y="0" width="10" height="22" fill={cx % 2 === 0 ? '#fff' : '#000'} /> : null
        })}
        {Array.from({ length: 12 }, (_, cx) => (
          <rect key={`b${cx}`} x={cx * 10} y="22" width="10" height="22" fill={cx % 2 === 0 ? '#000' : '#fff'} />
        ))}
      </svg>
    )
  return (
    <svg className="pattern-thumb" viewBox="0 0 120 44" preserveAspectRatio="none" aria-hidden="true">
      <rect width="120" height="44" fill="#fff" />
      <rect x="14" y="10" width="36" height="24" fill="#000" />
    </svg>
  )
}
