import { useCallback, useEffect, useRef, useState } from 'react'
import { IPC } from '@shared/ipcChannels'
import type {
  AccuracyResult,
  AppState,
  MetricsSnapshot,
  PatternSpec,
  PatternType,
  PreviewFrame,
  Settings
} from '@shared/types'
import { CalibrationView } from './CalibrationView'
import { LiveView } from './LiveView'
import { SettingsView } from './SettingsView'

type Tab = 'live' | 'calibrate' | 'settings'

const TAB_LABEL: Record<Tab, string> = {
  live: 'Live view',
  calibrate: 'Calibration',
  settings: 'Settings'
}

const STATE_PILL: Record<string, string> = {
  running: 'Overlays on',
  paused: 'Paused',
  safe: 'Safe mode',
  fault: 'Fault',
  idle: 'Off'
}

function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  return raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

function NavIcon(props: { tab: Tab }) {
  if (props.tab === 'live') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <rect x="1.5" y="2.5" width="13" height="9" rx="1.5" />
        <path d="M5.5 14h5" />
      </svg>
    )
  }
  if (props.tab === 'calibrate') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <rect x="2" y="2" width="5" height="5" />
        <rect x="9" y="2" width="5" height="5" />
        <rect x="2" y="9" width="5" height="5" />
        <rect x="9" y="9" width="5" height="5" fill="currentColor" />
      </svg>
    )
  }
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7" />
      <circle cx="10.5" cy="4.5" r="1.6" />
      <circle cx="5.5" cy="11.5" r="1.6" />
    </svg>
  )
}

