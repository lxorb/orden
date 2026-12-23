import { beforeEach, describe, expect, test, vi } from 'vitest'
import {
  type BindingSpec,
  defaultKeyFor,
  imageBindings,
  itemStartBindings,
  ordenBindings,
  standardBindings,
  tableBindings,
} from '@orden/editor'
import { parseCombination, sameCombination } from '../../ui-kit/src/keys'
import { BROWSER_KEYS, SYSTEM_KEYS } from './registry'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
let registry: typeof import('./shortcuts.svelte')
let shortcuts: typeof registry.shortcuts
await Promise.all([
  import('./shortcuts.svelte'),
  import('../../modes/src/api'),
  import('../../commands/src/api'),
  import('../../native-menu/src/api').then((one) => one.appMenuRows()),
])
const { PRESETS, presetById } = await import('./presets')
const keyboard = (id: string) => {
  const found = presetById(id)
  if (!found) throw new Error(`no keyboard called ${id}`)
  return found
}
async function restarted() {
  vi.resetModules()
  const module = await import('./shortcuts.svelte')
  module.shortcuts.restore()
  return module
}
beforeEach(async () => {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
  localStorage.clear()
  registry = await restarted()
  shortcuts = registry.shortcuts
})
async function onMac() {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' })
  return restarted()
}
const found = (id: string) => registry.SHORTCUTS.find((one) => one.id === id)!
const onPlatform = (platform: string) => {
  const one = Object.create(shortcuts) as typeof shortcuts
  Object.defineProperty(one, 'platform', { value: platform })
  return one
}
function press(
  key: string,
  held: {
    code?: string
    ctrl?: boolean
    meta?: boolean
    alt?: boolean
    shift?: boolean
    answered?: boolean
  } = {},
) {
  return {
    key,
    code: held.code,
    ctrlKey: !!held.ctrl,
    metaKey: !!held.meta,
    altKey: !!held.alt,
    shiftKey: !!held.shift,
    defaultPrevented: !!held.answered,
    preventDefault: () => undefined,
  } as unknown as KeyboardEvent
}
const PLATFORMS = ['mac', 'win', 'linux'] as const
const EDITOR = [...ordenBindings, ...standardBindings, ...tableBindings, ...imageBindings, ...itemStartBindings]
const idle = { palette: () => undefined, fullscreen: () => undefined }
describe('every shortcut there is', () => {
  test.each([
    ['the markdown bindings', ordenBindings],
    ['the ones taken over from CodeMirror', standardBindings],
    ['the table bindings', tableBindings],
    ['the picture bindings', imageBindings],
    ['the bindings at hidden marks', itemStartBindings],
  ])('covers %s', (_name, specs: BindingSpec[]) => {
    const missing = specs.filter((spec) => !registry.SHORTCUTS.some((one) => one.id === spec.id))
    expect(missing.map((spec) => spec.id)).toEqual([])
  })
  test('gives every one of them a name of its own rather than its id', () => {
    const unnamed = registry.SHORTCUTS.filter((one) => one.label() === one.id)
    expect(unnamed.map((one) => one.id)).toEqual([])
  })
  test('gives every app-level one something to run', () => {
    const idle = registry.SHORTCUTS.filter((one) => one.scope === 'app' && !one.run)
    expect(idle.map((one) => one.id)).toEqual([])
  })
  test('holds no Windows or Super key on Windows and Linux, by default or in a keyboard', () => {
    const windowsKey = (key: string | null, platform: 'win' | 'linux') =>
      key !== null && parseCombination(key, platform)?.meta === true
    for (const platform of ['win', 'linux'] as const) {
      const defaults = [...registry.SHORTCUTS, ...EDITOR].filter((one) =>
        windowsKey(defaultKeyFor(one, platform), platform),
      )
      expect(
        defaults.map((one) => one.id),
        platform,
      ).toEqual([])
      for (const preset of PRESETS) {
        const held = Object.entries(preset.keys).filter(([, key]) => windowsKey(key, platform))
        expect(held, `${preset.id} on ${platform}`).toEqual([])
      }
    }
  })
  test('on a Mac, holds Cmd rather than Control unless the entry says what a Mac presses', () => {
    const everywhere = new Set(['app.quick-add'])
    const control = registry.SHORTCUTS.filter((one) => {
      const key = defaultKeyFor(one, 'mac')
      return key !== null && /(^|-)Ctrl-/.test(key) && one.mac === undefined
    })
    expect(control.map((one) => one.id).filter((id) => !everywhere.has(id))).toEqual([])
    const typed = registry.SHORTCUTS.filter((one) => {
      const key = defaultKeyFor(one, 'mac')
      return one.scope !== 'panel' && key !== null && /^(Alt-)+(Shift-)?[a-z0-9]$/.test(key)
    })
    expect(typed.map((one) => `${one.id} ${String(defaultKeyFor(one, 'mac'))}`)).toEqual([])
  })
  test('offers nothing only a desktop has where there is no desktop', async () => {
    const { runnable } = await import('./registry')
    expect(runnable('app.new-window')).toBe(false)
    expect(runnable('app.palette')).toBe(true)
  })
  test('says why each fixed key cannot be changed', () => {
    const fixed = registry.SHORTCUTS.filter((one) => one.scope === 'fixed')
    expect(fixed.length).toBeGreaterThan(0)
    for (const one of fixed) expect(one.why?.(), one.id).toBeTruthy()
  })
  test('starts each on the key the editor installs it with', () => {
    for (const spec of EDITOR) {
      for (const platform of PLATFORMS) {
        expect(defaultKeyFor(found(spec.id), platform), spec.id).toBe(defaultKeyFor(spec, platform))
      }
    }
  })
  test.each(PLATFORMS)('starts none on a key the system keeps, under any keyboard (%s)', async (platform) => {
    const { presetKeys } = await import('./preset-ids')
    const kept = (id: string, key: string | null) =>
      key && SYSTEM_KEYS[platform].some((held) => sameCombination(held, key, platform)) ? [`${id} on ${key}`] : []
    const defaults = registry.SHORTCUTS.filter((one) => one.scope !== 'fixed')
    expect(defaults.flatMap((one) => kept(one.id, defaultKeyFor(one, platform)))).toEqual([])
    for (const preset of PRESETS) {
      const keys = Object.entries(presetKeys(preset, platform))
      expect(
        keys.flatMap(([id, key]) => kept(id, key)),
        preset.id,
      ).toEqual([])
    }
  })
  test('has a key no browser keeps for the full window and the scratchpad', () => {
    for (const id of ['app.fill-tab', 'app.scratchpad.alt']) {
      for (const platform of PLATFORMS) {
        const key = defaultKeyFor(found(id), platform)
        expect(key, id).not.toBeNull()
        expect(
          BROWSER_KEYS.some((held) => sameCombination(held, key ?? '', platform)),
          id,
        ).toBe(false)
      }
    }
  })
  test.each(PLATFORMS)('never puts two things on one digit through the shift (%s)', (platform) => {
    const digitsOn = (pattern: RegExp) =>
      new Map(
        registry.SHORTCUTS.flatMap((one) => {
          const key = defaultKeyFor(one, platform)
          const digit = key === null ? undefined : pattern.exec(key)?.[1]
          return digit ? [[digit, `${one.id} on ${key ?? ''}`] as const] : []
        }),
      )
    const plain = digitsOn(/^Mod-([0-9])$/)
    const guilty = [...digitsOn(/^Mod-Shift-([0-9])$/)]
      .filter(([digit]) => plain.has(digit))
      .map(([digit, said]) => `${said} fires ${plain.get(digit) ?? ''} as well`)
    expect(guilty).toEqual([])
  })
})
describe('choosing a key', () => {
  test('wins over the default, is put back by resetting it, and can be no key at all', () => {
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-b')
    shortcuts.set('format.bold', 'Mod-Alt-b')
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-b')
    shortcuts.reset('format.bold')
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-b')
    expect(shortcuts.changed('format.bold')).toBe(false)
    shortcuts.set('format.bold', null)
    expect(shortcuts.keyFor('format.bold')).toBeNull()
    expect(shortcuts.hint('format.bold')).toBeUndefined()
  })
  test('is refused where it holds the Windows key, outside a Mac', () => {
    const on = (platform: string, key: string) => onPlatform(platform).refuse(key)
    for (const platform of ['win', 'linux']) {
      expect(on(platform, 'Meta-Space'), platform).not.toBeNull()
      expect(on(platform, 'Ctrl-Meta-k'), platform).not.toBeNull()
    }
    expect(on('mac', 'Meta-k')).toBeNull()
  })
  test('is refused where it names no key the keyboard has', () => {
    for (const key of ['Ctrl+Shift+K', 'banana', 'Mod-Shift-ctrl k', 'Mod-k k']) {
      expect(shortcuts.refuse(key, 'app.palette'), key).toBe('That is not a key combination.')
    }
    for (const key of ['F5', 'Mod-F13', 'ContextMenu', 'Mod-Space', 'Mod Mod', 'Mod-لا', 'Mod-𝑥']) {
      expect(shortcuts.refuse(key, 'app.palette'), key).toBeNull()
    }
  })
  test('is refused where it would fire while typing', () => {
    expect(shortcuts.refuse('لا')).not.toBeNull()
    expect(shortcuts.refuse('k')).not.toBeNull()
    expect(shortcuts.refuse('Shift-k')).not.toBeNull()
    expect(shortcuts.refuse('F7')).toBeNull()
    expect(shortcuts.refuse('Mod-k')).toBeNull()
  })
  test('is refused for an app key where the key is one typing needs', () => {
    for (const key of ['Enter', 'Tab', 'Backspace', 'Delete', 'ArrowLeft', 'Home', 'Shift-Enter']) {
      expect(shortcuts.refuse(key, 'app.scratchpad'), key).not.toBeNull()
    }
    expect(shortcuts.refuse('Mod-Enter', 'app.scratchpad')).toBeNull()
  })
  test('is refused where a key that always cuts, copies or pastes would stop doing so', () => {
    for (const key of ['Mod-c', 'Mod-x', 'Mod-v']) {
      expect(shortcuts.refuse(key, 'app.palette'), key).toContain('already runs')
      expect(shortcuts.refuse(key, 'format.bold'), key).toContain('already runs')
    }
    expect(shortcuts.refuse('Mod-c', 'app.palette')).toContain('Copy')
    expect(shortcuts.refuse('Mod-Shift-c', 'app.palette')).toBeNull()
    expect(shortcuts.refuse('Escape', 'app.palette')).toContain('already runs')
  })
  test('but a list’s own row may have a letter or Enter, where nobody is typing', () => {
    expect(shortcuts.refuse('Enter', 'tree.rename')).toBeNull()
    expect(shortcuts.refuse('r', 'canvas.tool.rect')).toBeNull()
    expect(shortcuts.refuse('Shift-x', 'canvas.tool.rect')).toBeNull()
    expect(shortcuts.refuse('k', 'format.bold')).not.toBeNull()
  })
  test('and so may a row whose own key it is', () => {
    expect(shortcuts.refuse('Delete', 'table.delete')).toBeNull()
    expect(shortcuts.refuse('Enter', 'image.edit')).toBeNull()
    expect(shortcuts.refuse('Enter', 'table.delete')).not.toBeNull()
  })
  test('and the refusal names the keys the way the platform does', () => {
    const on = (platform: string) => onPlatform(platform).refuse('k')
    expect(on('mac')).toBe('Hold ⌃, ⌥ or ⌘ as well.')
    expect(on('win')).toBe('Hold Ctrl or Alt as well.')
    expect(on('linux')).toBe('Hold Ctrl or Alt as well.')
  })
  test('is warned about when the machine underneath usually keeps it', () => {
    const on = (platform: string, key: string | null) => onPlatform(platform).warning(key)
    expect(on('win', 'Alt-F4')).not.toBeNull()
    expect(on('win', 'Mod-Alt-b')).toBeNull()
    expect(on('win', null)).toBeNull()
    for (const key of ['F11', 'Mod-`', 'Ctrl-Space', 'Mod-Shift-Space', 'Mod-Ctrl-q', 'Ctrl-ArrowLeft']) {
      expect(on('mac', key), key).not.toBeNull()
    }
    expect(on('mac', 'Mod-Ctrl-f')).toBeNull()
    expect(on('mac', 'Ctrl Ctrl')).toBe('macOS can start dictation with this key too.')
    expect(on('win', 'Ctrl Ctrl')).toBeNull()
  })
})
describe('what is written down', () => {
  test('is only what differs from the defaults', () => {
    shortcuts.set('format.bold', 'Mod-Alt-b')
    expect(JSON.parse(localStorage.getItem('orden:shortcuts')!)).toEqual({
      'format.bold': 'Mod-Alt-b',
    })
  })
  test('lets a default that changed later reach the reader', async () => {
    localStorage.setItem('orden:shortcuts', JSON.stringify({ 'format.bold': 'Mod-Alt-b' }))
    const { shortcuts } = await restarted()
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-b')
    const italic = ordenBindings.find((one) => one.id === 'format.italic')
    if (!italic) throw new Error('the editor no longer binds format.italic')
    expect(shortcuts.keyFor('format.italic')).toBe(defaultKeyFor(italic, 'win'))
  })
  test('keeps an id this version has never heard of', async () => {
    localStorage.setItem('orden:shortcuts', JSON.stringify({ 'from.the.future': 'Mod-9' }))
    const { shortcuts } = await restarted()
    shortcuts.set('format.bold', 'Mod-Alt-b')
    expect(JSON.parse(localStorage.getItem('orden:shortcuts')!)).toEqual({
      'from.the.future': 'Mod-9',
      'format.bold': 'Mod-Alt-b',
    })
  })
  test('survives a file that is nonsense', async () => {
    localStorage.setItem('orden:shortcuts', '{{{')
    expect((await restarted()).shortcuts.keyFor('format.bold')).toBe('Mod-b')
    localStorage.setItem('orden:shortcuts', JSON.stringify({ 'format.bold': 42, 'app.new': null }))
    const { shortcuts } = await restarted()
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-b')
    expect(shortcuts.keyFor('app.new')).toBeNull()
  })
  test('comes back from the account', () => {
    shortcuts.receive({ shortcuts: { 'format.bold': 'Mod-Alt-b' } })
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-b')
    expect(JSON.parse(localStorage.getItem('orden:shortcuts')!)).toEqual({
      'format.bold': 'Mod-Alt-b',
    })
  })
  test('is left alone by an account that carries none', () => {
    shortcuts.set('format.bold', 'Mod-Alt-b')
    shortcuts.receive({ vim: true })
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-b')
  })
})
describe('choosing a keyboard', () => {
  test('rewrites the whole map rather than adding to it, and the default one empties it', () => {
    shortcuts.set('format.bold', 'Mod-Alt-b')
    shortcuts.choose(keyboard('obsidian'))
    expect(shortcuts.preset).toBe('obsidian')
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-b')
    expect(shortcuts.keyFor('app.note-1')).toBe('Mod-1')
    expect(shortcuts.keyFor('paragraph.heading-1')).toBeNull()
    shortcuts.choose(keyboard('default'))
    expect(shortcuts.overrides).toEqual({})
    expect(shortcuts.keyFor('paragraph.heading-1')).toBe('Mod-1')
  })
  test('leaves modal editing alone, which only the Vim keys switch holds', async () => {
    const { modes } = await import('../../modes/src/api')
    for (const vim of [true, false]) {
      modes.set('vim', vim)
      for (const id of ['default', 'notion', 'obsidian', 'vscode']) {
        shortcuts.choose(keyboard(id))
        expect(modes.vim, id).toBe(vim)
      }
      shortcuts.set('format.bold', 'Alt-b')
      expect(modes.vim).toBe(vim)
    }
  })
  test('reads the Vim keyboard of before as the default keys', async () => {
    localStorage.setItem('orden:preset', 'vim')
    expect((await restarted()).shortcuts.preset).toBe('default')
  })
  test('is remembered across a restart', async () => {
    registry.shortcuts.choose(keyboard('obsidian'))
    const { shortcuts } = await restarted()
    expect(shortcuts.preset).toBe('obsidian')
    expect(shortcuts.keyFor('app.note-1')).toBe('Mod-1')
  })
  test('is Custom as soon as one key is rebound or put back on its own', () => {
    shortcuts.choose(keyboard('obsidian'))
    shortcuts.set('format.bold', 'Mod-Alt-b')
    expect(shortcuts.preset).toBe('custom')
    shortcuts.choose(keyboard('obsidian'))
    shortcuts.reset('app.note-1')
    expect(shortcuts.preset).toBe('custom')
  })
  test('is Custom for a map written by an older build', async () => {
    localStorage.setItem('orden:shortcuts', JSON.stringify({ 'format.bold': 'Mod-Alt-b' }))
    expect((await restarted()).shortcuts.preset).toBe('custom')
    localStorage.setItem('orden:shortcuts', '{}')
    expect((await restarted()).shortcuts.preset).toBe('default')
  })
})
describe('the keyboard the account carries', () => {
  test('brings the name along with the map', () => {
    shortcuts.receive({ preset: 'notion', shortcuts: { 'format.code': 'Mod-e' } })
    expect(shortcuts.preset).toBe('notion')
    expect(shortcuts.keyFor('format.code')).toBe('Mod-e')
    expect(localStorage.getItem('orden:preset')).toBe('notion')
  })
  test('reads a name this version has never heard of as Custom', () => {
    shortcuts.receive({ preset: 'emacs', shortcuts: { 'format.bold': 'Mod-Alt-b' } })
    expect(shortcuts.preset).toBe('custom')
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-b')
  })
  test('keeps the one this machine has when the account carries none', () => {
    shortcuts.choose(keyboard('obsidian'))
    shortcuts.receive({ vim: true })
    expect(shortcuts.preset).toBe('obsidian')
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
    const { shortcuts, SHORTCUTS } = await restarted()
    const on = (key: string) =>
      SHORTCUTS.filter((one) => !one.contextual && shortcuts.keyFor(one.id) === key).map((one) => one.id)
    expect([on('Mod-b'), on('Mod-Shift-l'), on('Mod-\\')]).toEqual([onB, onL, onSlash])
    expect(shortcuts.hint('app.sidebar')).toBe(shown)
  })
})
describe('two shortcuts on one key', () => {
  test('counts across the app and the editor, but for a key the two share on purpose', () => {
    expect(shortcuts.conflicts('app.new', 'Mod-Alt-j')).toEqual([])
    expect(shortcuts.conflicts('app.new', 'Mod-i').map((one) => one.id)).toEqual(['format.italic'])
    expect(shortcuts.conflicts('app.new', 'Mod-b').map((one) => one.id)).toEqual(['app.sidebar.alt', 'format.bold'])
    expect(shortcuts.conflicts('app.sidebar.alt', 'Mod-b')).toEqual([])
    expect(shortcuts.conflicts('format.link', 'Mod-k')).toEqual([])
  })
  test('is won by the key somebody chose, over one a command starts on', () => {
    const dot = press('.', { ctrl: true, code: 'Period' })
    expect(shortcuts.commandOn(dot)?.id).toBe('app.right-sidebar')
    shortcuts.set('app.zoom-reset', 'Mod-.')
    expect(shortcuts.commandOn(dot)?.id).toBe('app.zoom-reset')
  })
  test('follows the keys as they are now, not as they started', () => {
    expect(shortcuts.conflicts('app.new', 'Mod-o').map((one) => one.id)).toEqual(['app.palette.open'])
    shortcuts.set('app.palette.open', 'Mod-Alt-j')
    expect(shortcuts.conflicts('app.new', 'Mod-o')).toEqual([])
    expect(shortcuts.conflicts('app.new', 'Mod-Alt-j').map((one) => one.id)).toEqual(['app.palette.open'])
  })
  test('counts the contextual ones that answer in the same place, and no others', () => {
    expect(shortcuts.conflicts('canvas.nudge.up', 'ArrowUp')).toEqual([])
    expect(shortcuts.conflicts('app.new', 'ArrowDown')).toEqual([])
    expect(shortcuts.conflicts('table.below', 'ArrowUp').map((one) => one.id)).toEqual(['table.above'])
    expect(shortcuts.conflicts('canvas.tool.rect', 'c').map((one) => one.id)).toEqual(['canvas.tool.text'])
    expect(shortcuts.conflicts('explorer.hidden', 'Mod-a').map((one) => one.id)).toEqual(['tree.select-all'])
  })
  test.each(PLATFORMS)('finds no two rows on one key as the keys ship, under any keyboard (%s)', async (platform) => {
    const { presetKeys } = await import('./preset-ids')
    for (const preset of PRESETS) {
      const one = onPlatform(platform)
      Object.defineProperty(one, 'overrides', { value: presetKeys(preset, platform) })
      const clashes = registry.SHORTCUTS.filter((row) => row.scope !== 'fixed').flatMap((row) => {
        const key = one.keyFor(row.id)
        return key ? one.conflicts(row.id, key).map((other) => `${row.id} and ${other.id} on ${key}`) : []
      })
      expect(clashes, preset.id).toEqual([])
    }
  })
  test('names the fixed key a combination would land on', () => {
    expect(shortcuts.fixedHolder('Mod-x')?.id).toBe('fixed.cut')
    expect(shortcuts.fixedHolder('Mod-Alt-9')).toBeUndefined()
  })
})
describe('the keyboard', () => {
  test('runs what the key is bound to, unless a surface has answered it', () => {
    let opened = 0
    const context = { palette: () => opened++, fullscreen: () => undefined }
    const answered = press('o', { ctrl: true, code: 'KeyO', answered: true })
    expect(shortcuts.handle(answered, context)).toBe(false)
    expect(opened).toBe(0)
    expect(shortcuts.handle(press('o', { ctrl: true, code: 'KeyO' }), context)).toBe(true)
    expect(opened).toBe(1)
  })
  test('follows a rebind straight away', () => {
    let opened = 0
    const context = { palette: () => opened++, fullscreen: () => undefined }
    shortcuts.set('app.palette.open', 'Mod-Alt-9')
    expect(shortcuts.handle(press('o', { ctrl: true, code: 'KeyO' }), context)).toBe(false)
    expect(shortcuts.handle(press('9', { ctrl: true, alt: true, code: 'Digit9' }), context)).toBe(true)
    expect(opened).toBe(1)
  })
  test('leaves a key bound to what only the desktop app does to the browser', () => {
    let prevented = false
    const closeWindow = Object.assign(press('W', { ctrl: true, shift: true, code: 'KeyW' }), {
      preventDefault: () => (prevented = true),
    })
    expect(shortcuts.handle(closeWindow, idle)).toBe(false)
    expect(prevented).toBe(false)
  })
  test('does not read a list’s own keys off the window', () => {
    let opened = 0
    shortcuts.set('app.palette', 'Mod-a')
    const context = { palette: () => opened++, fullscreen: () => undefined }
    expect(shortcuts.handle(press('a', { ctrl: true, code: 'KeyA' }), context)).toBe(true)
    expect(opened).toBe(1)
  })
  test('goes to a tab on Alt and a digit, but never on AltGr or while an input method composes', () => {
    const digit = (one: number) => press(String(one), { alt: true, code: `Digit${one}` })
    for (const one of [1, 3, 9, 0]) expect(shortcuts.handle(digit(one), idle), `Alt+${one}`).toBe(true)
    expect(shortcuts.handle(press('@', { ctrl: true, alt: true, code: 'Digit2' }), idle)).toBe(false)
    expect(shortcuts.handle(press('2', { ctrl: true, alt: true, code: 'Digit2' }), idle)).toBe(true)
    expect(shortcuts.handle(Object.assign(digit(3), { isComposing: true }), idle)).toBe(false)
  })
})
describe('what a reader is shown', () => {
  test('is the key written the way this machine writes it', async () => {
    expect(shortcuts.hint('app.new')).toBe('Ctrl+Alt+N')
    const mac = (await onMac()).shortcuts
    expect(mac.hint('app.new')).toBe('⌥⌘N')
    expect(mac.hint('paragraph.code-block')).toBe('⇧⌘K')
  })
  test('reaches the menus and the palette', async () => {
    shortcuts.set('app.source', 'Mod-Alt-9')
    const { appCommands } = await import('../../commands/src/api')
    const appMenu = await (await import('../../native-menu/src/api')).appMenuRows()
    const { isSubmenu } = await import('../../ui-kit/src/api')
    const command = appCommands().find((one) => one.id === 'source')
    expect(command?.hint).toBe('Ctrl+Alt+9')
    const view = appMenu({ onpalette: () => undefined, onhistory: () => undefined }).find(
      (group) => group.id === 'view',
    )
    const row = view?.rows.find((one) => one !== null && !isSubmenu(one) && one.label === command?.label)
    expect(row !== null && row !== undefined && !isSubmenu(row) ? row.hint : null).toBe('Ctrl+Alt+9')
  })
})
describe('on a Mac', () => {
  test('a digit with Shift and a letter with Option are read by the key, not by what they type', async () => {
    const { shortcuts } = await onMac()
    const shift = (digit: string) => press(digit === '1' ? '!' : '@', { code: `Digit${digit}`, shift: true })
    expect(shortcuts.pressed('canvas.fit', shift('1'))).toBe(true)
    expect(shortcuts.pressed('canvas.frame', shift('2'))).toBe(true)
    expect(shortcuts.pressed('canvas.fit', shift('2'))).toBe(false)
    expect(shortcuts.pressed('canvas.fit', press('1', { code: 'Digit1' }))).toBe(false)
    expect(shortcuts.pressed('palette.scope', press('å', { code: 'KeyA', alt: true }))).toBe(true)
    expect(shortcuts.pressed('palette.scope', press('a', { code: 'KeyA' }))).toBe(false)
  })
  test('the file list deletes on Cmd+Backspace and never on a bare one', async () => {
    const { shortcuts } = await onMac()
    const deletes = (event: KeyboardEvent) =>
      shortcuts.pressed('tree.delete', event) || shortcuts.pressed('tree.delete.alt', event)
    const cmd = (key: string) => press(key, { meta: true })
    expect(deletes(press('Backspace'))).toBe(false)
    expect(deletes(press('Delete'))).toBe(false)
    expect(deletes(cmd('Backspace'))).toBe(true)
    expect(deletes(cmd('Delete'))).toBe(true)
    expect(shortcuts.hint('tree.delete')).toBe('⌘⌫')
  })
})
