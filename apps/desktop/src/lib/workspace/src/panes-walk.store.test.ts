import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { disk, machine } from '../../../../test/machine'
import { type Frame, type Landing, type Pane, panesIn } from '../../panes/src/api'
import type { Tab } from '../../documents/src/api'
import { panesOf } from '../../session/src/api'

vi.mock('../../platform/src/tauri', () => machine())
vi.mock('../../platform/src/api', () => ({
  markPainted: () => undefined,
}))
vi.stubGlobal('navigator', { userAgent: '' })
const SPACES = [
  { id: 'one', name: 'One', root: '/spaces/One' },
  { id: 'two', name: 'Two', root: '/spaces/Two' },
]
const [FROM, COUNT] = [Number(process.env.WALK_FROM ?? 1), Number(process.env.WALK_COUNT ?? 12)]
const STEPS = 30
type Workspace = (typeof import('./api'))['workspace']
type Plant = (ws: Workspace) => void
type Zone = Extract<Landing, { kind: 'pane' }>['zone']

function dice(seed: number) {
  let at = seed
  const next = () => {
    at = (at + 0x6d2b79f5) | 0
    let mixed = Math.imul(at ^ (at >>> 15), 1 | at)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
  return {
    chance: (share: number) => next() < share,
    any: <T>(all: readonly T[]): T | undefined => all[Math.floor(next() * all.length)],
    of: <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)] as T,
  }
}
async function newWindow(plant?: Plant) {
  vi.resetModules()
  const { startup } = await import('../../launch/src/api')
  const turn = startup.turn.bind(startup)
  startup.turn = (stage) => (stage === 'doors' ? new Promise(() => undefined) : turn(stage))
  const { acrossStarting, essentials, spaceSets, workspace: ws } = await import('./api')
  plant?.(ws)
  await (await acrossStarting()).startAcross()
  await ws.restore()
  const { sets } = await spaceSets()
  await sets.wake()
  const { prompt } = await import('../../ui-kit/src/api')
  vi.spyOn(prompt, 'choose').mockResolvedValue('discard')
  const { openEssential } = await essentials()
  await settle()
  return { ws, sets, openEssential }
}
type Window = Awaited<ReturnType<typeof newWindow>>
const named = (tab: Tab) =>
  `${tab.kind} ${tab.path ?? (tab.note.text.trim() || tab.name)}${tab.essential === null ? '' : ' kept'}`
