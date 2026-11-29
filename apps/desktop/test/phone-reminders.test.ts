import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { PAGE_CALLS, REMINDERS_PLUGIN } from '../src/lib/todo-app/src/alarms'

const TAURI = fileURLToPath(new URL('../src-tauri/', import.meta.url))
const CRATE = join(TAURI, 'crates', 'phone-reminders')
const read = (...path: string[]) => readFileSync(join(...path), 'utf8')
type Entry = string | { identifier: string; platforms?: string[]; windows?: string[]; permissions: string[] }
interface Overlay {
  app?: { security?: { capabilities?: Entry[] } }
  plugins?: Record<string, unknown>
}
const todo = JSON.parse(read(TAURI, 'tauri.todo.conf.json')) as Overlay
const overlays = readdirSync(TAURI).filter((name) => /^tauri\.[a-z]+\.conf\.json$/.test(name))
describe('the iPhone reminders plugin', () => {
  test('is turned on and granted by Orden Todo alone', () => {
    expect(todo.plugins?.[REMINDERS_PLUGIN]).toBeDefined()
    for (const name of [...overlays.filter((one) => one !== 'tauri.todo.conf.json'), 'tauri.conf.json']) {
      expect(read(TAURI, name), name).not.toContain(REMINDERS_PLUGIN)
    }
    for (const name of readdirSync(join(TAURI, 'capabilities'))) {
      expect(read(TAURI, 'capabilities', name), name).not.toContain(REMINDERS_PLUGIN)
    }
  })
  test('grants on the iPhone what the page calls and nothing more', () => {
    const own = (todo.app?.security?.capabilities ?? []).filter(
      (one): one is Exclude<Entry, string> => typeof one !== 'string',
    )
    expect(own).toHaveLength(1)
    expect(own[0]?.platforms).toEqual(['iOS'])
    expect(own[0]?.windows).toEqual(['main'])
    expect(own[0]?.permissions).toEqual(PAGE_CALLS.map((one) => `${REMINDERS_PLUGIN}:allow-${one}`))
  })
  test('leaves Orden Todo every capability file the other apps get', () => {
    const named = (todo.app?.security?.capabilities ?? []).filter((one): one is string => typeof one === 'string')
    const files = readdirSync(join(TAURI, 'capabilities')).map(
      (name) => (JSON.parse(read(TAURI, 'capabilities', name)) as { identifier: string }).identifier,
    )
    expect(named.sort()).toEqual(files.sort())
  })
  test('builds every command the page calls, as a Swift method', () => {
    const commands = /COMMANDS: &\[&str\] = &\[([^\]]*)\]/.exec(read(CRATE, 'src', 'commands.rs'))?.[1] ?? ''
    const swift = read(CRATE, 'ios', 'Sources', 'orden-phone-reminders', 'RemindersPlugin.swift')
    for (const one of PAGE_CALLS) {
      expect(commands).toContain(`"${one}"`)
      expect(swift).toContain(`@objc public func ${one}(_ invoke: Invoke)`)
    }
    expect(read(CRATE, 'Cargo.toml')).toContain(`name = "${REMINDERS_PLUGIN}"`)
  })
  test('is in the iPhone build only', () => {
    const cargo = read(TAURI, 'Cargo.toml')
    expect(cargo).toMatch(/\[target\.'cfg\(target_os = "ios"\)'\.dependencies\]\norden-phone-reminders = /)
    expect(read(TAURI, 'src', 'lib.rs')).toMatch(
      /#\[cfg\(target_os = "ios"\)\]\n\s+let builder = builder\.plugin\(orden_phone_reminders::init\(\)\);/,
    )
    expect(existsSync(join(CRATE, 'plan', 'Tests'))).toBe(true)
  })
})
