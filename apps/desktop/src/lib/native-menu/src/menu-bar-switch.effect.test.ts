import { afterEach, describe, expect, test, vi } from 'vitest'
import { EditorState, EditorView } from '@orden/editor'
import { flushSync } from 'svelte'

const calls = vi.hoisted(() => [] as string[])
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: () => Promise.resolve(null),
  currentWindow: () =>
    Promise.resolve({
      isFullscreen: () => Promise.resolve(false),
      onResized: () => Promise.resolve(() => undefined),
    }),
}))
vi.mock('@tauri-apps/api/window', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/window')>()),
  getCurrentWindow: () => ({
    label: 'main',
    isFocused: () => Promise.resolve(true),
    onFocusChanged: () => Promise.resolve(() => undefined),
  }),
  getAllWindows: () => Promise.resolve([]),
}))
vi.mock('@tauri-apps/api/menu', () => {
  const said = (line: string) => {
    calls.push(line)
    return Promise.resolve()
  }
  class Native {
    constructor(readonly id: string) {}
    setEnabled = (on: boolean) => said(`enabled ${this.id} ${on}`)
    setChecked = (on: boolean) => said(`checked ${this.id} ${on}`)
    setAccelerator = (key: string | null) => said(`accelerator ${this.id} ${key}`)
    append = () => said(`append ${this.id}`)
    remove = () => said(`remove ${this.id}`)
    setAsHelpMenuForNSApp = () => said('help menu')
    setAsWindowsMenuForNSApp = () => said('windows menu')
    close = () => Promise.resolve()
  }
  const made =
    (kind: string) =>
    async (options: { id?: string }): Promise<Native> => {
      calls.push(`new ${kind}`)
      return new Native(options.id ?? kind)
    }
  return {
    MenuItem: { new: made('item') },
    CheckMenuItem: { new: made('check') },
    PredefinedMenuItem: { new: made('system') },
    Submenu: { new: made('submenu') },
    Menu: {
      new: async () => {
        calls.push('Menu.new')
        return { setAsAppMenu: () => said('setAsAppMenu'), close: () => Promise.resolve() }
      },
    },
  }
})
const { followDescribed, followMenuBar, menuKey } = await import('./native-menu-bar.svelte')
const { appMenuRows } = await import('./api')
const { workspace } = await import('../../workspace/src/api')
const { shortcuts, SHORTCUTS } = await import('../../shortcuts/src/api')
const { hiddenKinds } = await import('../../gates/src/api')
const { idle } = await import('../../../../test/effects/settle')
const context = () => ({
  view: undefined,
  onpalette: () => undefined,
  onhistory: () => undefined,
  app: { view: undefined, palette: () => undefined, fullscreen: () => undefined },
})
afterEach(() => {
  workspace.tabs = []
})
const SHARED = [
  ['app.palette', 'format.link', 'Mod-k'],
  ['app.sidebar', 'format.bold', 'Mod-b'],
] as const
test('the rows that share a key with one of the editor are all tried here', () => {
  const sharing = SHORTCUTS.filter((one) => one.shares && shortcuts.keyFor(one.id) === shortcuts.keyFor(one.shares))
  expect(sharing.map((one) => one.id)).toEqual(SHARED.map(([app]) => shortcuts.shownAt(app)))
})
test.each(SHARED)('%s has no key in the menu bar while a note can be written, where it is for %s', (app, note, key) => {
  expect([menuKey(app, true), menuKey(note, true)]).toEqual([null, key])
  expect([menuKey(app, false), menuKey(note, false)]).toEqual([key, null])
  shortcuts.set(app, 'Mod-Alt-j')
  expect([menuKey(app, true), menuKey(note, true)]).toEqual(['Mod-Alt-j', key])
  expect(menuKey(app, false)).toBe('Mod-Alt-j')
  shortcuts.choose({ id: 'default', keys: {} })
})
type Entries = Parameters<Parameters<typeof followDescribed>[2]>[0]['entries']
function on(accelerator: string, entries: Entries): string[] {
  return entries.flatMap((one) => {
    if (one.kind === 'submenu') return on(accelerator, one.items)
    return one.kind === 'item' && one.accelerator === accelerator ? [one.text] : []
  })
}
test.each([
  ['a note', false, 'Bold'],
  ['a note that is read-only', true, 'Left Sidebar'],
  ['no note', null, 'Left Sidebar'],
])('with %s in front Cmd+B stands at one row of the menu bar', async (_front, readOnly, row) => {
  const view =
    readOnly === null
      ? undefined
      : new EditorView({ state: EditorState.create({ extensions: EditorState.readOnly.of(readOnly) }) })
  const held: string[] = []
  const stop = followDescribed(
    await appMenuRows(),
    () => ({ ...context(), view }),
    (described) => {
      held.push(...on('Cmd+B', described.entries))
    },
  )
  flushSync()
  stop()
  view?.destroy()
  expect(held).toEqual([row])
})
const idsOf = (entries: Entries): string[] =>
  entries.flatMap((one) => (one.kind === 'submenu' ? [one.id, ...idsOf(one.items)] : [one.id]))
test('no two rows of the menu bar have one name, which is what a pressed row is found by', async () => {
  const ids: string[] = []
  const stop = followDescribed(await appMenuRows(), context, ({ entries }) => {
    ids.push(...idsOf(entries))
  })
  flushSync()
  stop()
  expect(ids.length).toBeGreaterThan(50)
  expect(ids.filter((one, at) => ids.indexOf(one) !== at)).toEqual([])
})
describe('the menu bar, as the tab in front changes between a page and a note', () => {
  test('is never built again: a switch tells its rows after the switch turn, and a row that goes refills its own menu', async () => {
    workspace.changeSpaces(() => [{ id: 's', name: 'space', root: '/space' }])
    workspace.activeSpaceId = 's'
    workspace.openBlank('A note', '# A\n')
    const note = workspace.active?.id ?? ''
    const page = workspace.openPage('https://example.com') ?? ''
    workspace.activate(note)
    shortcuts.set('web.back', 'Mod-[')
    flushSync()
    followMenuBar(context)
    await vi.waitFor(() => expect(calls).toContain('setAsAppMenu'), { timeout: 10_000 })
    await idle(200)
    for (const [to, key] of [
      [page, 'Cmd+['],
      [note, 'null'],
    ] as const) {
      calls.length = 0
      workspace.activate(to)
      flushSync()
      await Promise.resolve()
      expect(calls).toEqual([])
      await vi.waitFor(() => expect(calls.some((one) => one.startsWith('accelerator '))).toBe(true))
      await idle(200)
      expect(calls.filter((one) => !/^(enabled|checked|accelerator) /.test(one))).toEqual([])
      expect(calls.filter((one) => one.startsWith('accelerator ')).map((one) => one.split(' ').at(-1))).toContain(key)
    }
    calls.length = 0
    hiddenKinds.change(() => ['note'])
    flushSync()
    expect(calls).toEqual([])
    await vi.waitFor(() => expect(calls).toContain('append main/file'))
    await idle(200)
    expect(calls).not.toContain('Menu.new')
    expect(calls).not.toContain('setAsAppMenu')
    expect(new Set(calls.flatMap((one) => (/^(append|remove) /.test(one) ? [one] : [])))).toEqual(
      new Set(['remove main/file', 'append main/file']),
    )
    hiddenKinds.change(() => [])
  })
})