function drawn({ ws }: Window, frame: Frame, front: boolean): unknown {
  if (frame.kind === 'split')
    return [frame.along, ...frame.parts.map((one) => [one.share.toFixed(2), drawn({ ws } as Window, one.frame, front)])]
  const held = ws.heldIn(frame.id)
  const views = (tab: Tab) => ws.tabs.filter((one) => one.note === tab.note).length
  return {
    strip: held.filter((one) => one.essential === null).map((one) => `${named(one)}, ${views(one)} views`),
    kept: held.filter((one) => one.essential !== null).map(named),
    linked: frame.linked,
    stacked: frame.stacked,
    ...(front ? { front: held.filter((one) => one.id === frame.activeTabId).map(named) } : {}),
  }
}
function arranged(win: Window) {
  const { ws, sets } = win
  const front = ws.panes.all.every((one) => one.activeTabId !== null)
  const frames = SPACES.map(({ id }) => (sets.tabsOf(id).length ? sets.frameOf(id) : null))
  const inUse = front && ws.tabs.length ? ws.panes.all.indexOf(ws.panes.focused) : null
  return { on: sets.on, inUse, spaces: frames.map((one) => one && drawn(win, one, front && one === ws.panes.frame)) }
}
function wrongIn({ ws, sets }: Window): string[] {
  const inSpace = SPACES.map(({ id }) => {
    const frame = sets.frameOf(id)
    return { panes: frame ? panesIn(frame) : [], tabs: sets.tabsOf(id) }
  })
  const panes = inSpace.flatMap((one) => one.panes)
  const shows = ({ id, activeTabId }: Pane) =>
    activeTabId === null || ws.heldIn(id).some((one) => one.id === activeTabId)
  const twice = (all: readonly unknown[]) => new Set(all).size !== all.length
  const files = ws.tabs.flatMap(({ path, note }) => (path === null ? [] : [{ path, note }]))
  return Object.entries({
    'a tab is in no pane, or in two': ws.tabs.some((tab) => panes.filter((one) => one.id === tab.paneId).length !== 1),
    'a pane beside others is empty': ws.panes.count > 1 && ws.panes.all.some((one) => !ws.heldIn(one.id).length),
    'a pane shows a tab it does not hold': !ws.panes.all.every(shows),
    'no pane is in use': !ws.panes.all.includes(ws.panes.focused),
    'a file is two documents': files.some((one) =>
      files.some((other) => other.path === one.path && other.note !== one.note),
    ),
    'a draft is two documents': twice(
      ws.opened.shown.flatMap(({ path, text }) => (path === null && text.startsWith('draft ') ? [text] : [])),
    ),
    'a space has Settings twice': inSpace.some(({ tabs }) => tabs.filter((one) => one.kind === 'settings').length > 1),
    'a space has a kept note twice': inSpace.some(({ tabs }) => twice(tabs.flatMap((one) => one.essential ?? []))),
  }).flatMap(([what, is]) => (is ? [what] : []))
}
function firstWindow(plant?: Plant) {
  disk.reset()
  localStorage.clear()
  for (const { root } of SPACES) {
    disk.folders.add(root)
    for (const name of ['a', 'b', 'c', 'd', 'e']) disk.files.set(`${root}/${name}.md`, `${root} ${name}\n`)
  }
  localStorage.setItem('orden:workspace', JSON.stringify({ version: 2, spaces: SPACES, activeSpace: 'one' }))
  return newWindow(plant)
}
async function walk(seed: number, plant?: Plant): Promise<string | null> {
  const { chance, any, of } = dice(seed)
  let win = await firstWindow(plant)
  let made = 0
  const said: string[] = []
  const owed: unknown[] = []
  const before = new Map<string, string>()
  const mayGo = new Set<string>()
  const wrong = (why: string, ...more: unknown[]) =>
    [`seed ${seed}: ${why}`, ...more.map((one) => JSON.stringify(one)), ...said].join('\n  ')
  async function allOwed() {
    await Promise.all(owed.splice(0))
    await settle()
  }
  const steps: Record<string, () => unknown> = {
    open: () => win.ws.openEntry(file(), chance(0.3) ? { beside: true, activate: false } : {}),
    peek() {
      if (win.ws.previewTabId !== null) mayGo.add(win.ws.previewTabId)
      return win.ws.openEntry(file(), { preview: true })
    },
    write() {
      win.ws.openUnsaved('note', '').note.replace(`draft ${(made += 1)}`, true)
    },
    settings: () => win.ws.openSettings(),
    blank: () => win.ws.newTab(pane().id),
    close() {
      const tab = inStrip()
      if (tab) closing([tab], () => win.ws.close(tab.id))
    },
    closeAll() {
      const { id } = pane()
      return closing(win.ws.tabsIn(id), () => win.ws.closeAllIn(id))
    },
    closePane() {
      const { id } = pane()
      if (win.ws.panes.count > 1) return closing(win.ws.heldIn(id), () => win.ws.closePane(id))
    },
    undo: () => win.ws.reopenClosed(),
    split() {
      if (win.ws.panes.count < 5) win.ws.split(of(['row', 'column']), inStrip()?.id)
    },
    aside() {
      if (win.ws.panes.count < 5) return win.ws.openAside(file())
    },
    strip() {
      const [tab, { id: paneId }] = [inStrip(), pane()]
      const before = chance(0.7) ? (any(win.ws.tabsIn(paneId))?.id ?? null) : null
      if (tab) win.ws.dropTab(tab.id, { kind: 'strip', paneId, before })
    },
    zone() {
      const [tab, { id: paneId }] = [inStrip(), pane()]
      const zone = of<Zone>(['left', 'right', 'top', 'bottom', 'middle'])
      if (!tab || win.ws.panes.count > 4 || (zone !== 'middle' && !win.ws.canLand(zone, paneId, tab.id))) return
      win.ws.dropTab(tab.id, { kind: 'pane', paneId, zone })
    },
    toPane() {
      const tab = any(shown())
      if (tab) win.ws.moveTab(tab.id, pane().id)
    },
    focus: () => win.ws.focusPane(pane().id),
    front() {
      const tab = any(shown())
      if (tab) win.ws.activate(tab.id)
    },
    deselect: () => win.ws.deselect(pane().id),
    stack: () => win.ws.toggleStacked(pane().id),
    link: () => win.ws.toggleLink(pane().id),
    keep: () => win.ws.bookmarks.toggle(win.ws.bookmarks.forEntry({ path: file(), is_dir: false })),
    essential() {
      const path = any(win.ws.essentialsOf(root()))
      if (path) return win.openEssential(path)
    },
    space: () => win.ws.showSpace(of(SPACES).id),
    toSpace() {
      const [tab, { id }] = [inStrip(), of(SPACES)]
      if (tab?.kind === 'settings') mayGo.add(tab.id)
      return tab && win.sets.adopt([tab], id, false)
    },
    rename: () => win.ws.rename(file(), `r${(made += 1)}.md`),
    narrow: () => win.ws.collapsePanes(),
  }
  const whole: Record<string, () => Promise<string | null>> = {
    async layout() {
      const was = arranged(win).spaces[SPACES.findIndex((one) => one.id === win.sets.on)]
      const gone = win.ws.active
      const only = gone?.path && win.ws.tabs.filter((one) => one.note === gone.note).length === 1
      if (!only || win.ws.panes.all.some((one) => one.activeTabId === null)) return null
      win.ws.saveLayout('kept')
      closing(shown(), () => win.ws.close(gone.id))
      await win.ws.useLayout('kept')
      const now = arranged(win).spaces[SPACES.findIndex((one) => one.id === win.sets.on)]
      return JSON.stringify(was) === JSON.stringify(now) ? null : wrong('a layout came back otherwise', was, now)
    },
    async closeAndUndo() {
      const [tab, { id }] = [inStrip(), pane()]
      const all = tab && chance(0.5) ? [tab] : win.ws.tabsIn(id)
      const back = (one: Tab) =>
        (one.path?.startsWith(root()) ?? (!!one.note.text && one.note.home === win.sets.on)) &&
        win.ws.tabs.filter((t) => t.note === one.note).length === 1
      if (!all.length || !all.every(back)) return null
      const [was, panes] = [bare(), win.ws.panes.count]
      await closing(all, () => win.ws.closeMany(all.map((one) => one.id)))
      const paneWent = win.ws.panes.count < panes
      await settle()
      await win.ws.reopenClosed()
      await settle()
      const now = bare()
      const same = paneWent ? was.tabs === now.tabs : JSON.stringify(was) === JSON.stringify(now)
      return same ? null : wrong('the undo of a close brought back something else', was, now)
    },
    async restart() {
      const { on } = win.sets
      for (const { id } of SPACES) await win.ws.showSpace(id)
      await win.ws.showSpace(on)
      await win.ws.writesSettled()
      win.ws.persist()
      await win.ws.persisted
      const [was, closed] = [arranged(win), win.ws.closed.stack.length]
      for (const one of win.ws.tabs) mayGo.add(one.id)
      win.ws.persist = () => undefined
      win = await newWindow(plant)
      const now = { ...arranged(win), ...(was.inUse === null ? { inUse: null } : {}) }
      const left = (one: object) =>
        JSON.stringify(one, (key, value: unknown) => (key === 'front' && was.inUse === null ? undefined : value))
      if (left(was) !== left(now)) return wrong('a start brought back something else', was, now)
      return win.ws.closed.stack.length === closed ? null : wrong('a start lost a closed tab')
    },
  }
  const root = () => win.ws.activeSpace?.root ?? ''
  const file = () => of([...disk.files.keys()].filter((one) => one.startsWith(`${root()}/`) && one.endsWith('.md')))
  const shown = () => win.ws.tabs.filter((one) => win.ws.panes.at(one.paneId))
  const inStrip = () => any(shown().filter((one) => one.essential === null))
  const pane = () => of(win.ws.panes.all)
  const bare = () => ({
    tabs: win.ws.tabs.map(named).sort().join(),
    strips: win.ws.panes.all.map((one) => win.ws.tabsIn(one.id).map(named)),
  })
  function closing(tabs: readonly Tab[], run: () => unknown) {
    for (const one of tabs) mayGo.add(one.id)
    return run()
  }
  for (let step = 0; step <= STEPS; step += 1) {
    const last = step === STEPS
    const together = !last && chance(0.8)
    const what = last ? 'restart' : of(Object.keys(together ? steps : whole))
    if (!owed.length) {
      before.clear()
      mayGo.clear()
    }
    if (!together) await allOwed()
    for (const one of win.ws.tabs) {
      before.set(one.id, named(one))
      if (one.kind === 'note' && one.path === null && !one.dirty) mayGo.add(one.id)
    }
    said.push(what)
    const why = together ? owed.push(steps[what]?.()) && null : await whole[what]?.()
    if (why) return why
    if (together && seed % 2 === 0 && chance(0.5)) continue
    await allOwed()
    said.push(`  ${JSON.stringify(arranged(win))}`)
    const lost = [...before].find(([id]) => !mayGo.has(id) && !win.ws.tabs.some((one) => one.id === id))
    if (lost) return wrong(`${lost[1]} is gone`)
    const [first] = wrongIn(win)
    if (first) return wrong(first)
  }
  win.ws.persist = () => undefined
  return null
}
async function walked(from: number, count: number, plant?: Plant): Promise<string[]> {
  const out: string[] = []
  for (let seed = from; seed < from + count; seed += 1) out.push((await walk(seed, plant)) ?? '')
  return out.filter(Boolean)
}
test(
  'no walk over panes and tabs loses a tab, and a start brings all of them back',
  { timeout: 3_000_000 },
  async () => {
    expect((await walked(FROM, COUNT)).join('\n\n')).toBe('')
  },
)
test('a draft closed in one of its two panes is still that draft when it is reopened two starts later', async () => {
  let { ws } = await firstWindow()
  const { id, note } = ws.openUnsaved('note', '')
  note.replace('draft', true)
  ws.split('row', id)
  ws.close(id)
  for (let start = 0; start < 2; start += 1) {
    ws.persist()
    await ws.persisted
    ws.persist = () => undefined
    ws = (await newWindow()).ws
  }
  await ws.reopenClosed()
  expect(ws.opened.shown.map((one) => one.text)).toEqual(['draft'])
  ws.persist = () => undefined
})
test.each<[string, Plant]>([
  ['a pane left empty stays', (ws) => vi.spyOn(ws.panes, 'left').mockReturnValue()],
  ['a document is not known again', (ws) => vi.spyOn(ws.opened, 'knownAs').mockReturnValue(null)],
  [
    'the session leaves out a third tab',
    (ws) => {
      const layout = ws.layout.bind(ws)
      vi.spyOn(ws, 'layout').mockImplementation((...all) => {
        const said = layout(...all)
        for (const one of panesOf(said.frame)) one.tabs.splice(2, 1)
        return said
      })
    },
  ],
])(
  'the walk finds it when %s',
  async (_, plant) => {
    expect(await walked(1, 12, plant)).not.toEqual([])
  },
  60_000,
)