export function App() {
  const [app, setApp] = useState<AppState | null>(null)
  const [tab, setTab] = useState<Tab>('live')
  const [history, setHistory] = useState<MetricsSnapshot[]>([])
  const [preview, setPreview] = useState<PreviewFrame | null>(null)
  const [accuracy, setAccuracy] = useState<AccuracyResult | null>(null)
  const [pattern, setPattern] = useState<PatternSpec | null>(null)
  const [toast, setToast] = useState<{ text: string; kind: 'info' | 'warn' | 'error' | 'ok'; id: number } | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = useCallback((text: string, kind: 'info' | 'warn' | 'error' | 'ok' = 'info') => {
    setToast({ text, kind, id: Date.now() })
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3600)
  }, [])

  useEffect(() => {
    let alive = true
    const refresh = (): void => {
      window.pseudo
        .invoke(IPC.appGetState)
        .then((state) => {
          if (alive) setApp(state as AppState)
        })
        .catch((error: unknown) => showToast(errorText(error), 'error'))
    }
    refresh()
    const offState = window.pseudo.on(IPC.evtState, (payload) => {
      if (alive) setApp(payload as AppState)
    })
    const offMetrics = window.pseudo.on(IPC.evtMetrics, (payload) => {
      if (!alive) return
      const m = payload as MetricsSnapshot
      setApp((prev) => (prev ? { ...prev, metrics: m } : prev))
      setHistory((prev) => [...prev.slice(-59), m])
    })
    const offPreview = window.pseudo.on(IPC.evtPreview, (payload) => {
      if (alive) setPreview(payload as PreviewFrame)
    })
    const offAccuracy = window.pseudo.on(IPC.evtAccuracy, (payload) => {
      if (alive) setAccuracy(payload as AccuracyResult)
    })
    return () => {
      alive = false
      offState()
      offMetrics()
      offPreview()
      offAccuracy()
      if (toastTimer.current) clearTimeout(toastTimer.current)
    }
  }, [showToast])

  const engineAction = useCallback(
    async (action: 'enable' | 'disable' | 'pause' | 'resume' | 'stop') => {
      try {
        await window.pseudo.invoke(IPC.engineSet, { action })
        if (action === 'stop') showToast('Overlays stopped.', 'ok')
      } catch (error) {
        showToast(errorText(error), 'error')
      }
    },
    [showToast]
  )

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      // Optimistic update keeps sliders responsive; the main process echoes the saved settings.
      setApp((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev))
      try {
        const next = await window.pseudo.invoke(IPC.settingsUpdate, patch)
        setApp((prev) => (prev ? { ...prev, settings: next as Settings } : prev))
      } catch (error) {
        showToast(errorText(error), 'error')
        try {
          const fresh = (await window.pseudo.invoke(IPC.appGetState)) as AppState
          setApp(fresh)
        } catch {
          // Keep current state.
        }
      }
    },
    [showToast]
  )

  const resetSettings = useCallback(async () => {
    try {
      const next = (await window.pseudo.invoke(IPC.settingsReset, {})) as Settings
      setApp((prev) => (prev ? { ...prev, settings: next } : prev))
      showToast('Settings reset to defaults.', 'ok')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }, [showToast])

  const setPatternFor = useCallback(
    async (type: PatternType | null, displayId: string) => {
      try {
        const spec = (await window.pseudo.invoke(IPC.calibrationPattern, { type, displayId })) as PatternSpec | null
        setPattern(spec)
        if (type !== null && spec === null) showToast('That display is no longer available.', 'warn')
      } catch (error) {
        showToast(errorText(error), 'error')
      }
    },
    [showToast]
  )

  const compare = useCallback(async () => {
    try {
      await window.pseudo.invoke(IPC.calibrationCompare, {})
      showToast('Overlays are off for 4 seconds.', 'info')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }, [showToast])

  if (!app) {
    return <div className="loading">Loading PseudoOLED…</div>
  }

  const { engine, settings } = app
  const active = engine.state === 'running' || engine.state === 'paused'
  const pillState = !app.osSupported ? 'fault' : engine.state
  const pillText = !app.osSupported ? 'Unsupported' : (STATE_PILL[engine.state] ?? engine.state)

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <div>
            <div className="brand-name">PseudoOLED</div>
            <div className="brand-sub">deeper blacks · v{app.version}</div>
          </div>
        </div>

        <nav className="nav" aria-label="Sections">
          {(['live', 'calibrate', 'settings'] as Tab[]).map((t) => (
            <button key={t} type="button" aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>
              <span className="nav-icon">
                <NavIcon tab={t} />
              </span>
              {TAB_LABEL[t]}
            </button>
          ))}
        </nav>

        <div className="rail-foot">
          <div className="engine-toggle">
            <div className="engine-toggle-label">
              <strong>Engine</strong>
              <span>{active ? (engine.state === 'paused' ? 'Paused' : 'Running') : 'Off'}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={active}
              aria-label="Engine"
              className="switch"
              disabled={!app.osSupported}
              onClick={() => void engineAction(active ? 'disable' : 'enable')}
            >
              <span className="switch-track" aria-hidden="true" />
            </button>
          </div>
          <p className="rail-note">Overlays darken the image on screen. The LCD backlight stays on and still uses its full power.</p>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-title">
            <h1>{TAB_LABEL[tab]}</h1>
            <span className="status-pill" data-state={pillState}>
              <span className="dot" />
              {pillText}
            </span>
          </div>
          <button type="button" className="btn btn-danger" disabled={engine.state === 'idle'} onClick={() => void engineAction('stop')} title="Clear every overlay and turn capture off">
            Stop overlays
          </button>
        </header>

        <main className="content">
          {tab === 'live' ? (
            <LiveView app={app} history={history} preview={preview} onAction={(a) => void engineAction(a)} />
          ) : null}
          {tab === 'calibrate' ? (
            <CalibrationView app={app} pattern={pattern} accuracy={accuracy} onPattern={(t, d) => void setPatternFor(t, d)} onCompare={() => void compare()} />
          ) : null}
          {tab === 'settings' ? (
            <SettingsView app={app} onUpdate={(p) => void updateSettings(p)} onReset={() => void resetSettings()} onToast={showToast} />
          ) : null}

          <footer className="footer-note">
            <span>PseudoOLED darkens the image with overlays. The LCD backlight stays on.</span>
            <span>Press the emergency shortcut to clear all overlays at any time.</span>
          </footer>
        </main>
      </div>

      {toast ? (
        <div className="toast" role="status" data-kind={toast.kind} key={toast.id}>
          {toast.text}
        </div>
      ) : null}
    </div>
  )
}
