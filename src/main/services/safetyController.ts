import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { nullLogger, type LoggerLike } from './logger'

export interface ShortcutRegistry {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
}

export interface SafetyOptions {
  dir: string
  shortcuts: ShortcutRegistry
  onEmergencyDisable: (reason: string) => void
  logger?: LoggerLike
  now?: () => number
}

interface SessionFlag {
  active: boolean
  ts: number
  pid: number
}

/**
 * Emergency disable, global shortcut registration and crash detection.
 * A session flag left behind by an unclean exit forces safe mode on the next start.
 */
export class SafetyController {
  private readonly dir: string
  private readonly file: string
  private readonly shortcuts: ShortcutRegistry
  private readonly onEmergencyDisable: (reason: string) => void
  private readonly logger: LoggerLike
  private readonly now: () => number
  private accel: string | null = null
  private emergencyCount = 0

  constructor(options: SafetyOptions) {
    this.dir = options.dir
    this.file = join(this.dir, 'session.json')
    this.shortcuts = options.shortcuts
    this.onEmergencyDisable = options.onEmergencyDisable
    this.logger = options.logger ?? nullLogger
    this.now = options.now ?? (() => Date.now())
  }

  /** True when the previous run left the session flag behind (crash or forced kill). */
  hadUncleanSession(): boolean {
    if (!existsSync(this.file)) return false
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<SessionFlag>
      return raw.active === true
    } catch {
      return true
    }
  }

  /** Mark that overlays are active. Call when the first overlay appears. */
  markActive(): void {
    try {
      mkdirSync(this.dir, { recursive: true })
      const flag: SessionFlag = { active: true, ts: this.now(), pid: process.pid }
      writeFileSync(this.file, JSON.stringify(flag), 'utf8')
    } catch (error) {
      this.logger.warn('safety: could not write session flag', { error: String(error) })
    }
  }

  /** Mark a clean stop: overlays are gone. */
  markClean(): void {
    try {
      if (existsSync(this.file)) unlinkSync(this.file)
    } catch (error) {
      this.logger.warn('safety: could not remove session flag', { error: String(error) })
    }
  }

  /** Register the global emergency shortcut. Returns false when the system refuses it. */
  register(accelerator: string): boolean {
    if (this.accel === accelerator && this.isRegistered()) return true
    this.unregister()
    try {
      const ok = this.shortcuts.register(accelerator, () => this.emergencyDisable('shortcut'))
      if (ok) {
        this.accel = accelerator
        this.logger.info('safety: emergency shortcut registered', { accelerator })
      } else {
        this.logger.warn('safety: shortcut rejected (already in use?)', { accelerator })
      }
      return ok
    } catch (error) {
      this.logger.error('safety: shortcut registration failed', { accelerator, error: String(error) })
      return false
    }
  }

  unregister(): void {
    if (!this.accel) return
    try {
      this.shortcuts.unregister(this.accel)
    } catch {
      // Ignore.
    }
    this.accel = null
  }

  isRegistered(): boolean {
    return this.accel !== null
  }

  registeredShortcut(): string | null {
    return this.accel
  }

  /** Instant removal of all overlays and pause. Safe to call repeatedly. */
  emergencyDisable(reason: string): void {
    this.emergencyCount++
    this.logger.warn('safety: emergency disable', { reason, count: this.emergencyCount })
    this.markClean()
    try {
      this.onEmergencyDisable(reason)
    } catch (error) {
      this.logger.error('safety: emergency handler failed', { error: String(error) })
    }
  }

  /** Called on normal app exit. */
  dispose(): void {
    this.unregister()
    this.markClean()
  }
}
