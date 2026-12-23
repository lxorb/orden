import { describe, expect, test } from 'vitest'
import type { Keystroke } from './both'
import { controlOf, imageKey, imageKeyTyped, routeKey, shellReads, typedBy } from './keys'

function press(key: string, held: Partial<Omit<Keystroke, 'key'>> = {}): Keystroke {
  return { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...held }
}
const ctrl = { ctrlKey: true }
const ctrlShift = { ctrlKey: true, shiftKey: true }
const cmd = { metaKey: true }
describe('on Windows and Linux', () => {
  test.each(['win', 'linux'] as const)('the tab and window keys are the app’s (%s)', (platform) => {
    for (const [key, held, command] of [
      ['T', ctrlShift, 'app.reopen'],
      ['Tab', ctrl, 'app.next-note'],
      ['Tab', ctrlShift, 'app.previous-note'],
      ['PageDown', ctrl, 'app.next-note.alt'],
      ['PageUp', ctrlShift, 'app.move-tab-left'],
      ['P', ctrlShift, 'app.commands'],
      ['F6', {}, 'app.region-next'],
      ['F11', {}, 'app.fullscreen'],
      ['F11', { shiftKey: true }, 'app.fill-tab'],
      ['X', ctrlShift, 'app.scratchpad.alt'],
      ['X', ctrlShift, 'app.scratchpad'],
      ['3', { altKey: true }, 'app.note-3.alt'],
      ['3', { ctrlKey: true, altKey: true }, 'app.note-3'],
      ['ArrowRight', { ctrlKey: true, altKey: true }, 'pane.split-right'],
      ['E', ctrlShift, 'app.files'],
      ['D', ctrlShift, 'app.deselect-all'],
      [' ', ctrlShift, 'space.switcher.alt'],
      ['u', { ctrlKey: true, altKey: true }, 'tab.flip'],
    ] as const) {
      expect(routeKey(press(key, held), platform, command, false), `${key} ${command}`).toBe('app')
    }
  })
  test('a key nothing of the app is on is the shell’s, and Ctrl+C always is', () => {
    for (const [key, command] of [
      ['r', null],
      ['c', null],
      ['d', null],
      ['c', 'edit.copy'],
    ] as const) {
      expect(routeKey(press(key, ctrl), 'win', command, false), key).toBe('shell')
    }
    expect(routeKey(press('a'), 'win', null, false)).toBe('shell')
    expect(routeKey(press('F5'), 'win', null, false)).toBe('shell')
  })
  test('Ctrl+R, which reloads Orden, stays the shell’s search in a terminal', () => {
    expect(routeKey(press('r', ctrl), 'win', 'app.reload', false)).toBe('shell')
    expect(routeKey(press('r', ctrl), 'linux', 'app.reload', false)).toBe('shell')
  })
  test('every app command on a key a shell reads is both, and asked about', () => {
    for (const [key, command] of [
      ['t', 'app.new-kind'],
      ['n', 'app.scratchpad'],
      ['w', 'app.close'],
      ['p', 'app.print'],
      ['o', 'app.palette.open'],
      ['e', 'app.reading'],
      ['d', 'app.deselect-tab'],
      [' ', 'space.switcher'],
      ['/', 'app.source'],
      ['k', 'app.palette.alt'],
      ['[', 'app.back'],
    ] as const) {
      expect(routeKey(press(key, ctrl), 'win', command, false, {}, true), key).toBe('ask')
      expect(routeKey(press(key, ctrl), 'linux', command, false, {}, true), key).toBe('ask')
      expect(routeKey(press(key, ctrl), 'linux', command, false), key).toBe('shell')
    }
    expect(routeKey(press('T', ctrlShift), 'win', 'app.new-kind', false)).toBe('app')
  })
  test('a command on a function key or Alt and an arrow is both too', () => {
    expect(routeKey(press('F9'), 'win', 'app.scratchpad', false, {}, true)).toBe('ask')
    expect(routeKey(press('F2'), 'linux', 'app.print', false, {}, true)).toBe('ask')
    expect(routeKey(press('ArrowLeft', { altKey: true }), 'win', 'app.back', false, {}, true)).toBe('ask')
    expect(routeKey(press('F9'), 'win', 'app.scratchpad', false)).toBe('app')
    expect(routeKey(press('ArrowLeft', { altKey: true }), 'win', 'app.back', false)).toBe('shell')
    expect(routeKey(press('F6'), 'win', 'app.region-next', false)).toBe('app')
    expect(routeKey(press('F11'), 'linux', 'app.fullscreen', false)).toBe('app')
    expect(routeKey(press('F9'), 'win', null, false)).toBe('shell')
  })
  test('a key answered for the shell is typed as xterm would have sent it', () => {
    expect(typedBy(press('F9'))).toBe('\x1b[20~')
    expect(typedBy(press('F2'))).toBe('\x1bOQ')
    expect(typedBy(press('F5', { shiftKey: true }))).toBe('\x1b[15;2~')
    expect(typedBy(press('ArrowLeft'))).toBe('\x1b[D')
    expect(typedBy(press('ArrowLeft', { altKey: true }))).toBe('\x1b[1;3D')
    expect(typedBy(press('F1', { ctrlKey: true }))).toBe('\x1b[1;5P')
    expect(typedBy(press('n', ctrl))).toBe('\x0e')
    expect(typedBy(press(' ', ctrl))).toBe('\x00')
    expect(typedBy(press('b', { altKey: true }))).toBe('\x1bb')
    expect(typedBy(press('Shift'))).toBeNull()
  })
  test('a character a shell reads is Ctrl and a letter, Ctrl+Space, or another control key', () => {
    expect(shellReads(press('n', ctrl))).toBe(true)
    expect(shellReads(press(' ', ctrl))).toBe(true)
    expect(shellReads(press('[', ctrl))).toBe(true)
    expect(shellReads(press('/', ctrl))).toBe(true)
    expect(shellReads(press('2', ctrl))).toBe(true)
    expect(shellReads(press('N', ctrlShift))).toBe(false)
    expect(shellReads(press(' ', ctrlShift))).toBe(false)
    expect(shellReads(press('n', { ctrlKey: true, altKey: true }))).toBe(false)
    expect(shellReads(press('1', ctrl))).toBe(false)
    expect(shellReads(press(',', ctrl))).toBe(false)
    expect(shellReads(press('n', cmd))).toBe(false)
  })
  test('the shell is given the character the key would have typed', () => {
    expect(controlOf('t')).toBe('\x14')
    expect(controlOf('n')).toBe('\x0e')
    expect(controlOf('N')).toBe('\x0e')
    expect(controlOf(' ')).toBe('\x00')
    expect(controlOf('[')).toBe('\x1b')
    expect(controlOf('/')).toBe('\x1f')
  })
  test('an answer kept for a command decides, and no answer is ever asked again for', () => {
    const ways = { 'app.scratchpad': 'app', 'app.close': 'shell' } as const
    expect(routeKey(press('n', ctrl), 'linux', 'app.scratchpad', false, ways, true)).toBe('app')
    expect(routeKey(press('w', ctrl), 'linux', 'app.close', false, ways, true)).toBe('shell')
    expect(routeKey(press('t', ctrl), 'linux', 'app.new-kind', false, ways, true)).toBe('ask')
    expect(routeKey(press('t', ctrl), 'linux', 'app.new-kind', false, ways, false)).toBe('shell')
  })
  test('Ctrl+C stays the interrupt whatever is on it or was answered', () => {
    const ways = { 'app.scratchpad': 'app' } as const
    expect(routeKey(press('c', ctrl), 'linux', 'app.scratchpad', false, ways, true)).toBe('shell')
    expect(routeKey(press('c', ctrl), 'mac', 'app.scratchpad', false, ways, true)).toBe('shell')
  })
  test('the terminal’s own copy is both when a command is put on it, and the terminal keeps it at first', () => {
    expect(routeKey(press('C', ctrlShift), 'linux', 'app.scratchpad', false)).toBe('copy')
    expect(routeKey(press('C', ctrlShift), 'linux', 'app.scratchpad', false, {}, true)).toBe('ask')
    expect(routeKey(press('C', ctrlShift), 'linux', 'app.scratchpad', false, { 'app.scratchpad': 'app' })).toBe('app')
  })
  test('Find goes to the terminal’s find unless the shell was given the key', () => {
    expect(routeKey(press('f', ctrl), 'linux', null, true, { 'edit.find': 'shell' })).toBe('shell')
    expect(routeKey(press('f', cmd), 'mac', null, true, { 'edit.find': 'shell' })).toBe('find')
  })
  test('Ctrl+Shift+W is sent to nobody', () => {
    expect(routeKey(press('W', ctrlShift), 'win', 'app.close-window', false)).toBe('shell')
  })
  test('the terminal’s own copy, paste and find', () => {
    expect(routeKey(press('C', ctrlShift), 'linux', null, false)).toBe('copy')
    expect(routeKey(press('V', ctrlShift), 'linux', null, false)).toBe('paste')
    expect(routeKey(press('Insert', { shiftKey: true }), 'linux', null, false)).toBe('paste')
    expect(routeKey(press('f', ctrl), 'win', null, true)).toBe('find')
    expect(routeKey(press('=', ctrl), 'win', 'app.zoom-in', false)).toBe('zoom-in')
    expect(routeKey(press('0', ctrl), 'win', 'app.zoom-reset', false)).toBe('zoom-reset')
  })
  test('Ctrl+V pastes on Windows only, and Ctrl+C is always the interrupt', () => {
    expect(routeKey(press('v', ctrl), 'win', null, false)).toBe('paste')
    expect(routeKey(press('v', ctrl), 'linux', null, false)).toBe('shell')
    expect(routeKey(press('c', ctrl), 'win', null, false)).toBe('shell')
  })
  test('AltGr typing a character is never a chord', () => {
    expect(routeKey(press('{', { ctrlKey: true, altKey: true }), 'win', 'app.note-7', false)).toBe('shell')
    expect(routeKey(press('@', { ctrlKey: true, altKey: true }), 'win', null, false)).toBe('shell')
  })
})
describe('on a Mac', () => {
  test('every app command on Cmd is the app’s', () => {
    expect(routeKey(press('w', cmd), 'mac', 'app.close', false)).toBe('app')
    expect(routeKey(press('t', cmd), 'mac', 'app.new-kind', false)).toBe('app')
    expect(routeKey(press('n', cmd), 'mac', 'app.scratchpad', false)).toBe('app')
    expect(routeKey(press('r', cmd), 'mac', 'app.reload', false)).toBe('app')
    expect(routeKey(press('Tab', ctrl), 'mac', 'app.next-note', false)).toBe('app')
  })
  test('Ctrl is the shell’s, all of it', () => {
    expect(routeKey(press('w', ctrl), 'mac', null, false)).toBe('shell')
    expect(routeKey(press('c', ctrl), 'mac', null, false)).toBe('shell')
  })
  test('and Terminal’s own copy, paste, select all and clear', () => {
    expect(routeKey(press('c', cmd), 'mac', null, false)).toBe('copy')
    expect(routeKey(press('v', cmd), 'mac', null, false)).toBe('paste')
    expect(routeKey(press('a', cmd), 'mac', null, false)).toBe('select-all')
    expect(routeKey(press('k', cmd), 'mac', null, false)).toBe('clear')
  })
})
describe('the key an agent pastes a picture with', () => {
  const alt = { altKey: true }
  test('Alt and a letter no command is on is the shell’s in a local terminal, Alt+V included', () => {
    for (const platform of ['win', 'linux'] as const) {
      for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
        expect(routeKey(press(letter, alt), platform, null, false), letter).toBe('shell')
      }
      expect(routeKey(press('k', alt), platform, 'app.ask-selection', false, {}, true, () => true)).toBe('ask')
      for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
        expect(routeKey(press(letter, alt), platform, 'pane.focus-down', false, {}, true), letter).toBe('shell')
        expect(routeKey(press(letter, alt), platform, 'app.ask-selection', false, {}, true), letter).toBe('shell')
      }
      for (const [letter, toward] of [
        ['h', 'left'],
        ['j', 'down'],
        ['k', 'up'],
        ['l', 'right'],
      ] as const) {
        expect(routeKey(press(letter, alt), platform, `pane.focus-${toward}`, false)).toBe('shell')
        expect(routeKey(press(letter, alt), platform, `pane.focus-${toward}`, false, {}, true)).toBe('shell')
        const chosen = { [`pane.focus-${toward}`]: 'app' } as const
        expect(routeKey(press(letter, alt), platform, `pane.focus-${toward}`, false, chosen, true)).toBe('app')
      }
      const both = { ctrlKey: true, altKey: true }
      expect(routeKey(press('k', both), platform, 'app.ask-selection', false)).toBe('app')
    }
  })
  test('is Alt+V off a Mac, and Ctrl+V where Ctrl+V is the shell’s', () => {
    expect(imageKey(press('v', alt), 'win')).toBe(true)
    expect(imageKey(press('v', alt), 'linux')).toBe(true)
    expect(imageKey(press('v', ctrl), 'linux')).toBe(true)
    expect(imageKey(press('v', ctrl), 'mac')).toBe(true)
    expect(imageKey(press('v', ctrl), 'win')).toBe(false)
    expect(routeKey(press('v', ctrl), 'win', null, false)).toBe('paste')
    expect(imageKey(press('v', alt), 'mac')).toBe(false)
  })
  test('and nothing else', () => {
    expect(imageKey(press('v'), 'win')).toBe(false)
    expect(imageKey(press('V', { altKey: true, shiftKey: true }), 'win')).toBe(false)
    expect(imageKey(press('v', { ctrlKey: true, altKey: true }), 'win')).toBe(false)
    expect(imageKey(press('v', ctrlShift), 'linux')).toBe(false)
    expect(imageKey(press('b', alt), 'win')).toBe(false)
  })
  test('types what xterm.js would have where no picture is brought over', () => {
    expect(imageKeyTyped(press('v', alt))).toBe('\x1bv')
    expect(imageKeyTyped(press('v', ctrl))).toBe('\x16')
  })
})
describe('the key that turns a terminal into its file explorer (#2274)', () => {
  test('is the app’s with Ctrl+Alt+U, and Cmd+Option+U on a Mac', () => {
    expect(routeKey(press('u', { ctrlKey: true, altKey: true }), 'win', 'tab.flip', false)).toBe('app')
    expect(routeKey(press('u', { ctrlKey: true, altKey: true }), 'linux', 'tab.flip', false)).toBe('app')
    expect(routeKey(press('u', { metaKey: true, altKey: true }), 'mac', 'tab.flip', false)).toBe('app')
  })
})
