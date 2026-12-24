import { join } from 'node:path'

/** Resolve the dev server URL set by electron-vite, or null in a packaged build. */
export function devServerUrl(): string | null {
  return process.env.ELECTRON_RENDERER_URL ?? null
}

/** Load one of the renderer pages (index, overlay, capture, testpattern) into a window. */
export async function loadRendererPage(
  win: { loadURL(url: string): Promise<unknown>; loadFile(path: string): Promise<unknown> },
  page: 'index' | 'overlay' | 'capture' | 'testpattern'
): Promise<void> {
  const dev = devServerUrl()
  if (dev) {
    const base = dev.replace(/\/$/, '')
    await win.loadURL(`${base}/${page}.html`)
  } else {
    await win.loadFile(join(__dirname, '../renderer', `${page}.html`))
  }
}
