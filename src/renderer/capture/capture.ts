import { IPC } from '@shared/ipcChannels'
import { effectiveFps, effectiveLongestEdge, WATCHDOG_MS } from '@shared/defaults'
import { FpsCounter } from '@core/performance/fpsCounter'
import type { AnalysisGeometry } from '@core/coords/coordinateMapper'
import type { CaptureRuntimeConfig, CaptureStartPayload, Rect, RegionFrame, Size } from '@shared/types'
import type { WorkerIn, WorkerOut } from './protocol'

interface Session {
  displayId: string
  stream: MediaStream
  video: HTMLVideoElement
  config: CaptureRuntimeConfig
  boundsDip: Rect
  frameSize: Size
  analysisSize: Size
  seq: number
  busy: boolean
  lastAnalysisAt: number
  effectiveFps: number
  slowStreak: number
  fastStreak: number
  captureFps: FpsCounter
  analysisFps: FpsCounter
  heartbeatTimer: ReturnType<typeof setInterval>
  rvfcHandle: number
  stopped: boolean
}

const sessions = new Map<string, Session>()
const worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' })
const pendingFrames = new Map<string, { seq: number }>()

function configuredFps(config: CaptureRuntimeConfig): number {
  return effectiveFps({ analysisFps: config.analysisFps, lowResourceMode: config.lowResourceMode })
}

function computeAnalysisSize(frameSize: Size, config: CaptureRuntimeConfig): Size {
  const edge = effectiveLongestEdge({
    analysisLongestEdge: config.analysisLongestEdge,
    lowResourceMode: config.lowResourceMode
  })
  const longest = Math.max(frameSize.width, frameSize.height)
  const scale = Math.min(1, edge / Math.max(1, longest))
  return {
    width: Math.max(1, Math.round(frameSize.width * scale)),
    height: Math.max(1, Math.round(frameSize.height * scale))
  }
}

function geometryFor(session: Session): AnalysisGeometry {
  return {
    analysisSize: session.analysisSize,
    captureSize: session.frameSize,
    boundsDip: session.boundsDip,
    scaleFactor: session.boundsDip.width > 0 ? session.frameSize.width / session.boundsDip.width : 1
  }
}

function configureWorker(session: Session): void {
  const msg: WorkerIn = {
    type: 'configure',
    displayId: session.displayId,
    config: session.config,
    geometry: geometryFor(session)
  }
  worker.postMessage(msg)
}

function sendFault(displayId: string, message: string): void {
  window.pseudo.send(IPC.captureFault, { displayId, message })
}

function stopSession(displayId: string): void {
  const session = sessions.get(displayId)
  if (!session) return
  session.stopped = true
  sessions.delete(displayId)
  clearInterval(session.heartbeatTimer)
  try {
    session.video.cancelVideoFrameCallback(session.rvfcHandle)
  } catch {
    // Video may already be torn down.
  }
  for (const track of session.stream.getTracks()) track.stop()
  session.video.srcObject = null
  session.video.remove()
  pendingFrames.delete(displayId)
  worker.postMessage({ type: 'dispose', displayId } satisfies WorkerIn)
}

function failSession(displayId: string, message: string): void {
  stopSession(displayId)
  sendFault(displayId, message)
}

