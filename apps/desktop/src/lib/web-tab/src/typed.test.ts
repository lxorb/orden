import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'

const SCRIPT = readFileSync(join(import.meta.dirname, '../../../../src-tauri/crates/web/src/web_typed.js'), 'utf8')
function told(...events: Record<string, unknown>[]): boolean {
  let said = false
  const heard = new Map<string, (event: Record<string, unknown>) => void>()
  runInNewContext(SCRIPT, {
    ordenTyped: () => (said = true),
    addEventListener: (type: string, hear: (event: Record<string, unknown>) => void) => heard.set(type, hear),
  })
  for (const event of events) heard.get(String(event.type))?.({ isTrusted: true, ...event })
  return said
}
const pressed = (key: string) => ({ type: 'keydown', key })
test('a page moved about in by its keys holds nothing typed, and one a key or a field wrote in does', () => {
  const moves = ['ArrowDown', 'PageDown', 'Home', 'End', 'Tab', 'Escape', 'Shift', ' ']
  expect(told(...moves.map(pressed), { ...pressed('c'), ctrlKey: true })).toBe(false)
  for (const key of ['a', 'é', 'Backspace', 'Delete', 'Enter', 'Process', 'Unidentified'])
    expect([key, told(pressed(key))]).toEqual([key, true])
  expect(told(pressed(' '), { type: 'beforeinput' })).toBe(true)
})
