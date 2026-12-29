import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { registered, registerPaletteKind } from '@orden/contracts'
import { workspace } from '../../workspace/src/api'
import { choose, lookOf } from './choose'
import { candidates, type Row, type World } from './kinds'
import { command, file, ROOT, setting, tab, world } from './world.fixture'

let asked: string[] = []
const say =
  <T>(what: string, answer?: T) =>
  (...args: unknown[]) => {
    asked.push(`${what} ${args.map((one) => JSON.stringify(one)).join(' ')}`.trim())
    return answer as T
  }
registerPaletteKind('visits', () =>
  Promise.resolve({ list: () => [], forget: () => undefined, opened: say<undefined>('visited') }),
)
registerPaletteKind('settings', () => Promise.resolve({ rows: () => [], show: say<undefined>('setting') }))
registerPaletteKind('hosts', () =>
  Promise.resolve({
    list: () => Promise.resolve([]),
    wanted: () => null,
    open: say<undefined>('host'),
    openAll: say<undefined>('hosts'),
    connect: say<undefined>('connect'),
  }),
)
await registered()
beforeEach(() => {
  asked = []
  vi.spyOn(workspace, 'openEntry').mockImplementation(say('open', Promise.resolve()))
  vi.spyOn(workspace, 'openAside').mockImplementation(say('aside', Promise.resolve()))
  vi.spyOn(workspace, 'openPage').mockImplementation(say('page', 'w9'))
  vi.spyOn(workspace, 'openHere').mockImplementation(say('here'))
  vi.spyOn(workspace, 'openAtHeading').mockImplementation(say('heading', Promise.resolve()))
})
afterEach(() => vi.restoreAllMocks())
const PLAIN = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }
const BEHIND = { ...PLAIN, ctrlKey: true }
const FRONT = { ...BEHIND, shiftKey: true }
const rowOf = (more: Partial<World>): Row => candidates(world(more)).map((one) => one.item)[0]!
const goto = say<undefined>('goto')
const chose = (row: Row, press = PLAIN) => choose(row, press, 'typed', goto)
describe('choosing', () => {
  const plan = `"${ROOT}/Plan.md"`
  const url = 'https://svelte.dev/'
  const note = rowOf({ files: [file('Plan.md')] })
  const open = rowOf({ tabs: [tab('t1', 'Plan', { path: `${ROOT}/Plan.md` })] })
  const page = rowOf({ tabs: [tab('w1', 'Svelte', { kind: 'web', url })] })
  const graph = rowOf({ tabs: [tab('g1', 'Graph', { kind: 'graph' })] })
  const visited = rowOf({ pages: [{ url, title: 'Svelte', visits: 1, typed: 0, last: 0 }] })
  const heading = candidates(
    world({ files: [file('Plan.md')], bookmarks: [{ kind: 'heading', path: 'Plan.md', text: 'Goals' }] }),
  )[1]!.item
  test.each([
    ['a note', note, PLAIN, `open ${plan} {}`],
    ['a note with Ctrl', note, BEHIND, `open ${plan} {"activate":false,"beside":true}`],
    ['a note with Ctrl and Shift', note, FRONT, `open ${plan} {"beside":true}`],
    ['a note with Ctrl and Alt', note, { ...BEHIND, altKey: true }, `aside ${plan}`],
    ['a note with the middle button', note, { ...PLAIN, button: 1 }, `open ${plan} {"activate":false,"beside":true}`],
    ['an open tab', open, PLAIN, 'here "t1" {}'],
    ['an open tab with Ctrl', open, BEHIND, `open ${plan} {"activate":false,"beside":true}`],
    ['a bookmarked heading', heading, BEHIND, 'heading "Plan.md" "Goals" {"activate":false,"beside":true}'],
    ['a tab with neither file nor page, with Ctrl', graph, BEHIND, 'here "g1" {"activate":false,"beside":true}'],
  ])('%s opens it the way the press asks', (_what, row, press, said) => {
    expect(chose(row, press)).toBe('close')
    expect(asked).toEqual([said])
  })
  test('a page opens in a tab, and its visit is counted under what was typed', () => {
    chose(visited)
    chose(page, FRONT)
    expect(asked).toEqual([
      `page "${url}" "plain"`,
      `visited "w9" "typed" "${url}"`,
      `page "${url}" "front"`,
      `visited "w9" "typed" "${url}"`,
    ])
  })
  test('a command runs, and one that cannot run does nothing and keeps the list up', () => {
    const run = vi.fn()
    expect(chose(rowOf({ commands: [command('a', 'A', { run })] }))).toBe('close')
    expect(chose(rowOf({ commands: [command('b', 'B', { run, disabled: true })] }))).toBe('nothing')
    expect(run).toHaveBeenCalledTimes(1)
  })
  test('a setting is pressed where it stands, or opens its pane on it', () => {
    const press = vi.fn()
    expect(chose(rowOf({ settings: [setting('Check spelling', 'Editor', { press })] }))).toBe('stay')
    expect(press).toHaveBeenCalledTimes(1)
    expect(chose(rowOf({ settings: [setting('Text size', 'Editor')] }))).toBe('close')
    chose(rowOf({ settings: [setting('Editor', 'Settings', { row: false })] }))
    expect(asked).toEqual(['setting "editor" "Text size"', 'setting "editor" null'])
  })
  test('another machine opens a terminal on it, its group all of them', () => {
    const pi = { id: 'pi', name: 'pi', also: [], detail: null, group: 'Home', colour: null }
    for (const { item } of candidates(world({ hosts: [pi] }))) chose(item)
    chose({
      name: 'connect',
      key: null,
      kind: 'connect',
      label: 'emil@box',
      wanted: { user: 'emil', hostname: 'box', port: null },
    })
    expect(asked).toEqual(['host "pi"', 'hosts ["pi"]', 'connect {"user":"emil","hostname":"box","port":null}'])
  })
})
test('the look a row tries on is the theme, the mode or the accent it names, over what was kept', () => {
  const kept = { id: 'default', scheme: 'system' as const, accent: 'violet' }
  const look = (id: string, disabled = false) => lookOf(rowOf({ commands: [command(id, id, { disabled })] }), kept)
  expect(look('theme:file:rose')).toEqual({ ...kept, id: 'file:rose' })
  expect(look('scheme:dark')).toEqual({ ...kept, scheme: 'dark' })
  expect(look('accent:teal')).toEqual({ ...kept, accent: 'teal' })
  for (const one of [look('themes'), look('scheme:dark', true), lookOf(undefined, kept)]) expect(one).toBeNull()
})
