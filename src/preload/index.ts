import { contextBridge, ipcRenderer } from 'electron'
import { isAllowedChannel } from '@shared/ipcChannels'
import type { PseudoApi } from '@shared/api'

const api: PseudoApi = {
  invoke(channel: string, payload?: unknown): Promise<unknown> {
    if (!isAllowedChannel(channel)) return Promise.reject(new Error(`Blocked channel: ${channel}`))
    return ipcRenderer.invoke(channel, payload)
  },
  send(channel: string, payload?: unknown): void {
    if (!isAllowedChannel(channel)) return
    ipcRenderer.send(channel, payload)
  },
  on(channel: string, listener: (payload: unknown) => void): () => void {
    if (!isAllowedChannel(channel)) return () => undefined
    const wrapped = (_event: Electron.IpcRendererEvent, payload: unknown): void => listener(payload)
    ipcRenderer.on(channel, wrapped)
    return () => {
      ipcRenderer.removeListener(channel, wrapped)
    }
  }
}

contextBridge.exposeInMainWorld('pseudo', api)
