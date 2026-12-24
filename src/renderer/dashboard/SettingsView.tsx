import { useState } from 'react'
import type { AppState, ExclusionZone, Rect, Settings } from '@shared/types'
import { sensitivityToThreshold } from '@shared/defaults'
import { Slider, Switch, ZoneEditor } from './components'

type Patch = Partial<Settings>

function allDisplays(settings: Settings, app: AppState): string[] {
  return settings.selectedDisplayIds.length === 0 ? app.displays.map((d) => d.id) : settings.selectedDisplayIds
}

export function SettingsView(props: {
  app: AppState
  onUpdate(patch: Patch): void
  onReset(): void
  onToast(text: string, kind?: 'info' | 'warn' | 'error' | 'ok'): void
}): React.JSX.Element {
  const { app, onUpdate, onReset, onToast } = props
  const s = app.settings
  const [zoneDisplayId, setZoneDisplayId] = useState<string>(() => app.displays[0]?.id ?? '')
  const [shortcut, setShortcut] = useState(s.emergencyShortcut)
  const [confirmReset, setConfirmReset] = useState(false)
  const zoneDisplay = app.displays.find((d) => d.id === zoneDisplayId) ?? app.displays[0]
  const selected = allDisplays(s, app)

  const toggleDisplay = (id: string): void => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]
    const ids = app.displays.map((d) => d.id)
    const coversAll = ids.every((x) => next.includes(x))
    if (next.length === 0) {
      onToast('Keep at least one display selected, or choose all.', 'warn')
      return
    }
    onUpdate({ selectedDisplayIds: coversAll ? [] : next })
  }

  const addZone = (rect: Rect): void => {
    if (!zoneDisplay) return
    const zone: ExclusionZone = { displayId: zoneDisplay.id, rectDip: rect }
    onUpdate({ exclusionZones: [...s.exclusionZones, zone] })
  }

  const removeZone = (index: number): void => {
    onUpdate({ exclusionZones: s.exclusionZones.filter((_, i) => i !== index) })
  }

  const zonesForDisplay = s.exclusionZones
    .map((z, index) => ({ z, index }))
    .filter((item) => item.z.displayId === zoneDisplay?.id)

  return (
    <div>
      <section className="section">
        <div className="section-head">
          <h2>Detection</h2>
          <p>Controls which dark areas become overlay regions.</p>
        </div>
        <div className="panel">
          <div className="settings-grid">
            <Slider
              label="Sensitivity"
              value={s.sensitivity}
              min={0}
              max={1}
              step={0.01}
              format={(v) => `${Math.round(v * 100)}% · threshold ${sensitivityToThreshold(v)}`}
              help="Higher values cover darker pixels. The threshold is the Rec.709 luma limit, 0 to 255."
              onChange={(v) => onUpdate({ sensitivity: v, luminanceThreshold: sensitivityToThreshold(v) })}
            />
            <Slider
              label="Threshold hysteresis"
              value={s.hysteresis}
              min={0}
              max={24}
              step={1}
              format={(v) => `${v} luma`}
              help="Pixels up to threshold plus hysteresis join a dark area. Reduces flicker at edges."
              onChange={(v) => onUpdate({ hysteresis: v })}
            />
            <Slider
              label="Minimum region width"
              value={s.minRegionWidthDip}
              min={8}
              max={160}
              step={2}
              format={(v) => `${v} DIP`}
              onChange={(v) => onUpdate({ minRegionWidthDip: v })}
            />
            <Slider
              label="Minimum region height"
              value={s.minRegionHeightDip}
              min={8}
              max={160}
              step={2}
              format={(v) => `${v} DIP`}
              onChange={(v) => onUpdate({ minRegionHeightDip: v })}
            />
            <Slider
              label="Minimum region area"
              value={s.minRegionAreaDip2}
              min={64}
              max={40000}
              step={64}
              format={(v) => `${v} DIP²`}
              onChange={(v) => onUpdate({ minRegionAreaDip2: v })}
            />
            <Slider
              label="Minimum fill ratio"
              value={s.minFillRatio}
              min={0.05}
              max={0.95}
              step={0.01}
              format={(v) => v.toFixed(2)}
              help="Dark pixels divided by region area. Low values accept ragged regions."
              onChange={(v) => onUpdate({ minFillRatio: v })}
            />
            <Slider
              label="Confidence needed"
              value={s.confidenceThreshold}
              min={0.1}
              max={0.85}
              step={0.01}
              format={(v) => v.toFixed(2)}
              help="A score from darkness, fill, size and stability. Lower values catch more, with more false positives."
              onChange={(v) => onUpdate({ confidenceThreshold: v })}
            />
            <Slider
              label="Edge closing radius"
              value={s.morphCloseRadiusDip}
              min={0}
              max={16}
              step={1}
              format={(v) => `${v} DIP`}
              help="Fills small bright gaps inside a dark region before measuring it."
              onChange={(v) => onUpdate({ morphCloseRadiusDip: v })}
            />
            <Slider
              label="Maximum regions per display"
              value={s.maxRegions}
              min={1}
              max={64}
              step={1}
              onChange={(v) => onUpdate({ maxRegions: v })}
            />
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Overlays</h2>
        </div>
        <div className="panel">
          <div className="settings-grid">
            <Slider
              label="Overlay opacity"
              value={s.overlayOpacity}
              min={0.2}
              max={1}
              step={0.05}
              format={(v) => `${Math.round(v * 100)}%`}
              help="100% is pure black, the deepest an LCD can show."
              onChange={(v) => onUpdate({ overlayOpacity: v })}
            />
            <Slider
              label="Edge padding"
              value={s.overlayPaddingDip}
              min={0}
              max={12}
              step={1}
              format={(v) => `${v} DIP`}
              help="Grows each overlay a little so dark edges are fully covered."
              onChange={(v) => onUpdate({ overlayPaddingDip: v })}
            />
            <div className="field">
              <div className="field-head">
                <span className="field-label">Show region boundaries</span>
                <Switch checked={s.showBoundaries} label="Show region boundaries" onChange={(v) => onUpdate({ showBoundaries: v })} />
              </div>
              <span className="field-help">Draws region outlines instead of black fill. Useful to check placement.</span>
            </div>
            <div className="field">
              <div className="field-head">
                <span className="field-label">Live preview regions</span>
                <Switch checked={s.previewMode} label="Live preview regions" onChange={(v) => onUpdate({ previewMode: v })} />
              </div>
              <span className="field-help">Sends region positions to the dashboard map.</span>
            </div>
            <div className="field">
              <div className="field-head">
                <span className="field-label">Low-resource mode</span>
                <Switch checked={s.lowResourceMode} label="Low-resource mode" onChange={(v) => onUpdate({ lowResourceMode: v })} />
              </div>
              <span className="field-help">Caps analysis at 10 fps and 320 px, and turns off smoothing animation.</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Timing and stability</h2>
        </div>
        <div className="panel">
          <div className="settings-grid">
            <Slider
              label="Analysis rate"
              value={s.analysisFps}
              min={5}
              max={60}
              step={1}
              format={(v) => `${v} fps`}
              help="Target rate for analysing the screen. The engine lowers it if frames take too long."
              onChange={(v) => onUpdate({ analysisFps: v })}
            />
            <Slider
              label="Analysis resolution"
              value={s.analysisLongestEdge}
              min={240}
              max={1280}
              step={80}
              format={(v) => `${v} px`}
              help="Longest edge of the analysed image. Lower is faster and lighter on CPU."
              onChange={(v) => onUpdate({ analysisLongestEdge: v })}
            />
            <Slider
              label="Smoothing"
              value={s.temporalAlpha}
              min={0.05}
              max={1}
              step={0.05}
              format={(v) => v.toFixed(2)}
              help="How fast overlay edges follow changes. Lower is smoother but slower."
              onChange={(v) => onUpdate({ temporalAlpha: v })}
            />
            <Slider
              label="Frames before a region appears"
              value={s.birthFrames}
              min={1}
              max={6}
              step={1}
              format={(v) => `${v} frame${v === 1 ? '' : 's'}`}
              help="Stops one-frame dark flickers from showing overlays."
              onChange={(v) => onUpdate({ birthFrames: v })}
            />
            <Slider
              label="Frames before a region leaves"
              value={s.deathFrames}
              min={1}
              max={30}
              step={1}
              format={(v) => `${v} frame${v === 1 ? '' : 's'}`}
              help="Keeps an overlay briefly after the dark area is gone. Hides pending regions, so the dashboard is never covered."
              onChange={(v) => onUpdate({ deathFrames: v })}
            />
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Displays and ignored areas</h2>
        </div>
        <div className="panel">
          <div className="settings-grid">
            <div className="field">
              <span className="field-label">Displays to analyse</span>
              {app.displays.map((d) => (
                <label key={d.id} className="check-row">
                  <input type="checkbox" checked={selected.includes(d.id)} onChange={() => toggleDisplay(d.id)} />
                  <span>
                    {d.label} · {d.boundsDip.width}×{d.boundsDip.height} DIP
                  </span>
                </label>
              ))}
              <span className="field-help">PseudoOLED windows are always excluded. You can also paint areas to ignore below.</span>
            </div>
            <div className="field">
              <span className="field-label">Ignored areas</span>
              {zoneDisplay ? (
                <>
                  <select className="select" aria-label="Ignored area display" value={zoneDisplay.id} onChange={(e) => setZoneDisplayId(e.target.value)}>
                    {app.displays.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                  <ZoneEditor display={zoneDisplay} zones={s.exclusionZones} onAdd={addZone} />
                  {zonesForDisplay.length > 0 ? (
                    <div className="zone-list">
                      {zonesForDisplay.map(({ z, index }) => (
                        <div key={index} className="zone-item">
                          <span>
                            x {Math.round(z.rectDip.x)} · y {Math.round(z.rectDip.y)} · {Math.round(z.rectDip.width)}×{Math.round(z.rectDip.height)}
                          </span>
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => removeZone(index)}>
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </>
              ) : (
                <span className="field-help">No displays found.</span>
              )}
              <span className="field-help">Drag a rectangle on the display picture to add an ignored area. Nothing is drawn there.</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>System</h2>
        </div>
        <div className="panel">
          <div className="settings-grid">
            <div className="field">
              <div className="field-head">
                <label className="field-label" htmlFor="shortcut-input">
                  Emergency shortcut
                </label>
                <span className="field-value">{app.shortcutRegistered ? 'active' : 'not active'}</span>
              </div>
              <input
                id="shortcut-input"
                className="text-input"
                value={shortcut}
                spellCheck={false}
                onChange={(e) => setShortcut(e.target.value)}
                onBlur={() => {
                  const next = shortcut.trim()
                  if (next && next !== s.emergencyShortcut) onUpdate({ emergencyShortcut: next })
                }}
              />
              <span className="field-help">Electron accelerator, for example Control+Alt+X. Pressing it clears all overlays at once.</span>
            </div>
            <div className="field">
              <div className="field-head">
                <span className="field-label">Start with Windows</span>
                <Switch checked={s.startWithWindows} label="Start with Windows" onChange={(v) => onUpdate({ startWithWindows: v })} />
              </div>
              <span className="field-help">Opens the engine off. Turn it on from the dashboard or tray.</span>
            </div>
            <div className="field">
              <div className="field-head">
                <span className="field-label">Keep in system tray when closed</span>
                <Switch checked={s.startMinimizedToTray} label="Keep in system tray when closed" onChange={(v) => onUpdate({ startMinimizedToTray: v })} />
              </div>
              <span className="field-help">Closing the window hides it to the tray. Quit from the tray menu to exit fully.</span>
            </div>
            <div className="field">
              <span className="field-label">Logs and data</span>
              <div className="action-row">
                <button type="button" className="btn btn-sm" onClick={() => window.pseudo.invoke('app:openLogs', {})}>
                  Open logs folder
                </button>
              </div>
              <span className="field-help">Data folder: {app.userDataPath}</span>
            </div>
          </div>
          <div className="action-row" style={{ marginTop: 16 }}>
            {confirmReset ? (
              <>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => {
                    setConfirmReset(false)
                    setShortcut(s.emergencyShortcut)
                    onReset()
                  }}
                >
                  Yes, reset everything
                </button>
                <button type="button" className="btn" onClick={() => setConfirmReset(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button type="button" className="btn" onClick={() => setConfirmReset(true)}>
                Reset settings to defaults
              </button>
            )}
            <span style={{ fontSize: 12, color: 'var(--faint)', alignSelf: 'center' }}>Resetting keeps overlays off until you turn the engine on.</span>
          </div>
        </div>
      </section>
    </div>
  )
}