async function processFrame(session: Session): Promise<void> {
  if (session.stopped || session.busy) return
  session.busy = true
  const width = session.analysisSize.width
  const height = session.analysisSize.height
  const seq = ++session.seq
  const tsMs = performance.now()
  try {
    const bitmap = await createImageBitmap(session.video, {
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: 'low'
    })
    if (session.stopped) {
      bitmap.close()
      session.busy = false
      return
    }
    pendingFrames.set(session.displayId, { seq })
    worker.postMessage({ type: 'frame', displayId: session.displayId, seq, tsMs, bitmap } satisfies WorkerIn, [bitmap])
  } catch (error) {
    session.busy = false
    failSession(session.displayId, `Frame grab failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

async function startSession(payload: CaptureStartPayload): Promise<void> {
  const displayId = payload.displayId
  if (sessions.has(displayId)) return
  const video = document.createElement('video')
  video.muted = true
  video.autoplay = true
  video.playsInline = true
  video.style.position = 'fixed'
  video.style.left = '-10px'
  video.style.top = '-10px'
  video.style.width = '1px'
  video.style.height = '1px'
  video.style.opacity = '0'
  document.body.appendChild(video)

  const constraints = {
    audio: false,
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: payload.sourceId,
        minWidth: payload.physical.width,
        maxWidth: payload.physical.width,
        minHeight: payload.physical.height,
        maxHeight: payload.physical.height,
        maxFrameRate: 60
      }
    }
  } as unknown as MediaStreamConstraints

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia(constraints)
  } catch (error) {
    video.remove()
    sendFault(displayId, `Screen capture could not start: ${error instanceof Error ? error.message : String(error)}`)
    return
  }
  if (sessions.has(displayId)) {
    for (const track of stream.getTracks()) track.stop()
    video.remove()
    return
  }

  video.srcObject = stream
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Video stream did not start')), 5000)
      video.onloadedmetadata = () => {
        clearTimeout(timeout)
        resolve()
      }
      video.onerror = () => {
        clearTimeout(timeout)
        reject(new Error('Video element error'))
      }
    })
    await video.play()
  } catch (error) {
    for (const track of stream.getTracks()) track.stop()
    video.srcObject = null
    video.remove()
    sendFault(displayId, `Video stream failed: ${error instanceof Error ? error.message : String(error)}`)
    return
  }

  const frameSize: Size = {
    width: video.videoWidth || payload.physical.width,
    height: video.videoHeight || payload.physical.height
  }
  const session: Session = {
    displayId,
    stream,
    video,
    config: payload.config,
    boundsDip: payload.boundsDip,
    frameSize,
    analysisSize: computeAnalysisSize(frameSize, payload.config),
    seq: 0,
    busy: false,
    lastAnalysisAt: 0,
    effectiveFps: configuredFps(payload.config),
    slowStreak: 0,
    fastStreak: 0,
    captureFps: new FpsCounter(1000),
    analysisFps: new FpsCounter(1000),
    heartbeatTimer: setInterval(() => undefined, 1000),
    rvfcHandle: 0,
    stopped: false
  }
  sessions.set(displayId, session)
  configureWorker(session)

  window.pseudo.send(IPC.captureStarted, { displayId, frameWidth: frameSize.width, frameHeight: frameSize.height })

  const track = stream.getVideoTracks()[0]
  if (track) {
    track.onended = () => {
      if (!session.stopped) failSession(displayId, 'Capture stream ended')
    }
  }
  video.onresize = () => {
    if (session.stopped) return
    const newSize: Size = { width: video.videoWidth, height: video.videoHeight }
    if (
      newSize.width > 0 &&
      newSize.height > 0 &&
      (newSize.width !== session.frameSize.width || newSize.height !== session.frameSize.height)
    ) {
      session.frameSize = newSize
      session.analysisSize = computeAnalysisSize(newSize, session.config)
      configureWorker(session)
    }
  }

  clearInterval(session.heartbeatTimer)
  session.heartbeatTimer = setInterval(() => {
    if (session.stopped) return
    const now = performance.now()
    window.pseudo.send(IPC.captureHeartbeat, {
      displayId,
      captureFps: session.captureFps.sample(now),
      analysisFps: session.analysisFps.sample(now)
    })
  }, Math.min(500, WATCHDOG_MS / 3))

  const onFrame = (): void => {
    if (session.stopped) return
    const now = performance.now()
    session.captureFps.tick(now)
    const interval = 1000 / Math.max(1, session.effectiveFps)
    if (!session.busy && now - session.lastAnalysisAt >= interval) {
      session.lastAnalysisAt = now
      void processFrame(session)
    }
    try {
      session.rvfcHandle = video.requestVideoFrameCallback(onFrame)
    } catch {
      // Stream is closing.
    }
  }
  try {
    session.rvfcHandle = video.requestVideoFrameCallback(onFrame)
  } catch (error) {
    failSession(displayId, `Could not watch video frames: ${String(error)}`)
  }
}

function handleWorkerMessage(msg: WorkerOut): void {
  if (msg.type !== 'result') return
  const session = sessions.get(msg.displayId)
  if (!session) return
  const pending = pendingFrames.get(msg.displayId)
  if (!pending || pending.seq !== msg.seq) return
  pendingFrames.delete(msg.displayId)
  session.busy = false
  session.analysisFps.tick(performance.now())
  const frame: RegionFrame = {
    seq: msg.seq,
    displayId: msg.displayId,
    tsMs: msg.tsMs,
    regions: msg.regions,
    stats: msg.stats,
    processingMs: msg.processingMs
  }
  window.pseudo.send(IPC.captureFrame, frame)

  // Adaptive backoff: lower the analysis rate when processing cannot keep up.
  const interval = 1000 / Math.max(1, session.effectiveFps)
  if (msg.processingMs > interval * 0.95) {
    session.slowStreak++
    session.fastStreak = 0
    if (session.slowStreak >= 5) {
      session.slowStreak = 0
      session.effectiveFps = Math.max(5, Math.floor(session.effectiveFps * 0.75))
    }
  } else if (msg.processingMs < interval * 0.5) {
    session.fastStreak++
    session.slowStreak = 0
    if (session.fastStreak >= 60 && session.effectiveFps < configuredFps(session.config)) {
      session.fastStreak = 0
      session.effectiveFps = Math.min(configuredFps(session.config), session.effectiveFps + 5)
    }
  } else {
    session.slowStreak = 0
    session.fastStreak = 0
  }
}

worker.addEventListener('message', (event: MessageEvent<WorkerOut>) => handleWorkerMessage(event.data))

function onConfig(payload: { displayId: string; config: CaptureRuntimeConfig }): void {
  const session = sessions.get(payload.displayId)
  if (!session) return
  session.config = payload.config
  session.analysisSize = computeAnalysisSize(session.frameSize, payload.config)
  session.effectiveFps = configuredFps(payload.config)
  session.slowStreak = 0
  session.fastStreak = 0
  configureWorker(session)
}

// Chromium on Windows can leave a desktop getUserMedia call pending when a second one starts
// at the same time. Start streams one after another: each setup runs after the previous one
// has a live stream (or has failed).
let startChain: Promise<void> = Promise.resolve()

function enqueueStart(payload: CaptureStartPayload): void {
  startChain = startChain.then(
    () => startSession(payload),
    () => startSession(payload)
  )
}

window.pseudo.on(IPC.captureStart, (payload) => {
  enqueueStart(payload as CaptureStartPayload)
})
window.pseudo.on(IPC.captureStop, (payload) => {
  const displayId = (payload as { displayId?: string } | null)?.displayId
  if (displayId) stopSession(displayId)
})
window.pseudo.on(IPC.captureConfig, (payload) => {
  onConfig(payload as { displayId: string; config: CaptureRuntimeConfig })
})
window.pseudo.on(IPC.captureShutdown, () => {
  for (const id of Array.from(sessions.keys())) stopSession(id)
  worker.terminate()
})

// All listeners are registered: tell main it may send capture:start now.
window.pseudo.send(IPC.captureReady, {})
