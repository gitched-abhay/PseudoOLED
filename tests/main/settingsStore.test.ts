import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SettingsStore } from '../../src/main/services/settingsStore'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { parseSettings } from '../../src/main/services/settingsSchema'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pseudo-settings-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('SettingsStore', () => {
  it('returns defaults on first run', () => {
    const store = new SettingsStore({ dir })
    expect(store.get()).toEqual(DEFAULT_SETTINGS)
    expect(existsSync(join(dir, 'settings.json'))).toBe(false)
  })

  it('persists updates and reloads them', () => {
    const store = new SettingsStore({ dir, debounceMs: 5 })
    store.update({ sensitivity: 0.8, analysisFps: 60 })
    store.flush()
    const store2 = new SettingsStore({ dir })
    expect(store2.get().sensitivity).toBe(0.8)
    expect(store2.get().analysisFps).toBe(60)
    expect(existsSync(join(dir, 'settings.json'))).toBe(true)
    expect(existsSync(join(dir, 'settings.bak.json'))).toBe(true)
    expect(existsSync(join(dir, 'settings.json.tmp'))).toBe(false)
  })

  it('quarantines invalid JSON, restores backup and recovers when backup is valid', () => {
    const store = new SettingsStore({ dir })
    store.update({ sensitivity: 0.9 }, true)
    writeFileSync(join(dir, 'settings.json'), '{ not json', 'utf8')
    const now = Date.now()
    const store2 = new SettingsStore({ dir, now: () => now })
    expect(store2.get().sensitivity).toBe(0.9)
    expect(existsSync(join(dir, `settings.corrupt-${now}.json`))).toBe(true)
  })

  it('falls back to defaults when both files are corrupt', () => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'settings.json'), 'nope', 'utf8')
    writeFileSync(join(dir, 'settings.bak.json'), '[1,2,3]', 'utf8')
    const store = new SettingsStore({ dir })
    expect(store.get()).toEqual(DEFAULT_SETTINGS)
    expect(existsSync(join(dir, 'settings.json'))).toBe(false)
  })

  it('recovers from backup when the main file is missing', () => {
    writeFileSync(join(dir, 'settings.bak.json'), JSON.stringify({ ...DEFAULT_SETTINGS, analysisFps: 15 }), 'utf8')
    const store = new SettingsStore({ dir })
    expect(store.get().analysisFps).toBe(15)
  })

  it('drops unknown keys and rejects out-of-range values', () => {
    const parsed = parseSettings({ ...DEFAULT_SETTINGS, unknownKey: 42 })
    expect('unknownKey' in parsed).toBe(false)
    const store = new SettingsStore({ dir })
    expect(() => store.update({ analysisFps: 500 })).toThrow()
    expect(store.get().analysisFps).toBe(30)
  })

  it('reset restores defaults and writes them', () => {
    const store = new SettingsStore({ dir })
    store.update({ sensitivity: 0.2, lowResourceMode: true }, true)
    const reset = store.reset()
    expect(reset).toEqual(DEFAULT_SETTINGS)
    expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).sensitivity).toBe(0.5)
  })

  it('debounces rapid updates into one write', async () => {
    const store = new SettingsStore({ dir, debounceMs: 20 })
    store.update({ sensitivity: 0.1 })
    store.update({ sensitivity: 0.2 })
    store.update({ sensitivity: 0.3 })
    expect(existsSync(join(dir, 'settings.json'))).toBe(false)
    await new Promise((r) => setTimeout(r, 60))
    expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).sensitivity).toBe(0.3)
  })

  it('rejects non-object updates', () => {
    const store = new SettingsStore({ dir })
    expect(() => store.update('bad')).toThrow()
    expect(() => store.update(null)).toThrow()
  })
})
