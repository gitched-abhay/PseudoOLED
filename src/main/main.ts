import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { loadRendererPage } from './appPaths'

// Phase 1 shell: replaced by the full application bootstrap in Phase 5.
function createWindow(): void {
  const win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#000000',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.once('ready-to-show', () => win.show())
  void loadRendererPage(win, 'index')
  win.on('closed', () => {
    if (BrowserWindow.getAllWindows().length === 0) app.quit()
  })
}

void app.whenReady().then(createWindow)
