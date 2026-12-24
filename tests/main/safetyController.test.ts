import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SafetyController, type ShortcutRegistry } from '../../src/main/services/safetyController'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pseudo-safety-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function setup(registerOk = true) {
  const registered: string[] = []
  const unregistered: string[] = []
  let callback: (() => void) | null = null
  const shortcuts: ShortcutRegistry = {
    register: (accel, cb) => {
      if (!registerOk) return false
      registered.push(accel)
      callback = cb
      return true
    },
    unregister: (accel) => {
      unregistered.push(accel)
    }
  }
  const events: string[] = []
  const safety = new SafetyController({
    dir,
    shortcuts,
    onEmergencyDisable: (reason) => events.push(reason)
  })
  return { safety, registered, unregistered, events, fire: () => callback?.() }
}

describe('SafetyController', () => {
  it('tracks an unclean session flag', () => {
    const { safety } = setup()
    expect(safety.hadUncleanSession()).toBe(false)
    safety.markActive()
    expect(existsSync(join(dir, 'session.json'))).toBe(true)
    expect(JSON.parse(readFileSync(join(dir, 'session.json'), 'utf8')).active).toBe(true)
    expect(new SafetyController({ dir, shortcuts: { register: () => true, unregister: () => undefined }, onEmergencyDisable: () => undefined }).hadUncleanSession()).toBe(true)
    safety.markClean()
    expect(safety.hadUncleanSession()).toBe(false)
    safety.markClean()
  })

  it('registers the global shortcut and routes the callback to emergency disable', () => {
    const { safety, registered, events, fire } = setup()
    expect(safety.register('CommandOrControl+Alt+Shift+X')).toBe(true)
    expect(registered).toEqual(['CommandOrControl+Alt+Shift+X'])
    expect(safety.isRegistered()).toBe(true)
    expect(safety.registeredShortcut()).toBe('CommandOrControl+Alt+Shift+X')
    safety.markActive()
    fire()
    expect(events).toEqual(['shortcut'])
    expect(safety.hadUncleanSession()).toBe(false)
    expect(safety.isRegistered()).toBe(true)
  })

  it('reports a failed registration without throwing', () => {
    const { safety } = setup(false)
    expect(safety.register('CommandOrControl+Alt+Shift+X')).toBe(false)
    expect(safety.isRegistered()).toBe(false)
    expect(safety.registeredShortcut()).toBeNull()
  })

  it('replaces the shortcut when the accelerator changes', () => {
    const { safety, registered, unregistered } = setup()
    safety.register('A')
    safety.register('B')
    expect(unregistered).toEqual(['A'])
    expect(registered).toEqual(['A', 'B'])
    expect(safety.register('B')).toBe(true)
    expect(registered).toEqual(['A', 'B'])
  })

  it('emergency disable is safe to call repeatedly and does not throw on handler errors', () => {
    const shortcuts: ShortcutRegistry = { register: () => true, unregister: () => undefined }
    let calls = 0
    const safety = new SafetyController({
      dir,
      shortcuts,
      onEmergencyDisable: () => {
        calls++
        throw new Error('handler failed')
      }
    })
    safety.markActive()
    safety.emergencyDisable('shortcut')
    safety.emergencyDisable('tray')
    expect(calls).toBe(2)
    expect(safety.hadUncleanSession()).toBe(false)
  })

  it('dispose unregisters and marks clean', () => {
    const { safety, unregistered } = setup()
    safety.register('X')
    safety.markActive()
    safety.dispose()
    expect(unregistered).toEqual(['X'])
    expect(safety.isRegistered()).toBe(false)
    expect(safety.hadUncleanSession()).toBe(false)
  })
})
