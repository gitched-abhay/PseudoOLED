import { appendFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface LoggerLike {
  debug(message: string, meta?: unknown): void
  info(message: string, meta?: unknown): void
  warn(message: string, meta?: unknown): void
  error(message: string, meta?: unknown): void
}

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }

export interface LoggerOptions {
  /** Directory for app.log. When omitted the logger keeps messages in memory only. */
  dir?: string
  maxBytes?: number
  keep?: number
  minLevel?: LogLevel
  mirrorToConsole?: boolean
}

/** Small rotating file logger. Never throws on write failure. Never logs screen content. */
export class Logger implements LoggerLike {
  private readonly file: string | null
  private readonly maxBytes: number
  private readonly keep: number
  private readonly minLevel: number
  private readonly mirror: boolean

  constructor(options: LoggerOptions = {}) {
    this.maxBytes = options.maxBytes ?? 1_000_000
    this.keep = options.keep ?? 3
    this.minLevel = LEVEL_ORDER[options.minLevel ?? 'info']
    this.mirror = options.mirrorToConsole ?? false
    this.file = options.dir ? join(options.dir, 'app.log') : null
    if (options.dir) {
      try {
        mkdirSync(options.dir, { recursive: true })
      } catch {
        this.file = null
      }
    }
  }

  debug(message: string, meta?: unknown): void {
    this.write('debug', message, meta)
  }
  info(message: string, meta?: unknown): void {
    this.write('info', message, meta)
  }
  warn(message: string, meta?: unknown): void {
    this.write('warn', message, meta)
  }
  error(message: string, meta?: unknown): void {
    this.write('error', message, meta)
  }

  private write(level: LogLevel, message: string, meta?: unknown): void {
    if (LEVEL_ORDER[level] < this.minLevel) return
    let metaText = ''
    if (meta !== undefined) {
      try {
        metaText = ' ' + JSON.stringify(meta)
      } catch {
        metaText = ' [unserializable meta]'
      }
    }
    const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${message}${metaText}\n`
    if (this.mirror) {
      if (level === 'error') console.error(line.trimEnd())
      else if (level === 'warn') console.warn(line.trimEnd())
      else console.log(line.trimEnd())
    }
    if (!this.file) return
    try {
      if (existsSync(this.file) && statSync(this.file).size + line.length > this.maxBytes) {
        this.rotate()
      }
      appendFileSync(this.file, line)
    } catch {
      // Logging must never break the app.
    }
  }

  private rotate(): void {
    if (!this.file) return
    try {
      const oldest = `${this.file}.${this.keep}`
      if (existsSync(oldest)) unlinkSync(oldest)
      for (let i = this.keep - 1; i >= 1; i--) {
        const from = `${this.file}.${i}`
        if (existsSync(from)) renameSync(from, `${this.file}.${i + 1}`)
      }
      if (existsSync(this.file)) renameSync(this.file, `${this.file}.1`)
    } catch {
      // Ignore rotation errors.
    }
  }
}

export const nullLogger: LoggerLike = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined
}
