import { beforeEach, describe, expect, test, vi } from 'vitest'
import { defaultKeyFor } from '@orden/editor'
import { parseCombination, sameCombination } from '../../ui-kit/src/keys'
import { BROWSER_KEYS, BY_ID, offeredHere, SHORTCUTS, SYSTEM_KEYS } from './registry'
import { presetKeys, PRESETS } from './presets'

vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
let shortcuts: typeof import('./shortcuts.svelte').shortcuts
async function restarted() {
  vi.resetModules()
  const module = await import('./shortcuts.svelte')
  module.shortcuts.restore()
  return module.shortcuts
}
beforeEach(async () => {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
  localStorage.clear()
  shortcuts = await restarted()
})
function onMac() {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' })
  return restarted()
}
const onPlatform = (platform: string, overrides = {}) =>
  Object.create(shortcuts, { platform: { value: platform }, overrides: { value: overrides } }) as typeof shortcuts
function press(
  key: string,
  held: { code?: string; ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean; answered?: boolean } = {},
) {
  let defaultPrevented = !!held.answered
  return {
    key,
    code: held.code,
    ctrlKey: !!held.ctrl,
    metaKey: !!held.meta,
    altKey: !!held.alt,
    shiftKey: !!held.shift,
    get defaultPrevented() {
      return defaultPrevented
    },
    preventDefault: () => (defaultPrevented = true),
  } as unknown as KeyboardEvent
}
const PLATFORMS = ['mac', 'win', 'linux'] as const
const idle = { palette: () => undefined, fullscreen: () => undefined }
const stored = () => JSON.parse(localStorage.getItem('orden:shortcuts') ?? 'null') as unknown
describe('every shortcut there is', () => {
  test('of the app has something to run, and each fixed one says why it cannot be changed', () => {
    expect(SHORTCUTS.filter((one) => (one.scope === 'app' ? !one.run : false)).map((one) => one.id)).toEqual([])
    const fixed = SHORTCUTS.filter((one) => one.scope === 'fixed')
    expect(fixed.length).toBeGreaterThan(0)
    for (const one of fixed) expect(one.why?.(), one.id).toBeTruthy()
  })
  test('holds no Windows or Super key on Windows and Linux, by default or in a keyboard', () => {
    for (const platform of ['win', 'linux'] as const) {
      const windowsKey = (key: string | null) => key !== null && parseCombination(key, platform)?.meta === true
      const defaults = SHORTCUTS.filter((one) => windowsKey(defaultKeyFor(one, platform))).map((one) => one.id)
      const chosen = PRESETS.flatMap((one) => Object.entries(one.keys ?? {}).filter(([, key]) => windowsKey(key)))
      expect([defaults, chosen], platform).toEqual([[], []])
    }
  })
  test('on a Mac, holds Cmd rather than Control unless the entry says what a Mac presses', () => {
    const control = SHORTCUTS.filter(
      (one) => one.mac === undefined && /(^|-)Ctrl-/.test(defaultKeyFor(one, 'mac') ?? ''),
    )
    expect(control.map((one) => one.id)).toEqual([])
    const typed = SHORTCUTS.filter(
      (one) => one.scope !== 'panel' && /^(Alt-)+(Shift-)?[a-z0-9]$/.test(defaultKeyFor(one, 'mac') ?? ''),
    )
    expect(typed.map((one) => one.id)).toEqual([])
  })
  test('that only a desktop has is offered nowhere else', () => {
    expect(['app.new-window', 'app.palette'].map((id) => offeredHere(BY_ID.get(id)!))).toEqual([false, true])
  })
  test.each(PLATFORMS)('starts none on a key the system keeps, under any keyboard (%s)', (platform) => {
    const kept = (id: string, key: string | null) =>
      key && SYSTEM_KEYS[platform].some((held) => sameCombination(held, key, platform)) ? [`${id} on ${key}`] : []
    const defaults = SHORTCUTS.filter((one) => one.scope !== 'fixed')
    expect(defaults.flatMap((one) => kept(one.id, defaultKeyFor(one, platform)))).toEqual([])
    const chosen = PRESETS.flatMap((preset) => Object.entries(presetKeys(preset.id, platform)))
    expect(chosen.flatMap(([id, key]) => kept(id, key))).toEqual([])
  })
  test.each(PLATFORMS)('has a key no browser keeps for the full window and the scratchpad (%s)', (platform) => {
    for (const id of ['app.fill-tab', 'app.scratchpad.alt']) {
      const key = onPlatform(platform).defaultFor(id) ?? ''
      expect(key, id).not.toBe('')
      expect(BROWSER_KEYS.filter((held) => sameCombination(held, key, platform))).toEqual([])
    }
  })
  test.each(PLATFORMS)('never puts two things on one digit through the shift (%s)', (platform) => {
    const digitsOn = (pattern: RegExp) =>
      SHORTCUTS.flatMap((one) => pattern.exec(defaultKeyFor(one, platform) ?? '')?.[1] ?? [])
    const plain = digitsOn(/^Mod-([0-9])$/)
    expect(digitsOn(/^Mod-Shift-([0-9])$/).filter((digit) => plain.includes(digit))).toEqual([])
  })
})
describe('choosing a key', () => {
  test('wins over the default, is put back by resetting it, and can be no key at all', () => {
    shortcuts.set('format.bold', 'Mod-Alt-b')
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-b')
    expect(stored()).toEqual({ set: 'default', own: { 'format.bold': 'Mod-Alt-b' } })
    shortcuts.reset('format.bold')
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-b')
    expect([shortcuts.changed('format.bold'), shortcuts.preset]).toEqual([false, 'default'])
    shortcuts.set('format.bold', null)
    expect(shortcuts.keyFor('format.bold')).toBeNull()
    expect(shortcuts.hint('format.bold')).toBeUndefined()
  })
  test('is refused where it names no key the keyboard has, and the Windows key outside a Mac', () => {
    for (const key of ['Ctrl+Shift+K', 'banana', 'Mod-Shift-ctrl k', 'Mod-k k', 'Meta-Space', 'Ctrl-Meta-k']) {
      expect(shortcuts.refuse(key, 'app.palette'), key).toBe('That is not a key combination.')
    }
    for (const key of ['F5', 'Mod-F13', 'ContextMenu', 'Mod-Space', 'Mod Mod', 'Mod-لا', 'Mod-𝑥']) {
      expect(shortcuts.refuse(key, 'app.palette'), key).toBeNull()
    }
    expect(onPlatform('mac').refuse('Meta-k')).toBeNull()
  })
  test('is refused where it would fire while typing, in the words of the platform', () => {
    for (const key of ['لا', 'k', 'Shift-k', 'Enter', 'Tab', 'Backspace', 'ArrowLeft', 'Home', 'Shift-Enter']) {
      expect(shortcuts.refuse(key, 'app.scratchpad'), key).toBe('Hold Ctrl or Alt as well.')
      expect(onPlatform('mac').refuse(key, 'app.scratchpad'), key).toBe('Hold ⌃, ⌥ or ⌘ as well.')
    }
    for (const key of ['F7', 'Mod-k', 'Mod-Enter']) expect(shortcuts.refuse(key, 'app.scratchpad'), key).toBeNull()
  })
  test('is refused where a key that always cuts, copies or pastes would stop doing so', () => {
    expect(shortcuts.refuse('Mod-c', 'app.palette')).toBe('Ctrl+C already runs Copy.')
    for (const key of ['Mod-x', 'Mod-v', 'Escape']) {
      expect(shortcuts.refuse(key, 'format.bold'), key).toContain('already runs')
    }
    expect(shortcuts.refuse('Mod-Shift-c', 'app.palette')).toBeNull()
  })
  test('but a list’s own row may have a letter or Enter, and so may a row whose own key it is', () => {
    expect(shortcuts.refuse('Enter', 'tree.rename')).toBeNull()
    expect(shortcuts.refuse('Shift-x', 'canvas.tool.rect')).toBeNull()
    expect(shortcuts.refuse('Delete', 'table.delete')).toBeNull()
    expect(shortcuts.refuse('Enter', 'table.delete')).not.toBeNull()
  })
  test('is warned about when the machine underneath usually keeps it', () => {
    const on = (platform: string, key: string | null) => onPlatform(platform).warning(key)
    expect(on('win', 'Alt-F4')).not.toBeNull()
    for (const key of ['Mod-Alt-b', 'Ctrl Ctrl', null]) expect(on('win', key), String(key)).toBeNull()
    for (const key of ['F11', 'Mod-`', 'Ctrl-Space']) expect(on('mac', key), key).not.toBeNull()
    expect(on('mac', 'Mod-Ctrl-f')).toBeNull()
    expect(on('mac', 'Ctrl Ctrl')).toBe('macOS can start dictation with this key too.')
  })
})
describe('what is written down', () => {
  test('keeps an id this version has never heard of', async () => {
    localStorage.setItem('orden:shortcuts', JSON.stringify({ 'from.the.future': 'Mod-9' }))
    ;(await restarted()).set('format.bold', 'Mod-Alt-b')
    expect(stored()).toEqual({ set: 'default', own: { 'from.the.future': 'Mod-9', 'format.bold': 'Mod-Alt-b' } })
  })
  test('survives a file that is nonsense', async () => {
    localStorage.setItem('orden:shortcuts', '{{{')
    expect((await restarted()).keyFor('format.bold')).toBe('Mod-b')
    localStorage.setItem('orden:shortcuts', JSON.stringify({ 'format.bold': 42, 'app.new': null }))
    const shortcuts = await restarted()
    expect([shortcuts.keyFor('format.bold'), shortcuts.keyFor('app.new')]).toEqual(['Mod-b', null])
  })
})
describe('choosing a keyboard', () => {
  test('writes its name and no key, is there after a restart, and the default one empties the keys', async () => {
    shortcuts.set('format.bold', 'Mod-Alt-b')
    shortcuts.choose('obsidian')
    shortcuts = await restarted()
    expect([shortcuts.preset, stored()]).toEqual(['obsidian', { set: 'obsidian', own: {} }])
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-b')
    expect(shortcuts.keyFor('app.note-1')).toBe('Mod-1')
    expect(shortcuts.keyFor('paragraph.heading-1')).toBeNull()
    shortcuts.choose('default')
    expect(shortcuts.overrides).toEqual({})
  })
  test('is Custom as soon as one key is rebound or put back on its own, and that key alone is written down', async () => {
    shortcuts.choose('obsidian')
    shortcuts.set('format.bold', 'Mod-Alt-b')
    shortcuts.reset('app.note-1')
    shortcuts = await restarted()
    expect(stored()).toEqual({ set: 'obsidian', own: { 'format.bold': 'Mod-Alt-b', 'app.note-1': 'default' } })
    const ids = ['format.bold', 'app.note-1', 'app.note-2']
    expect(ids.map((id) => shortcuts.keyFor(id))).toEqual(['Mod-Alt-b', 'Mod-Alt-1', 'Mod-2'])
    expect(shortcuts.preset).toBe('custom')
    expect('app.note-1' in shortcuts.overrides).toBe(false)
  })
  test('reads the maps and the names of an older build', async () => {
    localStorage.setItem('orden:preset', 'vim')
    expect((await restarted()).preset).toBe('default')
    localStorage.setItem('orden:preset', 'custom')
    const whole = { ...presetKeys('notion', 'win'), 'format.bold': 'Mod-Alt-b' }
    localStorage.setItem('orden:shortcuts', JSON.stringify(whole))
    shortcuts = await restarted()
    expect([shortcuts.preset, shortcuts.overrides]).toEqual(['custom', whole])
    shortcuts.set('format.italic', null)
    expect(stored()).toEqual({ set: 'notion', own: { 'format.bold': 'Mod-Alt-b', 'format.italic': null } })
  })
})
describe('the keyboard the account carries', () => {
  test('brings its map and its name, and one this version has never heard of is Custom', () => {
    shortcuts.receive({ preset: 'notion', shortcuts: { 'space.switcher': 'Mod-Ctrl-s' } })
    expect(shortcuts.overrides).toEqual(presetKeys('notion', 'win'))
    expect(stored()).toEqual({ set: 'notion', own: {} })
    shortcuts.receive({ preset: 'emacs', shortcuts: { 'format.bold': 'Mod-Alt-b' } })
    expect([shortcuts.preset, shortcuts.keyFor('format.bold')]).toEqual(['custom', 'Mod-Alt-b'])
  })
  test('is Custom when it brings keys and no name, over a set this machine had', async () => {
    localStorage.setItem('orden:preset', 'notion')
    shortcuts = await restarted()
    shortcuts.receive({ shortcuts: { 'format.bold': 'Mod-Alt-b' } })
    expect([shortcuts.preset, shortcuts.overrides]).toEqual(['custom', { 'format.bold': 'Mod-Alt-b' }])
  })
  test('leaves the one this machine has when the account carries none', () => {
    shortcuts.choose('obsidian')
    shortcuts.receive({ quietMarks: true })
    expect([shortcuts.preset, shortcuts.keyFor('app.note-1')]).toEqual(['obsidian', 'Mod-1'])
  })
})
describe('the left sidebar for somebody who updates from 0.23.4', () => {
  const NOTION = { 'app.sidebar': 'Mod-\\', 'format.clear': null }
  const OBSIDIAN = { 'pane.split-right': 'Mod-\\', 'format.clear': null }
  const VSCODE = {
    'app.sidebar': null,
    'edit.select-all-occurrences': 'Mod-Shift-l',
    'pane.split-right': 'Mod-\\',
    'format.clear': null,
  }
  const both = ['app.sidebar.alt', 'format.bold']
  test.each([
    ['default', {}, both, ['app.sidebar'], ['format.clear'], 'Ctrl+B'],
    ['notion', NOTION, both, [], ['app.sidebar'], 'Ctrl+\\'],
    ['obsidian', OBSIDIAN, both, ['app.sidebar'], ['pane.split-right'], 'Ctrl+B'],
    ['vscode', VSCODE, both, ['edit.select-all-occurrences'], ['pane.split-right'], 'Ctrl+B'],
    ['custom', { 'app.sidebar': 'Mod-Alt-j' }, both, [], ['format.clear'], 'Ctrl+Alt+J'],
    ['custom', { 'app.sidebar': null }, both, [], ['format.clear'], 'Ctrl+B'],
    ['custom', { 'app.sidebar.alt': 'Mod-Alt-j' }, ['format.bold'], ['app.sidebar'], ['format.clear'], 'Ctrl+Alt+J'],
    ['custom', { 'app.sidebar.alt': null }, ['format.bold'], ['app.sidebar'], ['format.clear'], 'Ctrl+Shift+L'],
    ['custom', { 'app.sidebar': null, 'app.sidebar.alt': null }, ['format.bold'], [], ['format.clear'], undefined],
  ])('%s with %j keeps every key, and shows one that works', async (preset, stored, onB, onL, onSlash, shown) => {
    localStorage.setItem('orden:preset', preset)
    localStorage.setItem('orden:shortcuts', JSON.stringify(stored))
    const shortcuts = await restarted()
    const on = (key: string) =>
      SHORTCUTS.filter((one) => !one.contextual && shortcuts.keyFor(one.id) === key).map((one) => one.id)
    expect([on('Mod-b'), on('Mod-Shift-l'), on('Mod-\\')]).toEqual([onB, onL, onSlash])
    expect(shortcuts.hint('app.sidebar')).toBe(shown)
  })
})
describe('Spaces for somebody who updates from 0.23.4', () => {
  test.each([
    ['default', {}, 'space.switcher', 'space.switcher.alt', 'Ctrl+Shift+S'],
    ['notion', { 'format.strikethrough': 'Mod-Shift-s' }, 'space.switcher', undefined, 'Ctrl+Space'],
    ['custom', { 'space.switcher': null }, undefined, 'space.switcher.alt', 'Ctrl+Shift+S'],
    ['custom', { 'space.switcher': 'Mod-Alt-q' }, undefined, 'space.switcher.alt', 'Ctrl+Alt+Q'],
    ['custom', { 'app.graph': 'Mod-Shift-s' }, 'space.switcher', 'app.graph', 'Ctrl+Space'],
  ])('%s with %j keeps every key, and shows one that opens them', async (preset, stored, onSpace, onS, shown) => {
    localStorage.setItem('orden:preset', preset)
    localStorage.setItem('orden:shortcuts', JSON.stringify(stored))
    const shortcuts = await restarted()
    expect(shortcuts.commandOn(press(' ', { ctrl: true, code: 'Space' }))?.id).toBe(onSpace)
    expect(shortcuts.commandOn(press('S', { ctrl: true, shift: true, code: 'KeyS' }))?.id).toBe(onS)
    expect(shortcuts.hint('space.switcher')).toBe(shown)
  })
})
describe('two shortcuts on one key', () => {
  const holders = (id: string, key: string) => shortcuts.conflicts(id, key).map((one) => one.id)
  test('counts across the app and the editor as the keys are now, but for a key the two share on purpose', () => {
    expect(holders('app.new', 'Mod-b')).toEqual(['app.sidebar.alt', 'format.bold'])
    expect(holders('app.sidebar.alt', 'Mod-b')).toEqual([])
    expect(holders('format.link', 'Mod-k')).toEqual([])
    shortcuts.set('app.palette.open', 'Mod-Alt-j')
    expect([holders('app.new', 'Mod-o'), holders('app.new', 'Mod-Alt-j')]).toEqual([[], ['app.palette.open']])
  })
  test('counts the contextual ones that answer in the same place, and no others', () => {
    expect(holders('canvas.nudge.up', 'ArrowUp')).toEqual([])
    expect(holders('app.new', 'ArrowDown')).toEqual([])
    expect(holders('table.below', 'ArrowUp')).toEqual(['table.above'])
    expect(holders('canvas.tool.rect', 'c')).toEqual(['canvas.tool.text'])
  })
  test('is won by the key somebody chose, over one a command starts on', () => {
    const dot = press('.', { ctrl: true, code: 'Period' })
    expect(shortcuts.commandOn(dot)?.id).toBe('app.right-sidebar')
    shortcuts.set('app.zoom-reset', 'Mod-.')
    expect(shortcuts.commandOn(dot)?.id).toBe('app.zoom-reset')
  })
  test.each(PLATFORMS)('finds no two rows on one key as the keys ship, under any keyboard (%s)', (platform) => {
    for (const preset of PRESETS) {
      const one = onPlatform(platform, presetKeys(preset.id, platform))
      const clashes = SHORTCUTS.filter((row) => row.scope !== 'fixed').flatMap((row) => {
        const key = one.keyFor(row.id)
        return key ? one.conflicts(row.id, key).map((other) => `${row.id} and ${other.id} on ${key}`) : []
      })
      expect(clashes, preset.id).toEqual([])
    }
  })
})
describe('the keyboard', () => {
  test('runs what the key is bound to, unless a surface has answered it', () => {
    let opened = 0
    const context = { palette: () => opened++, fullscreen: () => undefined }
    expect(shortcuts.handle(press('o', { ctrl: true, code: 'KeyO', answered: true }), context)).toBe(false)
    expect(opened).toBe(0)
    expect(shortcuts.handle(press('o', { ctrl: true, code: 'KeyO' }), context)).toBe(true)
    expect(opened).toBe(1)
  })
  test('leaves a key bound to what only the desktop app does to the browser', () => {
    const closeWindow = press('W', { ctrl: true, shift: true, code: 'KeyW' })
    expect(shortcuts.handle(closeWindow, idle)).toBe(false)
    expect(closeWindow.defaultPrevented).toBe(false)
  })
  test('does not read a list’s own keys off the window', () => {
    shortcuts.set('app.palette', 'Mod-a')
    expect(shortcuts.commandOn(press('a', { ctrl: true, code: 'KeyA' }))?.id).toBe('app.palette')
  })
  test('goes to a tab on Alt and a digit, but never on AltGr or while an input method composes', () => {
    const digit = (one: number) => press(String(one), { alt: true, code: `Digit${one}` })
    for (const one of [1, 3, 9, 0]) expect(shortcuts.handle(digit(one), idle), `Alt+${one}`).toBe(true)
    expect(shortcuts.handle(press('@', { ctrl: true, alt: true, code: 'Digit2' }), idle)).toBe(false)
    expect(shortcuts.handle(press('2', { ctrl: true, alt: true, code: 'Digit2' }), idle)).toBe(true)
    expect(shortcuts.handle(Object.assign(digit(3), { keyCode: 229 }), idle)).toBe(false)
  })
})
describe('what a reader is shown', () => {
  test('is the key written the way this machine writes it, and none in a button on a touch screen', async () => {
    expect(shortcuts.hint('app.new')).toBe('Ctrl+Alt+N')
    const { viewport } = await import('../../ui-kit/src/api')
    const touch = vi.spyOn(viewport, 'touch', 'get').mockReturnValue(false)
    expect(shortcuts.keys('app.new')).toBe('Ctrl+Alt+N')
    touch.mockReturnValue(true)
    expect(shortcuts.keys('app.new')).toBeUndefined()
    touch.mockRestore()
    expect((await onMac()).hint('app.new')).toBe('⌥⌘N')
  })
})
describe('on a Mac', () => {
  test('a digit with Shift and a letter with Option are read by the key, not by what they type', async () => {
    const shortcuts = await onMac()
    const shift = (digit: string) => press(digit === '1' ? '!' : '@', { code: `Digit${digit}`, shift: true })
    expect(shortcuts.pressed('canvas.fit', shift('1'))).toBe(true)
    expect(shortcuts.pressed('canvas.frame', shift('2'))).toBe(true)
    expect(shortcuts.pressed('canvas.fit', shift('2'))).toBe(false)
    expect(shortcuts.pressed('canvas.fit', press('1', { code: 'Digit1' }))).toBe(false)
    expect(shortcuts.pressed('palette.scope', press('å', { code: 'KeyA', alt: true }))).toBe(true)
    expect(shortcuts.pressed('palette.scope', press('a', { code: 'KeyA' }))).toBe(false)
  })
  test('the file list deletes on Cmd+Backspace and never on a bare one', async () => {
    const shortcuts = await onMac()
    const deletes = (event: KeyboardEvent) =>
      shortcuts.pressed('tree.delete', event) || shortcuts.pressed('tree.delete.alt', event)
    const keys = ['Backspace', 'Delete']
    expect(keys.map((key) => deletes(press(key)))).toEqual([false, false])
    expect(keys.map((key) => deletes(press(key, { meta: true })))).toEqual([true, true])
  })
})
