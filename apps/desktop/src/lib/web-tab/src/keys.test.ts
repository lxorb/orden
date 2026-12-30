import { describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { defaultKeyFor } from '@orden/editor'
import { BY_ID, SHORTCUTS } from '../../shortcuts/src/api'
import type { Platform } from '../../ui-kit/src/api'
import type { ExtensionsShown } from '../../crate/src/api'
import { appKeyOf, appKeys, cameFromAfter, extensionKeys, focusBeside } from './keys'

function tableOn(platform: Platform) {
  const keys = appKeys(
    SHORTCUTS,
    (id) => {
      const entry = BY_ID.get(id)
      return entry ? defaultKeyFor(entry, platform) : null
    },
    () => true,
    [],
    platform,
  )
  const named = (code: string, held: { ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean } = {}) =>
    keys.some(
      (one) =>
        one.code === code &&
        one.ctrl === (held.ctrl ?? false) &&
        one.shift === (held.shift ?? false) &&
        one.alt === (held.alt ?? false) &&
        one.meta === (held.meta ?? false),
    )
  return { keys, named }
}
describe('the keys a page hands the app', () => {
  test("are the app's own shortcuts, read from its table", () => {
    const { named } = tableOn('win')
    expect(named('KeyO', { ctrl: true })).toBe(true)
    expect(named('KeyP', { ctrl: true, shift: true })).toBe(true)
    expect(named('KeyT', { ctrl: true })).toBe(true)
    expect(named('KeyW', { ctrl: true })).toBe(true)
    expect(named('Tab', { ctrl: true })).toBe(true)
    expect(named('Digit1', { ctrl: true, alt: true })).toBe(true)
    expect(named('ArrowDown', { ctrl: true, alt: true })).toBe(true)
    expect(named('F11', { shift: true })).toBe(true)
    expect(named('KeyL', { ctrl: true, shift: true })).toBe(true)
    expect(named('F5')).toBe(true)
    expect(named('KeyD', { ctrl: true })).toBe(true)
    expect(named('KeyD', { ctrl: true, shift: true })).toBe(true)
    expect(named('KeyS', { ctrl: true, shift: true })).toBe(true)
    expect(named('Space', { ctrl: true })).toBe(true)
    expect(named('KeyH', { ctrl: true })).toBe(true)
    expect(named('Delete', { ctrl: true, shift: true })).toBe(true)
  })
  test.each(['win', 'linux', 'mac'] as const)(
    'and only the two it shares with bold and link wait for the page to leave them unused (%s)',
    (platform) => {
      const yielding = tableOn(platform).keys.filter((one) => one.yields)
      expect(yielding.map((one) => one.code).sort()).toEqual(['KeyB', 'KeyK'])
    },
  )
  test('with Cmd for Mod on a Mac', () => {
    const { named } = tableOn('mac')
    expect(named('KeyO', { meta: true })).toBe(true)
    expect(named('KeyP', { meta: true, shift: true })).toBe(true)
    expect(named('KeyS', { meta: true, shift: true })).toBe(true)
    expect(named('Digit1', { meta: true })).toBe(true)
    expect(named('Tab', { ctrl: true })).toBe(true)
    expect(named('KeyF', { meta: true, ctrl: true, shift: true })).toBe(true)
    expect(named('KeyO', { ctrl: true })).toBe(false)
  })
  test.each(['win', 'linux'] as const)('with Alt+Shift+D, which duplicates the tab (%s)', (platform) => {
    expect(tableOn(platform).named('KeyD', { alt: true, shift: true })).toBe(true)
  })
  test('but leave a Mac page the letter Option and Shift type on D', () => {
    expect(tableOn('mac').named('KeyD', { alt: true, shift: true })).toBe(false)
  })
  test('and leave the page its typing, its editing and the double taps', () => {
    const { keys, named } = tableOn('win')
    expect(named('KeyC', { ctrl: true })).toBe(false)
    expect(named('KeyV', { ctrl: true })).toBe(false)
    expect(named('Escape')).toBe(false)
    expect(keys.every((one) => one.ctrl || one.alt || one.meta || /^F\d+$/.test(one.code))).toBe(true)
    expect(appKeyOf('Shift Shift', 'win')).toBeNull()
    expect(appKeyOf('Alt Alt', 'win')).toBeNull()
    expect(appKeyOf('q', 'win')).toBeNull()
    expect(appKeyOf('Shift-Tab', 'win')).toBeNull()
  })
  test('name the key by where it sits', () => {
    expect(appKeyOf('Mod-Shift-,', 'win')).toEqual({
      key: ',',
      code: 'Comma',
      ctrl: true,
      shift: true,
      alt: false,
      meta: false,
    })
    expect(appKeyOf('Mod-Space', 'mac')).toMatchObject({ key: ' ', code: 'Space', meta: true })
    expect(appKeyOf('Mod-Shift-/', 'linux')).toMatchObject({ code: 'Slash' })
    expect(appKeyOf('Mod-=', 'win')).toMatchObject({ code: 'Equal' })
  })
  test('each once', () => {
    const { keys } = tableOn('win')
    const named = keys.map((one) => `${one.code}:${one.ctrl}:${one.shift}:${one.alt}:${one.meta}`)
    expect(new Set(named).size).toBe(named.length)
  })
})
describe('the keyboard at the ends of a page', () => {
  const app = () =>
    new JSDOM('<button id="more">More</button><div id="slot" tabindex="0"></div><button id="next">Next</button>').window
      .document
  test('goes back to the control before the page as the page lets it go backwards', () => {
    const document = app()
    const slot = document.getElementById('slot')!
    expect(focusBeside(slot, false)?.id).toBe('more')
    expect(document.activeElement?.id).toBe('more')
  })
  test('and on to the control after it as the page lets it go forwards', () => {
    const document = app()
    const slot = document.getElementById('slot')!
    expect(focusBeside(slot, true)?.id).toBe('next')
  })
  test('passing over what cannot take it', () => {
    const document = new JSDOM(
      '<button id="first">First</button><button id="off" disabled>Off</button><div inert><button>Asleep</button></div><div id="slot" tabindex="0"></div>',
    ).window.document
    const slot = document.getElementById('slot')!
    expect(focusBeside(slot, false)?.id).toBe('first')
    expect(focusBeside(slot, true)).toBeNull()
  })
  test('comes into the page at its first stop from before it and its last from after it', () => {
    const document = app()
    const slot = document.getElementById('slot')!
    expect(cameFromAfter(slot, document.getElementById('more'))).toBe(false)
    expect(cameFromAfter(slot, document.getElementById('next'))).toBe(true)
    expect(cameFromAfter(slot, null)).toBe(false)
  })
})
describe('the keyboard handed into a page', () => {
  const script = readFileSync(
    join(import.meta.dirname, '../../../../src-tauri/crates/web/src/keyboard_into.js'),
    'utf8',
  )
  const page = (body: string, last: boolean) => {
    const dom = new JSDOM(body, { runScripts: 'outside-only' })
    dom.window.eval(`globalThis.ordenIntoLast = ${last};\n${script}`)
    const now = dom.window.document.activeElement
    return now === dom.window.document.body ? 'the page' : (now?.id ?? null)
  }
  const body =
    '<a id="skip" href="#" tabindex="-1">Skip</a><input id="field"><button id="go">Go</button><button id="off" disabled>Off</button>'
  test('lands on its first stop coming forwards', () => {
    expect(page(body, false)).toBe('field')
  })
  test('and on its last coming backwards', () => {
    expect(page(body, true)).toBe('go')
  })
  test('in the order its tab indexes ask', () => {
    expect(page('<input id="plain"><button id="early" tabindex="2">Early</button>', false)).toBe('early')
  })
  test('and on the page itself where it has no stop', () => {
    expect(page('<p>Nothing to press</p>', false)).toBe('the page')
  })
})
test("the tabs by number and the essentials' letters are Orden's over a page", () => {
  const taken = appKeys(
    [],
    () => null,
    () => true,
    ['N'],
    'win',
  )
  const held = { ctrl: false, shift: false, alt: false, meta: false, yields: false }
  const tabs = Array.from({ length: 9 }, (_, at) => ({ ...held, ctrl: true, key: `${at + 1}`, code: `Digit${at + 1}` }))
  expect(taken).toEqual([{ ...held, alt: true, key: 'n', code: 'KeyN' }, ...tabs])
})
test('only an extension that is on and runs has its shortcuts taken, each as the key a Mac presses', () => {
  const one = (id: string, enabled: boolean, cannotRun: string | null) =>
    ({ id, enabled, cannotRun, shortcuts: [{ command: 'fill', key: 'Meta-Shift-l' }] }) as ExtensionsShown
  const keys = extensionKeys([one('on', true, null), one('off', false, null), one('old', true, 'old')], 'mac')
  expect(keys).toEqual([
    {
      key: 'l',
      code: 'KeyL',
      ctrl: false,
      shift: true,
      alt: false,
      meta: true,
      extension: { id: 'on', command: 'fill' },
    },
  ])
})
