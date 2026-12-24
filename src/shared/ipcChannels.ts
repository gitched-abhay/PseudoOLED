export const IPC = {
  appGetState: 'app:getState',
  appOpenLogs: 'app:openLogs',
  appShutdown: 'app:shutdown',
  settingsUpdate: 'settings:update',
  settingsReset: 'settings:reset',
  engineSet: 'engine:set',
  calibrationPattern: 'calibration:pattern',
  calibrationCompare: 'calibration:compare',

  captureReady: 'capture:ready',
  captureStart: 'capture:start',
  captureStop: 'capture:stop',
  captureConfig: 'capture:config',
  captureFrame: 'capture:frame',
  captureHeartbeat: 'capture:heartbeat',
  captureFault: 'capture:fault',
  captureStarted: 'capture:started',
  captureShutdown: 'capture:shutdown',

  overlayFrame: 'overlay:frame',
  overlayClear: 'overlay:clear',

  testpatternSet: 'testpattern:set',
  testpatternClose: 'testpattern:close',

  evtState: 'evt:state',
  evtMetrics: 'evt:metrics',
  evtPreview: 'evt:preview',
  evtSettings: 'evt:settings',
  evtToast: 'evt:toast',
  evtAccuracy: 'evt:accuracy'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]

const ALL_CHANNELS = new Set<string>(Object.values(IPC))

export function isAllowedChannel(channel: string): channel is IpcChannel {
  return ALL_CHANNELS.has(channel)
}
