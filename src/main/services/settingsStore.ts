import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, SETTINGS_DEBOUNCE_MS } from '@shared/defaults'
import type { Settings } from '@shared/types'
import { mergeSettings, parseSettings, safeParseSettings } from './settingsSchema'
import type { LoggerLike } from './logger'

export interface SettingsStoreOptions {
  dir: string
  debounceMs?: number
  logger?: LoggerLike
  now?: () => number
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * Persists settings as JSON with atomic writes, a backup copy and corrupt-file recovery.
 * Loading never throws: bad files are quarantined and defaults are used instead.
 */
export class SettingsStore {
  private readonly dir: string
  private readonly file: string
  private readonly backup: string
  private readonly debounceMs: number
  private readonly logger?: LoggerLike
  private readonly now: () => number
  private current: Settings = clone(DEFAULT_SETTINGS)
  private timer: NodeJS.Timeout | null = null

  constructor(options: SettingsStoreOptions) {
    this.dir = options.dir
    this.file = join(this.dir, 'settings.json')
    this.backup = join(this.dir, 'settings.bak.json')
    this.debounceMs = options.debounceMs ?? SETTINGS_DEBOUNCE_MS
    this.logger = options.logger
    this.now = options.now ?? (() => Date.now())
    this.current = this.loadFromDisk()
  }

  get(): Settings {
    return clone(this.current)
  }

  update(partial: unknown, writeImmediately = false): Settings {
    const next = mergeSettings(this.current, partial)
    this.current = next
    if (writeImmediately) {
      this.flush()
    } else {
      this.scheduleWrite()
    }
    return clone(this.current)
  }

  reset(): Settings {
    this.current = clone(DEFAULT_SETTINGS)
    this.flush()
    return clone(this.current)
  }

  /** Write pending changes now. */
  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.writeToDisk()
  }

  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  private scheduleWrite(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      this.writeToDisk()
    }, this.debounceMs)
  }

  private loadFromDisk(): Settings {
    if (!existsSync(this.file)) {
      if (existsSync(this.backup)) {
        return this.tryBackup() ?? clone(DEFAULT_SETTINGS)
      }
      return clone(DEFAULT_SETTINGS)
    }
    const result = this.tryRead(this.file)
    if (result) return result
    this.quarantine(this.file)
    const fromBackup = this.tryBackup()
    if (fromBackup) {
      this.logger?.warn('settings: recovered from backup')
      return fromBackup
    }
    this.logger?.warn('settings: falling back to defaults')
    return clone(DEFAULT_SETTINGS)
  }

  private tryBackup(): Settings | null {
    if (!existsSync(this.backup)) return null
    const result = this.tryRead(this.backup)
    if (!result) this.quarantine(this.backup)
    return result
  }

  private tryRead(path: string): Settings | null {
    try {
      const text = readFileSync(path, 'utf8')
      const raw: unknown = JSON.parse(text)
      const parsed = safeParseSettings(raw)
      if (parsed.ok) return parsed.value
      this.logger?.warn('settings: validation failed', { error: parsed.error })
      return null
    } catch (error) {
      this.logger?.warn('settings: read failed', { error: String(error) })
      return null
    }
  }

  private quarantine(path: string): void {
    try {
      const target = join(this.dir, `settings.corrupt-${this.now()}.json`)
      renameSync(path, target)
      this.logger?.warn('settings: quarantined invalid file', { target })
    } catch {
      // Ignore: loading already fell back safely.
    }
  }

  private writeToDisk(): void {
    try {
      mkdirSync(this.dir, { recursive: true })
      const text = JSON.stringify(parseSettings(this.current), null, 2)
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, text, 'utf8')
      renameSync(tmp, this.file)
      copyFileSync(this.file, this.backup)
    } catch (error) {
      this.logger?.error('settings: write failed', { error: String(error) })
    }
  }
}

export { parseSettings }
