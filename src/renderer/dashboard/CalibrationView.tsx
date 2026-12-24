import { useEffect, useState } from 'react'
import type { AccuracyResult, AppState, DisplayInfo, PatternSpec, PatternType } from '@shared/types'
import { PatternThumb } from './components'

const PATTERNS: Array<{ type: PatternType; title: string; detail: string }> = [
  { type: 'black', title: 'Black', detail: 'Full black. Check for leftover grey glow or outlines.' },
  { type: 'white', title: 'White', detail: 'Full white. Confirms nothing is covered when nothing is dark.' },
  { type: 'gradient', title: 'Gradient', detail: '11 steps from pure black to white. Check where coverage starts and stops.' },
  { type: 'checker', title: 'Checkerboard', detail: '64 DIP black and white squares. Check hard edges and leftovers.' },
  { type: 'measurement', title: 'Measure', detail: 'A known black rectangle. Checks placement accuracy.' }
]

function pickDefaultDisplay(displays: DisplayInfo[], current: string | null): string {
  if (current && displays.some((d) => d.id === current)) return current
  const primary = displays.find((d) => d.boundsDip.x === 0 && d.boundsDip.y === 0) ?? displays[0]
  return primary?.id ?? ''
}

export function CalibrationView(props: {
  app: AppState
  pattern: PatternSpec | null
  accuracy: AccuracyResult | null
  onPattern(type: PatternType | null, displayId: string): void
  onCompare(): void
}): React.JSX.Element {
  const { app, pattern, accuracy } = props
  const [displayId, setDisplayId] = useState<string>(() => pickDefaultDisplay(app.displays, null))
  useEffect(() => {
    setDisplayId((cur) => pickDefaultDisplay(app.displays, cur))
  }, [app.displays])

  const activeDisplay = app.displays.find((d) => d.id === displayId)
  const selectedPattern = pattern && pattern.displayId === displayId ? pattern.type : null
  const measurementAccuracy = accuracy && accuracy.displayId === displayId ? accuracy : null

  const show = (type: PatternType): void => {
    if (!displayId) return
    if (selectedPattern === type) props.onPattern(null, displayId)
    else props.onPattern(type, displayId)
  }

  return (
    <div className="cal-grid">
      <div>
        <section className="section">
          <div className="section-head">
            <h2>Test patterns</h2>
            <p>A pattern opens full screen on one display. Press Esc or click the active pattern to close it.</p>
          </div>
          <div className="pattern-grid">
            {PATTERNS.map((p) => (
              <button
                key={p.type}
                type="button"
                className="pattern-btn"
                aria-pressed={selectedPattern === p.type}
                disabled={!displayId}
                onClick={() => show(p.type)}
              >
                <PatternThumb type={p.type} />
                <span>{p.title}</span>
                <small>{p.detail}</small>
              </button>
            ))}
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <h2>Before / after</h2>
          </div>
          <div className="panel">
            <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--muted)', lineHeight: 1.5 }}>
              Opens the checkerboard and turns overlays off for about four seconds. Watch how the dark squares are covered in black and then come back.
            </p>
            <div className="action-row">
              <button
                type="button"
                className="btn"
                disabled={!displayId}
                onClick={() => {
                  if (selectedPattern !== 'checker') props.onPattern('checker', displayId)
                  props.onCompare()
                }}
              >
                Compare (overlays off for 4 s)
              </button>
              <button type="button" className="btn btn-accent" disabled={selectedPattern === 'checker' || !displayId} onClick={() => props.onPattern('checker', displayId)}>
                Show checkerboard
              </button>
            </div>
          </div>
        </section>
      </div>

      <div className="side-stack">
        <section className="panel">
          <div className="panel-head">
            <h2>Display</h2>
          </div>
          <select className="select" aria-label="Calibration display" value={displayId} onChange={(e) => setDisplayId(e.target.value)}>
            {app.displays.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label} · {d.boundsDip.width}×{d.boundsDip.height} DIP · {d.scaleFactor * 100}%
              </option>
            ))}
          </select>
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-sm" disabled={!pattern} onClick={() => props.onPattern(null, displayId)}>
              Close pattern
            </button>
          </div>
          {activeDisplay ? (
            <p style={{ margin: '12px 0 0', fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>
              Pattern covers the full display at {activeDisplay.physical.width}×{activeDisplay.physical.height} physical pixels. The dashboard stays visible because it is excluded from capture only; it is not hidden.
            </p>
          ) : null}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Measurement check</h2>
          </div>
          {measurementAccuracy ? (
            <dl className="status-list">
              <div className="status-row">
                <dt>Expected rectangle</dt>
                <dd>
                  {Math.round(measurementAccuracy.expectedDip.width)}×{Math.round(measurementAccuracy.expectedDip.height)} DIP
                </dd>
              </div>
              <div className="status-row">
                <dt>Detected rectangle</dt>
                <dd>
                  {measurementAccuracy.detectedDip
                    ? `${Math.round(measurementAccuracy.detectedDip.width)}×${Math.round(measurementAccuracy.detectedDip.height)} DIP`
                    : 'not detected'}
                </dd>
              </div>
              <div className="status-row">
                <dt>Max edge error</dt>
                <dd style={{ color: measurementAccuracy.maxEdgeErrorDip !== null && measurementAccuracy.maxEdgeErrorDip <= 4 ? 'var(--ok)' : 'var(--accent)' }}>
                  {measurementAccuracy.maxEdgeErrorDip !== null ? `${measurementAccuracy.maxEdgeErrorDip.toFixed(1)} DIP` : '—'}
                </dd>
              </div>
            </dl>
          ) : (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>
              Open the Measure pattern while the engine is on. PseudoOLED compares the detected black rectangle with the known size and reports the error here. This needs overlays to be excluded from capture.
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
