import { describe, expect, test } from 'vitest'
import { DIVIDER, matchesCombination, type MenuGroup, type MenuAction, readCombination } from '../../ui-kit/src/api'
import {
  changesBetween,
  chordFor,
  describeMenuBar,
  documentWindows,
  keyRuns,
  keystrokeOf,
  letPass,
  leftFullscreen,
  type MenuBarSources,
  type NativeEntry,
  type NativeItem,
  type NativeSubmenu,
  type SeenKey,
  standInWay,
  titled,
  toAccelerator,
} from './native-menu'

const KEYS: Record<string, string> = {
  'app.new': 'Mod-n',
  'app.new-kind': 'Mod-t',
  'app.settings': 'Mod-,',
  'app.close': 'Mod-w',
  'app.fullscreen': 'Mod-Ctrl-f',
  'app.next-note': 'Ctrl-Tab',
  'app.keys': 'Mod-Shift-/',
  'edit.undo': 'Mod-z',
  'edit.redo': 'Mod-Shift-z',
  'fixed.copy': 'Mod-c',
  'fixed.paste': 'Mod-v',
  'edit.select-all': 'Mod-a',
  'edit.paste-plain': 'Mod-Shift-v',
  'format.bold': 'Mod-b',
  'format.clash': 'Mod-q',
}
const row = (label: string, command?: string, extra: Partial<MenuAction> = {}): MenuAction => ({
  label,
  ...(command ? { command } : {}),
  run: () => undefined,
  ...extra,
})
const GROUPS: MenuGroup[] = [
  {
    id: 'file',
    label: 'File',
    rows: [row('Print', 'app.print'), DIVIDER, row('Version history', undefined, { disabled: true })],
  },
  {
    id: 'edit',
    label: 'Edit',
    rows: [
      row('Undo', 'edit.undo'),
      row('Redo', 'edit.redo'),
      DIVIDER,
      row('Copy', 'fixed.copy'),
      row('Paste', 'fixed.paste'),
      row('Paste as plain text', 'edit.paste-plain'),
      row('Select all', 'edit.select-all'),
    ],
  },
  {
    id: 'format',
    label: 'Format',
    rows: [
      row('Bold', 'format.bold'),
      row('Clash', 'format.clash'),
      { label: 'Colour', rows: [row('Red', undefined, { checked: true }), row('Blue')] },
    ],
  },
  {
    id: 'view',
    label: 'View',
    rows: [row('Fullscreen', 'app.fullscreen', { checked: false })],
  },
  { id: 'help', label: 'Help', rows: [row('Source code')] },
]
const WORDS = {
  app: 'Orden',
  about: 'About Orden',
  services: 'Services',
  hide: 'Hide Orden',
  hideOthers: 'Hide others',
  showAll: 'Show all',
  quit: 'Quit Orden',
  window: 'Window',
  minimize: 'Minimize',
  zoom: 'Zoom',
  bringAllToFront: 'Bring all to front',
  find: 'Find',
}
function sources(over: Partial<MenuBarSources> = {}): MenuBarSources {
  return {
    groups: GROUPS,
    file: {
      opening: [row('New note', 'app.new'), row('New tab', 'app.new-kind')],
      closing: [row('Close note', 'app.close')],
    },
    settings: row('Settings', 'app.settings'),
    windowRows: [row('Next note', 'app.next-note')],
    helpRows: [row('Keyboard shortcuts', 'app.keys')],
    viewRows: [],
    keyFor: (command) => KEYS[command] ?? null,
    isWindowCommand: (command) => command.startsWith('app.'),
    words: WORDS,
    ...over,
  }
}
const bar = (over: Partial<MenuBarSources> = {}) => describeMenuBar(sources(over)).entries
function menu(entries: NativeEntry[], id: string): NativeSubmenu {
  const found = entries.find((one) => one.id === id)
  if (found?.kind !== 'submenu') throw new Error(`no ${id} menu`)
  return found
}
function read(submenu: NativeSubmenu): string[] {
  return submenu.items.map((one) => {
    if (one.kind === 'rule') return '---'
    if (one.kind === 'system') return `[${one.item}] ${one.text}`
    return one.text
  })
}
function itemIn(submenu: NativeSubmenu, text: string): NativeItem {
  const found = submenu.items.find((one) => one.kind === 'item' && one.text === text)
  if (found?.kind !== 'item') throw new Error(`no ${text} row`)
  return found
}
describe('a key as a Mac menu row writes it', () => {
  test.each([
    ['Mod-s', 'Cmd+S'],
    ['Mod-Shift-k', 'Cmd+Shift+K'],
    ['Mod-Ctrl-f', 'Cmd+Ctrl+F'],
    ['Ctrl-Mod-f', 'Cmd+Ctrl+F'],
    ['Shift-Alt-Mod-1', 'Cmd+Alt+Shift+1'],
    ['Ctrl-Tab', 'Ctrl+Tab'],
    ['Mod-Alt-ArrowRight', 'Cmd+Alt+Right'],
    ['Mod-PageDown', 'Cmd+PageDown'],
    ['Mod-Shift-Space', 'Cmd+Shift+Space'],
    ['Mod--', 'Cmd+-'],
    ['Mod-=', 'Cmd+='],
    ['Mod-,', 'Cmd+,'],
    ['Mod-Shift-/', 'Cmd+Shift+/'],
    ['Ctrl-[', 'Ctrl+['],
    ['F11', 'F11'],
    ['Shift-F6', 'Shift+F6'],
  ])('%s as %s, modifiers in one order, keys named as Tauri names them', (key, written) => {
    expect(toAccelerator(key)).toBe(written)
  })
  test.each(['Enter', 'Escape', 'Shift-a', 'Mod-ContextMenu', 'Mod-+', ''])(
    'refuses %j: a bare typed key, or one Tauri has no name for',
    (key) => expect(toAccelerator(key)).toBeNull(),
  )
})
describe('a key a menu row can show', () => {
  const keys: Record<string, string | null> = {
    'app.palette': 'Shift Shift',
    'app.palette.alt': 'Mod-p',
    'app.save': 'Mod-s',
    'app.graph': 'Alt Alt',
  }
  const keyFor = (command: string) => keys[command] ?? null
  test('is the chord a command has, or its second key where it has a tap', () => {
    expect(chordFor(keyFor, 'app.save')).toBe('Mod-s')
    expect(chordFor(keyFor, 'app.palette')).toBe('Mod-p')
    expect(toAccelerator(chordFor(keyFor, 'app.palette') ?? '')).toBe('Cmd+P')
  })
  test('is nothing for a tap with no second key', () => {
    expect(chordFor(keyFor, 'app.graph')).toBeNull()
  })
})
describe('the strip', () => {
  test('is the app menu, the app’s own groups, then Window just before Help', () => {
    expect(bar().map((one) => one.id)).toEqual(['orden', 'file', 'edit', 'format', 'view', 'window', 'help'])
  })
  test('opens with the app’s own menu, the way every Mac app does', () => {
    expect(read(menu(bar(), 'orden'))).toEqual([
      '[About] About Orden',
      '---',
      'Settings…',
      '---',
      '[Services] Services',
      '---',
      '[Hide] Hide Orden',
      '[HideOthers] Hide Others',
      '[ShowAll] Show All',
      '---',
      '[Quit] Quit Orden',
    ])
  })
  test('where Settings has its key, and File no longer has it', () => {
    expect(itemIn(menu(bar(), 'orden'), 'Settings…').accelerator).toBe('Cmd+,')
    expect(read(menu(bar(), 'file'))).not.toContain('Settings')
  })
  test('File has the making and closing rows around the in-window menu’s', () => {
    const file = menu(bar(), 'file')
    expect(read(file)).toEqual(['New Note', 'New Tab', '---', 'Print', '---', 'Version History', '---', 'Close Note'])
    expect(itemIn(file, 'New Tab').accelerator).toBe('Cmd+T')
    expect(itemIn(file, 'Close Note').accelerator).toBe('Cmd+W')
  })
  test('and no doubled rule where the in-window menu has nothing under File', () => {
    const groups = GROUPS.map((one) => (one.id === 'file' ? { ...one, rows: [] } : one))
    expect(read(menu(bar({ groups }), 'file'))).toEqual(['New Note', 'New Tab', '---', 'Close Note'])
  })
  test('Edit’s clipboard rows are the system’s, so they reach a field and a web page', () => {
    expect(read(menu(bar(), 'edit'))).toEqual([
      'Undo',
      'Redo',
      '---',
      '[Copy] Copy',
      '[Paste] Paste',
      'Paste as Plain Text',
      'Select All',
    ])
  })
  test('and its Undo, Redo and Select All are the app’s, standing in for the system’s', () => {
    const edit = menu(bar(), 'edit')
    expect(itemIn(edit, 'Undo')).toMatchObject({
      accelerator: 'Cmd+Z',
      key: 'Mod-z',
      standIn: 'undo',
    })
    expect(itemIn(edit, 'Redo')).toMatchObject({ accelerator: 'Cmd+Shift+Z', standIn: 'redo' })
    expect(itemIn(edit, 'Select All')).toMatchObject({
      accelerator: 'Cmd+A',
      standIn: 'selectAll',
    })
    expect(itemIn(edit, 'Paste as Plain Text').standIn).toBeUndefined()
  })
  test('which serve whatever has the keyboard, so the note cannot grey them', () => {
    const greyed: MenuGroup = {
      id: 'edit',
      label: 'Edit',
      rows: [
        row('Undo', 'edit.undo', { disabled: true }),
        row('Paste as plain text', 'edit.paste-plain', { disabled: true }),
      ],
    }
    const edit = menu(bar({ groups: [greyed] }), 'edit')
    expect(itemIn(edit, 'Undo')).toMatchObject({ enabled: true, anywhere: true })
    expect(itemIn(edit, 'Paste as Plain Text')).toMatchObject({ enabled: false, anywhere: false })
  })
  test('Window is the system’s, with walking the tabs in it', () => {
    const window = menu(bar(), 'window')
    expect(window.role).toBe('window')
    expect(read(window)).toEqual([
      '[Minimize] Minimize',
      '[Maximize] Zoom',
      '---',
      'Next Note',
      '---',
      '[BringAllToFront] Bring All to Front',
    ])
    expect(itemIn(window, 'Next Note').accelerator).toBe('Ctrl+Tab')
  })
  test('Help is the system’s, and opens with the list of keys', () => {
    const help = menu(bar(), 'help')
    expect(help.role).toBe('help')
    expect(read(help)).toEqual(['Keyboard Shortcuts', '---', 'Source Code'])
  })
  test('keeps the ticks, the greys and the nesting', () => {
    const format = menu(bar(), 'format')
    const colour = menu(format.items, 'format.2')
    expect(read(colour)).toEqual(['Red', 'Blue'])
    expect(itemIn(colour, 'Red').checked).toBe(true)
    expect(itemIn(colour, 'Blue').checked).toBeUndefined()
    expect(itemIn(menu(bar(), 'view'), 'Fullscreen')).toMatchObject({
      checked: false,
      accelerator: 'Cmd+Ctrl+F',
    })
    expect(itemIn(menu(bar(), 'file'), 'Version History').enabled).toBe(false)
  })
  test('gives no row a key a system row holds', () => {
    expect(itemIn(menu(bar(), 'format'), 'Clash')).toMatchObject({ accelerator: null, key: null })
  })
  test('gives a key to one row only', () => {
    const doubled: MenuGroup = {
      id: 'format',
      label: 'Format',
      rows: [row('Bold', 'format.bold'), row('Again', 'format.bold')],
    }
    const format = menu(bar({ groups: [doubled] }), 'format')
    expect(itemIn(format, 'Bold').accelerator).toBe('Cmd+B')
    expect(itemIn(format, 'Again').accelerator).toBeNull()
  })
  test('knows a row of the window’s from a row of the note’s', () => {
    expect(itemIn(menu(bar(), 'file'), 'Close Note').anywhere).toBe(true)
    expect(itemIn(menu(bar(), 'format'), 'Bold').anywhere).toBe(false)
    expect(itemIn(menu(bar(), 'file'), 'Version History')).toMatchObject({
      anywhere: true,
      key: null,
    })
  })
  test('ends View with reloading a web tab, on its keys, from anywhere', () => {
    const reloading = sources({
      viewRows: [row('Reload', 'web.reload'), row('Hard reload', 'web.fresh', { disabled: true })],
      keyFor: (command) => ({ 'web.reload': 'Mod-r', 'web.fresh': 'Mod-Shift-r' })[command] ?? KEYS[command] ?? null,
      isWindowCommand: (command) => command.startsWith('app.') || command.startsWith('web.'),
    })
    const view = menu(describeMenuBar(reloading).entries, 'view')
    expect(itemIn(view, 'Reload')).toMatchObject({
      accelerator: 'Cmd+R',
      anywhere: true,
      enabled: true,
    })
    expect(itemIn(view, 'Hard Reload')).toMatchObject({
      accelerator: 'Cmd+Shift+R',
      enabled: false,
    })
    expect(view.items.map((one) => one.kind)).toEqual(['item', 'rule', 'item', 'item'])
    expect(keyRuns(itemIn(view, 'Reload').anywhere, 'away')).toBe(true)
  })
  test('takes back and forward on the brackets, from anywhere, as rows', () => {
    const stepping = sources({
      viewRows: [row('Back', 'web.back'), row('Forward', 'web.forward')],
      keyFor: (command) => ({ 'web.back': 'Mod-[', 'web.forward': 'Mod-]' })[command] ?? KEYS[command] ?? null,
      isWindowCommand: (command) => command.startsWith('app.') || command.startsWith('web.'),
    })
    const view = menu(describeMenuBar(stepping).entries, 'view')
    expect(itemIn(view, 'Back')).toMatchObject({ accelerator: 'Cmd+[', anywhere: true })
    expect(itemIn(view, 'Forward')).toMatchObject({ accelerator: 'Cmd+]', anywhere: true })
    expect(keyRuns(itemIn(view, 'Back').anywhere, 'page')).toBe(true)
  })
  test('keeps back and forward off the brackets while they are grey', () => {
    const keyFor = (command: string) =>
      ({ 'web.back': 'Mod-[', 'web.forward': 'Mod-]' })[command] ?? KEYS[command] ?? null
    const onPage = describeMenuBar(
      sources({ viewRows: [row('Back', 'web.back'), row('Forward', 'web.forward')], keyFor }),
    ).entries
    const greyed = [row('Back', undefined, { disabled: true }), row('Forward', undefined, { disabled: true })]
    const onNote = describeMenuBar(sources({ viewRows: greyed, keyFor })).entries
    expect(changesBetween(onPage, onNote)).toEqual({
      changes: [
        { id: 'view.2', enabled: false, accelerator: null },
        { id: 'view.3', enabled: false, accelerator: null },
      ],
      refill: [],
    })
    expect(JSON.stringify(onNote)).not.toContain('Cmd+[')
  })
  test('runs each row’s own function, by the row’s id', () => {
    const ran: string[] = []
    const groups: MenuGroup[] = [
      {
        id: 'view',
        label: 'View',
        rows: [row('Focus', undefined, { run: () => ran.push('focus') })],
      },
    ]
    const { runs } = describeMenuBar(sources({ groups }))
    runs.get('view.0')?.()
    expect(ran).toEqual(['focus'])
  })
})
describe('the strip, changed', () => {
  test('in place, where only a tick, a grey, a word or a key moved', () => {
    const before = bar()
    const view: MenuGroup = {
      id: 'view',
      label: 'View',
      rows: [row('Fullscreen', 'app.fullscreen', { checked: true })],
    }
    const file = {
      ...GROUPS[0]!,
      rows: GROUPS[0]!.rows.map((one) =>
        one && 'label' in one && one.label === 'Version history' ? { ...one, disabled: false } : one,
      ),
    }
    const after = bar({
      groups: GROUPS.map((one) => (one.id === 'view' ? view : one.id === 'file' ? file : one)),
      keyFor: (command) => (command === 'format.bold' ? 'Mod-Shift-b' : (KEYS[command] ?? null)),
      words: { ...WORDS, quit: 'Leave Orden' },
    })
    expect(changesBetween(before, after)).toEqual({
      changes: [
        { id: 'orden.quit', text: 'Leave Orden' },
        { id: 'file.5', enabled: true },
        { id: 'format.0', accelerator: 'Cmd+Shift+B' },
        { id: 'view.0', checked: true },
      ],
      refill: [],
    })
  })
  test('not at all when nothing did', () => {
    expect(changesBetween(bar(), bar())).toEqual({ changes: [], refill: [] })
  })
  test('the one menu filled again when a row of it came or went, and the strip kept', () => {
    const file = { opening: [row('New note', 'app.new')], closing: [] }
    const plan = changesBetween(bar(), bar({ file }))
    expect(plan?.refill.map((one) => one.id)).toEqual(['file'])
    expect(plan?.changes).toEqual([])
  })
  test('and only the submenu, where the rows that came or went are inside one', () => {
    const colours: MenuGroup = {
      id: 'format',
      label: 'Format',
      rows: [row('Bold', 'format.bold'), row('Clash', 'format.clash'), { label: 'Colour', rows: [row('Red')] }],
    }
    const groups = GROUPS.map((one) => (one.id === 'format' ? colours : one))
    expect(changesBetween(bar(), bar({ groups }))?.refill.map((one) => one.id)).toEqual(['format.2'])
  })
  test('built again only when a menu of the strip came or went', () => {
    const groups = GROUPS.filter((one) => one.id !== 'format')
    expect(changesBetween(bar(), bar({ groups }))).toBeNull()
  })
  test('and when a row became a different kind of thing', () => {
    const plain: MenuGroup = {
      id: 'view',
      label: 'View',
      rows: [row('Fullscreen', 'app.fullscreen')],
    }
    const groups = GROUPS.map((one) => (one.id === 'view' ? plain : one))
    expect(changesBetween(bar(), bar({ groups }))?.refill.map((one) => one.id)).toEqual(['view'])
  })
})
describe('a key the page let pass', () => {
  const seen = (extra: Partial<SeenKey['event']> = {}): SeenKey => ({
    event: {
      key: 'b',
      code: 'KeyB',
      ctrlKey: false,
      metaKey: true,
      altKey: false,
      shiftKey: false,
      defaultPrevented: false,
      ...extra,
    },
    at: 1000,
  })
  test('is the one the page saw a moment ago and did not act on', () => {
    expect(letPass('Mod-b', seen(), 1050)).toBe(true)
  })
  test('is not one the page acted on, another key, one from long ago, nor one never seen', () => {
    expect(letPass('Mod-b', seen({ defaultPrevented: true }), 1050)).toBe(false)
    expect(letPass('Mod-i', seen(), 1050)).toBe(false)
    expect(letPass('Mod-b', seen(), 5000)).toBe(false)
    expect(letPass('Mod-b', null, 1050)).toBe(false)
  })
})
describe('a stand-in pressed by its key', () => {
  const STAND_INS = [
    { key: 'Mod-z', event: { key: 'z', code: 'KeyZ', shiftKey: false } },
    { key: 'Mod-Shift-z', event: { key: 'Z', code: 'KeyZ', shiftKey: true } },
    { key: 'Mod-a', event: { key: 'a', code: 'KeyA', shiftKey: false } },
  ]
  const seen = (event: (typeof STAND_INS)[number]['event'], defaultPrevented = false): SeenKey => ({
    event: { ...event, ctrlKey: false, metaKey: true, altKey: false, defaultPrevented },
    at: 1000,
  })
  test('the page saw and did not act on goes to the system, which is all a field on a Mac answers', () => {
    for (const one of STAND_INS) expect(standInWay(one.key, seen(one.event), 1050, false)).toBe('native')
  })
  test('the page acted on is done', () => {
    for (const one of STAND_INS) expect(standInWay(one.key, seen(one.event, true), 1050, false)).toBe('done')
  })
  test('the page never saw is handed it as a keystroke first, or to the system from another window', () => {
    for (const one of STAND_INS) {
      expect(standInWay(one.key, null, 1050, false)).toBe('keystroke')
      expect(standInWay(one.key, seen(one.event), 5000, false)).toBe('keystroke')
      expect(standInWay(one.key, null, 1050, true)).toBe('native')
    }
    expect(standInWay(null, null, 1050, false)).toBe('native')
  })
})
describe('full screen, left by the window', () => {
  test('takes the app’s own with it, and nothing else does', () => {
    expect(leftFullscreen(true, false, true)).toBe(true)
    for (const [was, now, on] of [
      [false, true, false],
      [false, false, true],
      [true, true, true],
      [true, false, false],
    ] as const)
      expect(leftFullscreen(was, now, on)).toBe(false)
  })
})
describe('the windows that have a strip of their own', () => {
  test('are the first window and the ones opened after it, not the quick add or a print', () => {
    expect(documentWindows(['main', 'orden-2', 'orden-17'])).toBe(3)
    expect(documentWindows(['main', 'orden-quick-add', 'print-3', 'orden-', 'orden-2a'])).toBe(1)
    expect(documentWindows([])).toBe(0)
  })
})
describe('a row pressed by its key', () => {
  test('of the window’s runs wherever the keyboard is, of the note’s only in the note', () => {
    for (const at of ['note', 'page', 'away'] as const) {
      expect(keyRuns(true, at)).toBe(true)
      expect(keyRuns(false, at)).toBe(at === 'note')
    }
  })
})
describe('a key a stand-in hands the page', () => {
  test('is the keystroke it names, by the key and by the character', () => {
    expect(keystrokeOf('Mod-Shift-z')).toEqual({
      key: 'z',
      code: 'KeyZ',
      ctrlKey: false,
      metaKey: true,
      altKey: false,
      shiftKey: true,
    })
    expect(keystrokeOf('Mod-Alt-[')).toMatchObject({ key: '[', code: 'BracketLeft' })
    expect(keystrokeOf('Ctrl-Tab')).toMatchObject({ key: 'Tab', code: 'Tab' })
    expect(keystrokeOf('Mod-Space')).toMatchObject({ key: ' ', code: 'Space' })
  })
  test('is matched by the combination and read back as it', () => {
    for (const written of ['Mod-z', 'Mod-Shift-z', 'Mod-a', 'Mod-Alt-5', 'Mod-Shift-/', 'Mod--']) {
      const keystroke = keystrokeOf(written)
      if (!keystroke) throw new Error(`no keystroke for ${written}`)
      expect(matchesCombination(written, keystroke, 'mac')).toBe(true)
      expect(readCombination(keystroke, 'mac')).toBe(written)
    }
  })
  test('is nothing for a combination that cannot be read', () => {
    expect(keystrokeOf('')).toBeNull()
    expect(keystrokeOf('Hyper-k')).toBeNull()
  })
})
describe('the words a Mac writes its menus in', () => {
  test('title case leaves the small words small, and the first and last never', () => {
    expect(titled('Bring all to front')).toBe('Bring All to Front')
    expect(titled('Paste as plain text')).toBe('Paste as Plain Text')
    expect(titled('Save as')).toBe('Save As')
    expect(titled('Zoom in')).toBe('Zoom In')
    expect(titled('Export as HTML without styles')).toBe('Export as HTML Without Styles')
  })
  test('and a word someone else spelled is left as it is', () => {
    expect(titled('Export as ePub')).toBe('Export as ePub')
    expect(titled('Read-only')).toBe('Read-Only')
    expect(titled('Heading 1')).toBe('Heading 1')
  })
  test('the strip is in title case', () => {
    expect(read(menu(bar(), 'file'))).toContain('Close Note')
    expect(read(menu(bar(), 'window'))).toContain('[BringAllToFront] Bring All to Front')
  })
  test('a row that asks first ends in an ellipsis', () => {
    const groups = GROUPS.map((group) =>
      group.id === 'file' ? { ...group, rows: [row('Rename', 'app.rename', { asks: true }), ...group.rows] } : group,
    )
    const file = menu(bar({ groups }), 'file')
    expect(read(file)).toContain('Rename…')
    expect(read(menu(bar(), 'orden'))).toContain('Settings…')
  })
  test('finding is a submenu of Edit, where the rows were', () => {
    const finding = [
      row('Find', 'edit.find', { asks: true }),
      row('Replace', 'edit.replace', { asks: true }),
      row('Find next', 'edit.find-next'),
      row('Find previous', 'edit.find-previous'),
    ]
    const groups = GROUPS.map((group) =>
      group.id === 'edit' ? { ...group, rows: [...group.rows, DIVIDER, ...finding] } : group,
    )
    const edit = menu(bar({ groups }), 'edit')
    const find = edit.items.at(-1)
    expect(find?.kind === 'submenu' && find.text).toBe('Find')
    expect(find?.kind === 'submenu' && read(find)).toEqual(['Find…', 'Replace…', 'Find Next', 'Find Previous'])
  })
})
