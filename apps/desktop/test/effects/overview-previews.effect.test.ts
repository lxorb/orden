import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { idle } from './settle'

const asked = vi.hoisted(() => [] as string[])
vi.mock('../../src/lib/surfaces/src/api', async (original) => {
  const Drawn = (await import('./Drawn.svelte')).default
  const real = await original<typeof import('../../src/lib/surfaces/src/api')>()
  const drawn = (as: string) => () => {
    asked.push(as)
    return Promise.resolve(Drawn)
  }
  return {
    ...real,
    tabSurfaces: Object.fromEntries(Object.keys(real.tabSurfaces).map((as) => [as, drawn(as)])),
  }
})
vi.mock('../../src/lib/terminal/src/sessions.svelte', () => ({
  screenOf: () => ({ text: '$ make\nall done', cols: 80 }),
}))
await import('../../src/lib/terminal-ports')
const { workspace } = await import('../../src/lib/workspace/src/api')
const { NoteDoc, Tab } = await import('../../src/lib/documents/src/api')
const { TAB_KINDS } = await import('../../src/lib/tab-kinds/src/api')
const { faces } = await import('../../src/lib/overview/src/faces.svelte')
const { scrollbackOf } = await import('../../src/lib/overview/src/previews')
const { EXPERIMENTAL_WORD, EXPLORER_WORD, hiddenKinds } = await import('../../src/lib/gates/src/api')
const Offstage = (await import('../../src/lib/overview/src/Offstage.svelte')).default
const made = (kind: keyof typeof TAB_KINDS) =>
  new Tab(new NoteDoc({ kind, path: null, name: `A ${kind}`, text: '', dirty: false }, () => undefined), 'pane')
let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  shown = undefined
})
test('every kind that is drawn from itself is drawn off the screen once, and kept as its window’s picture, not as the stage that hides it', async () => {
  hiddenKinds.hidden = [EXPERIMENTAL_WORD, EXPLORER_WORD]
  const kinds = Object.entries(TAB_KINDS)
    .filter(([kind, traits]) => traits.preview === 'drawn' && (__AI__ || kind !== 'chat'))
    .map(([kind]) => kind as keyof typeof TAB_KINDS)
  expect(kinds.length).toBeGreaterThan(5)
  const tabs = kinds.map(made)
  workspace.tabs = tabs
  asked.length = 0
  const target = document.createElement('div')
  document.body.append(target)
  shown = mount(Offstage, { target, props: { tabs, width: 800, height: 600 } })
  flushSync()
  await vi.waitFor(
    () => {
      flushSync()
      expect(tabs.every((tab) => faces.of(tab.id)?.html)).toBe(true)
    },
    { timeout: 20_000, interval: 25 },
  )
  for (const tab of tabs) {
    expect(faces.of(tab.id)?.html, tab.kind).toContain('drawn:')
    expect(faces.of(tab.id)?.html, tab.kind).not.toContain('offstage')
  }
  expect(asked).toContain('todos')
  expect(asked).not.toContain('view')
  target.remove()
})
test('an explorer, with the explorer switched off, is not drawn off the screen either', async () => {
  hiddenKinds.hidden = []
  const tab = made('explorer')
  workspace.tabs = [tab]
  asked.length = 0
  const target = document.createElement('div')
  document.body.append(target)
  shown = mount(Offstage, { target, props: { tabs: [tab], width: 800, height: 600 } })
  flushSync()
  await idle(3000)
  expect([asked, faces.of(tab.id)?.html]).toEqual([[], undefined])
  target.remove()
})
test('a terminal’s window is its screen as it is now, not only what was written down of it', async () => {
  const tab = new Tab(
    new NoteDoc({ kind: 'terminal', path: null, name: 'Shell', text: '', dirty: false }, () => undefined),
    'pane',
  )
  expect((await scrollbackOf(tab))?.text).toBe('$ make\nall done')
})
