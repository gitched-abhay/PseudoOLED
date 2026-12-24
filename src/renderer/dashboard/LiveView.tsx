import { useMemo, useState } from 'react'
import type { AppState, MetricsSnapshot, PreviewFrame, Rect } from '@shared/types'
import { ScreenMap, Sparkline } from './components'

function formatShortcut(accelerator: string): string[] {
  return accelerator.split('+').map((part) => {
    if (part === 'CommandOrControl' || part === 'CmdOrCtrl') return 'Ctrl'
    return part.length === 1 ? part.toUpperCase() : part
  })
}

const STATE_LABEL: Record<string, string> = {
  running: 'Overlays on',
  paused: 'Paused',
  safe: 'Safe mode',
  fault: 'Fault',
  idle: 'Off'
}

export function LiveView(props: {
  app: AppState
  history: MetricsSnapshot[]
  preview: PreviewFrame | null
  onAction(action: 'enable' | 'pause' | 'resume' | 'stop'): void
}): React.JSX.Element {
  const { app, history, preview } = props
  const { engine, settings, metrics } = app
  const [showBoundaries, setShowBoundaries] = useState(settings.showBoundaries)

  const regionsByDisplay = useMemo(() => {
    const map: Record<string, Rect[]> = {}
    if (preview && engine.state === 'running') {
      for (const d of preview.displays) map[d.display.id] = d.regions
    }
    return map
  }, [preview, engine.state])

  const regionsVisible = settings.previewMode || settings.showBoundaries
  const shownRegionCount = Object.values(regionsByDisplay).reduce((sum, r) => sum + r.length, 0)
  const fpsValues = history.map((h) => h.analysisFps)
  const latencyValues = history.map((h) => h.latencyMsP95)
  const keys = formatShortcut(app.shortcut || settings.emergencyShortcut)

  const canEnable = app.osSupported && engine.state !== 'running'

  return (
    <div>
      {!app.osSupported ? (
        <div className="banner" data-kind="error">
          <span>
            <strong>Overlays are not supported on this Windows build.</strong> PseudoOLED needs Windows 10 version 2004 (build 19041) or later to hide its own windows from capture. Detection cannot run without that.
          </span>
        </div>
      ) : null}
      {engine.safeMode ? (
        <div className="banner" data-kind="warn">
          <span>
            <strong>Safe mode.</strong> The previous session ended while overlays were on. Overlays stay off until you turn the engine on again. Use the emergency shortcut if anything covers the screen.
          </span>
        </div>
      ) : null}
      {engine.state === 'fault' && engine.reason ? (
        <div className="banner" data-kind="error">
          <span>
            <strong>Capture stopped.</strong> {engine.reason}
          </span>
        </div>
      ) : null}
      {engine.state === 'paused' ? (
        <div className="banner">
          <span>
            <strong>Paused.</strong> Overlays are cleared and capture is stopped. Resume to continue.
          </span>
        </div>
      ) : null}

      <div className="live-grid">
        <section className="panel" aria-label="Screen map">
          <div className="panel-head">
            <h2>Screen map</h2>
            <span className="hint">
              {regionsVisible ? 'Live overlay regions' : 'Regions appear when preview or boundaries are on'}
            </span>
          </div>
          <div className="map-wrap">
            <ScreenMap
              displays={app.displays}
              regionsByDisplay={regionsByDisplay}
              zones={settings.exclusionZones}
              showRegions={regionsVisible}
              showZones
              showBoundaries={showBoundaries || settings.showBoundaries}
            />
            {regionsVisible && shownRegionCount === 0 ? (
              <div className="map-empty">
                {engine.state === 'running' ? 'No dark regions are currently covered' : 'Engine is off'}
              </div>
            ) : null}
          </div>
          <div className="map-legend">
            <span className="legend-item">
              <span className="legend-swatch display" /> Display
            </span>
            <span className="legend-item">
              <span className="legend-swatch region" /> Overlay region
            </span>
            <span className="legend-item">
              <span className="legend-swatch zone" /> Ignored area
            </span>
          </div>
        </section>

        <div className="side-stack">
          <section className="panel" aria-label="Engine status">
            <div className="panel-head">
              <h2>Engine</h2>
              <span className="status-pill" data-state={engine.state}>
                <span className="dot" />
                {STATE_LABEL[engine.state] ?? engine.state}
              </span>
            </div>
            <dl className="status-list">
              <div className="status-row">
                <dt>Overlays</dt>
                <dd>{engine.overlayCount}</dd>
              </div>
              <div className="status-row">
                <dt>Displays analysed</dt>
                <dd>{engine.state === 'running' ? engine.displayIds.length : 0}</dd>
              </div>
              <div className="status-row">
                <dt>Darkness threshold</dt>
                <dd>{engine.threshold} / 255</dd>
              </div>
              <div className="status-row">
                <dt>Emergency stop</dt>
                <dd>
                  {keys.map((k) => (
                    <span key={k} className="keycap" style={{ marginLeft: 3 }}>
                      {k}
                    </span>
                  ))}
                </dd>
              </div>
              <div className="status-row">
                <dt>Shortcut active</dt>
                <dd>{app.shortcutRegistered ? 'Yes' : 'No'}</dd>
              </div>
            </dl>
            <div className="action-row" style={{ marginTop: 16 }}>
              {engine.state === 'paused' ? (
                <button type="button" className="btn btn-accent" onClick={() => props.onAction('resume')}>
                  Resume overlays
                </button>
              ) : (
                <button type="button" className="btn btn-accent" disabled={!canEnable} onClick={() => props.onAction('enable')}>
                  {engine.state === 'running' ? 'Restart engine' : 'Turn engine on'}
                </button>
              )}
              {engine.state === 'running' ? (
                <>
                  <button type="button" className="btn" onClick={() => props.onAction('pause')}>
                    Pause
                  </button>
                  <button type="button" className="btn btn-danger" onClick={() => props.onAction('stop')}>
                    Stop now
                  </button>
                </>
              ) : null}
            </div>
          </section>

          <section className="panel" aria-label="Own windows">
            <div className="panel-head">
              <h3>Protected from capture</h3>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>
              PseudoOLED hides its own dashboard and overlays from the screen capture. The dashboard area is also cut out of detected regions, so overlays never sit on top of the controls.
            </p>
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setShowBoundaries((v) => !v)
                }}
              >
                {showBoundaries ? 'Hide region outlines' : 'Show region outlines on map'}
              </button>
            </div>
          </section>
        </div>
      </div>

      <div className="metrics-strip">
        <div className="metric">
          <span className="metric-label">ANALYSIS RATE</span>
          <span className="metric-value">
            {metrics.analysisFps.toFixed(0)}
            <small>fps</small>
          </span>
          <Sparkline values={fpsValues} max={Math.max(60, settings.analysisFps)} />
        </div>
        <div className="metric">
          <span className="metric-label">LATENCY P95</span>
          <span className="metric-value">
            {metrics.latencyMsP95.toFixed(0)}
            <small>ms</small>
          </span>
          <Sparkline values={latencyValues} max={Math.max(60, ...latencyValues)} />
        </div>
        <div className="metric">
          <span className="metric-label">REGIONS</span>
          <span className="metric-value">{metrics.regionCount}</span>
          <span className="metric-sub">covered now</span>
        </div>
        <div className="metric">
          <span className="metric-label">CPU</span>
          <span className="metric-value">
            {metrics.cpuPercent.toFixed(1)}
            <small>%</small>
          </span>
          <span className="metric-sub">all PseudoOLED processes</span>
        </div>
        <div className="metric">
          <span className="metric-label">MEMORY</span>
          <span className="metric-value">
            {metrics.memoryMb.toFixed(0)}
            <small>MB</small>
          </span>
          <span className="metric-sub">working set</span>
        </div>
        <div className="metric">
          <span className="metric-label">GPU</span>
          <span className="metric-value">{metrics.gpuPercent === null ? '—' : `${metrics.gpuPercent.toFixed(0)}%`}</span>
          <span className="metric-sub">{metrics.gpuPercent === null ? 'not readable on this system' : 'from Windows counters'}</span>
        </div>
      </div>
    </div>
  )
}
