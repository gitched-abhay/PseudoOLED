/** The API the preload exposes to every renderer through contextBridge. */
export interface PseudoApi {
  invoke(channel: string, payload?: unknown): Promise<unknown>
  send(channel: string, payload?: unknown): void
  on(channel: string, listener: (payload: unknown) => void): () => void
}

declare global {
  interface Window {
    pseudo: PseudoApi
  }
}
