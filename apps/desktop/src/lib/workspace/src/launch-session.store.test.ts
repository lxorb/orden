import { describe, expect, test, vi } from 'vitest'
import { elapse, settle } from '../../../../test/effects/settle'
import { disk, machine } from '../../../../test/machine'
import { withLook } from '../../../../test/look'
import { appStarts, doorsShut } from '../../../../test/app-lives'

const held = vi.hoisted(() => ({
  stopAt: -1,
  stopOn: null as string | null,
  stuck: null as string | null,
  count: 0,
  reached: false,
  gate: null as Promise<void> | null,
  asked: [] as string[],
}))
vi.mock('../../platform/src/tauri', () =>
  machine({
    invoke: withLook(async (command: string, args?: Record<string, unknown>) => {
      held.asked.push(command)
      const stops = held.count++ === held.stopAt || held.stopOn === command
      if (stops) {
        held.stopOn = null
        held.reached = true
        await held.gate
      }
      if (held.stuck !== null && JSON.stringify(args ?? {}).includes(held.stuck)) {
        held.reached = true
        await held.gate
      }
      return disk.invoke(command, args)
    }),
  }),
)
vi.stubGlobal('navigator', { userAgent: '' })
vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
const ONE = '/spaces/One'
const TWO = '/spaces/Two'
const DRAFT = 'ONLY-IN-THE-SESSION\n'
const TYPED = 'TYPED-ON-THE-NOTE'
const IN_A_SET = 'WORDS-IN-A-SET-OUT-OF-SIGHT\n'
const CLOSED = 'CLOSED-WORDS'
const draft = (fields: object) => ({
  kind: 'note',
  name: 'a.md',
  doc: '',
  dirty: false,
  cursor: 0,
  scroll: 0,
  ...fields,
})
const one = (id: string, tabs: object[]) => ({
  frame: { kind: 'pane', pane: { id, active: 0, linked: false, tabs } },
  focused: id,
  panel: null,
})
const SESSION = {
  version: 2,
  spaces: [
    { id: 'one', name: 'One', root: ONE },
    { id: 'two', name: 'Two', root: TWO },
  ],
  activeSpace: 'one',
  panel: null,
  layout: one('p1', [
    draft({ path: `${ONE}/slow.md`, name: 'slow.md' }),
    draft({ path: null, name: 'Untitled', doc: DRAFT, dirty: true }),
    draft({
      path: `${ONE}/b.md`,
      name: 'b.md',
      doc: `base\n${TYPED}\n`,
      base: 'base\n',
      dirty: true,
    }),
  ]),
  closed: [
    {
      paneId: 'p1',
      at: 0,
      draft: draft({
        path: `${ONE}/closed.md`,
        name: 'closed.md',
        doc: `base\n${CLOSED}\n`,
        base: 'base\n',
        dirty: true,
      }),
    },
  ],
  sets: {
    on: 'one',
    aside: {
      two: {
        right: null,
        layout: one('p2', [
          draft({ path: `${TWO}/c.md`, name: 'c.md' }),
          draft({ path: null, name: 'Untitled', doc: IN_A_SET, dirty: true }),
        ]),
      },
    },
  },
}
const two = (root: string, left: string, right: string) => {
  const side = (id: string, name: string) => one(id, [draft({ path: `${root}/${name}`, name })]).frame
  const frame = { kind: 'split', id: 's', along: 'row', fraction: 0.5, sides: [side('p1', left), side('p2', right)] }
  return { frame, focused: 'p2', panel: null }
}
const PAIRS = {
  ...SESSION,
  layout: two(ONE, 'slow.md', 'b.md'),
  sets: { on: 'one', aside: { two: { layout: two(TWO, 'c.md', 'c.md') } } },
}
function freshDisk() {
  disk.reset()
  disk.folders.add(ONE)
  disk.folders.add(TWO)
  disk.files.set(`${ONE}/slow.md`, 'slow\n')
  disk.files.set(`${ONE}/b.md`, 'base\n')
  disk.files.set(`${ONE}/closed.md`, 'base\n')
  disk.files.set(`${TWO}/c.md`, 'c\n')
}
function freshRound(session: object = SESSION) {
  freshDisk()
  localStorage.clear()
  localStorage.setItem('orden:workspace', JSON.stringify(session))
}
async function newWindow() {
  const { acrossStarting, workspace } = await appStarts(doorsShut)
  await (await acrossStarting()).startAcross()
  return workspace
}
type Workspace = Awaited<ReturnType<typeof newWindow>>
const session = () => localStorage.getItem('orden:workspace') ?? ''
function kept(words: string, path?: string) {
  return session().includes(words.trim()) || (path ? disk.files.get(path)?.includes(words) : false)
}
async function allIn(workspace: Workspace) {
  const { sets } = await import('./sets.svelte')
  await sets.wake()
  await workspace.writesSettled()
  workspace.persist()
  let last: Promise<boolean>
  do {
    last = workspace.persisted
    await last
    await settle()
  } while (last !== workspace.persisted)
  return workspace.tabs.map((tab) => tab.note.text)
}
async function goodLaunch() {
  held.stopAt = -1
  const workspace = await newWindow()
  await workspace.restore()
  const words = await allIn(workspace)
  expect(words).toContain(DRAFT)
  expect(words).toContain(IN_A_SET)
  expect(words.some((one) => one.includes(TYPED))).toBe(true)
  expect(disk.files.get(`${ONE}/b.md`)).toContain(TYPED)
  await vi.waitFor(() => expect(disk.files.get(`${ONE}/closed.md`)).toContain(CLOSED), { timeout: 5000 })
  return workspace
}
async function roundTrips() {
  freshRound()
  held.stopAt = -1
  held.count = 0
  held.asked = []
  const workspace = await newWindow()
  await workspace.restore()
  await allIn(workspace)
  return held.count
}
test('typed words go into their file and not into the session too, unless the file does not answer', async () => {
  freshRound({ version: 2, spaces: SESSION.spaces, activeSpace: 'one', panel: null, layout: one('p1', []) })
  held.stopAt = -1
  const path = `${ONE}/slow.md`
  const workspace = await newWindow()
  await workspace.restore()
  await workspace.open(path)
  const note = workspace.active!.note
  const put = vi.spyOn(localStorage, 'setItem')
  vi.useFakeTimers()
  let answer: () => void = () => undefined
  held.gate = new Promise((go) => (answer = go))
  held.stopOn = 'write_note'
  note.replace('ANSWERED\n', true)
  await elapse(1500)
  answer()
  await elapse(1500)
  expect(disk.files.get(path)).toBe('ANSWERED\n')
  expect(put.mock.calls.filter(([, text]) => text.includes('ANSWERED'))).toEqual([])
  held.gate = new Promise(() => undefined)
  held.stuck = path
  note.replace('UNANSWERED\n', true)
  await elapse(4000)
  expect(session()).toContain('UNANSWERED')
  held.stuck = null
  vi.useRealTimers()
})
test('a note last open for reading is read again after a start, in its tab and when it is opened', async () => {
  const tabs = [draft({ path: `${ONE}/slow.md`, name: 'slow.md' }), draft({ path: `${ONE}/b.md`, name: 'b.md' })]
  freshRound({ version: 2, spaces: SESSION.spaces, activeSpace: 'one', panel: null, layout: one('p1', tabs) })
  held.stopAt = -1
  const before = await newWindow()
  await before.restore()
  for (const { id } of before.tabs) before.toggleReading(id)
  before.close(before.tabs[1]!.id)
  await allIn(before)
  const workspace = await newWindow()
  await workspace.restore()
  await workspace.open(`${ONE}/b.md`)
  expect(workspace.tabs.map((tab) => tab.reading)).toEqual([true, true])
})
describe('a persist while the session is coming back', () => {
  test('changes nothing before the session is read', async () => {
    freshRound()
    const workspace = await newWindow()
    workspace.persist()
    expect(session()).toBe(JSON.stringify(SESSION))
    await goodLaunch()
  })
  test('keeps everything, at every round trip of a launch, and a good launch after it brings it back', async () => {
    const trips = await roundTrips()
    expect(trips).toBeGreaterThan(5)
    for (let at = 0; at < trips; at += 1) {
      freshRound()
      held.gate = new Promise(() => undefined)
      held.reached = false
      held.count = 0
      held.stopAt = at
      const workspace = await newWindow()
      void workspace.restore().then(() => allIn(workspace))
      await vi.waitFor(() => expect(held.reached).toBe(true), { timeout: 5000 })
      workspace.persist()
      const lost = [
        kept(DRAFT) ? null : 'draft',
        kept(TYPED, `${ONE}/b.md`) ? null : 'typed',
        kept(IN_A_SET) ? null : 'set',
        kept(CLOSED, `${ONE}/closed.md`) ? null : 'closed',
      ].filter(Boolean)
      expect(lost, `round trip ${at}, ${held.asked[at]}`).toEqual([])
      await goodLaunch()
    }
  }, 240_000)
  test('a closed note on a disk that never answers holds up nothing, and its words wait for the next launch', async () => {
    freshRound()
    held.stopAt = -1
    held.stuck = 'closed.md'
    held.gate = new Promise(() => undefined)
    const workspace = await newWindow()
    await workspace.restore()
    expect(await allIn(workspace)).toContain(DRAFT)
    expect(kept(CLOSED)).toBe(true)
    held.stuck = null
    await goodLaunch()
  })
  test('words deleted from a reopened note stay deleted when the disk answers late for its closed tab', async () => {
    const own = `${ONE}/late.md`
    const closed = SESSION.closed.map((shut) => ({ ...shut, draft: { ...shut.draft, path: own, name: 'late.md' } }))
    freshRound({ ...SESSION, closed })
    disk.files.set(own, 'base\n')
    held.stopAt = -1
    held.stuck = 'late.md'
    let answer: () => void = () => undefined
    held.gate = new Promise((go) => (answer = go))
    held.reached = false
    const workspace = await newWindow()
    await workspace.restore()
    await vi.waitFor(() => expect(held.reached).toBe(true))
    held.stuck = null
    await workspace.reopenClosed()
    const note = workspace.active!.note
    expect(note.text).toContain(CLOSED)
    await workspace.writesSettled()
    note.replace('base\n', true)
    await workspace.writesSettled()
    answer()
    await allIn(workspace)
    expect([note.text, disk.files.get(own)]).toEqual(['base\n', 'base\n'])
  })
  test('a launch that fails keeps what it read for the next', async () => {
    freshRound()
    held.stopAt = -1
    const workspace = await newWindow()
    vi.spyOn(workspace, 'built').mockRejectedValue(new Error('the disk went'))
    await expect(workspace.restore()).rejects.toThrow('the disk went')
    workspace.persist()
    expect(session()).toContain(DRAFT.trim())
    await goodLaunch()
  })
  test('a tab opened meanwhile is written with what is coming, and lands once', async () => {
    freshRound()
    disk.files.set(`${ONE}/gap.md`, 'gap\n')
    let open: () => void = () => undefined
    held.gate = new Promise((go) => (open = go))
    held.reached = false
    held.stopAt = -1
    held.stopOn = 'read_note'
    const workspace = await newWindow()
    const restoring = workspace.restore()
    await vi.waitFor(() => expect(workspace.tree && held.reached).toBe(true), { timeout: 5000 })
    await workspace.open(`${ONE}/gap.md`)
    workspace.persist()
    const written = session()
    expect(written).toContain(DRAFT.trim())
    expect(written).toContain('gap.md')
    expect(written).toContain('slow.md')
    open()
    await restoring
    const paths = workspace.tabs.map((tab) => tab.path)
    expect(paths.filter((one) => one === `${ONE}/gap.md`)).toHaveLength(1)
    expect(workspace.tabs.map((tab) => tab.note.text)).toContain(DRAFT)
  })
  test.each([
    [
      'a flat strip',
      {
        tabs: [
          draft({ path: `${ONE}/slow.md`, name: 'slow.md' }),
          draft({ path: null, name: 'Untitled', doc: DRAFT, dirty: true }),
        ],
        active: 0,
      },
      DRAFT.trim(),
    ],
    ['a list of paths', { openPaths: [`${ONE}/slow.md`], activePath: `${ONE}/slow.md` }, 'slow.md'],
  ])('holds for a session written as %s', async (_, shape, words) => {
    freshRound({ spaces: SESSION.spaces, activeSpace: 'one', panel: null, ...shape })
    let open: () => void = () => undefined
    held.gate = new Promise((go) => (open = go))
    held.reached = false
    held.count = 0
    held.stopAt = 0
    const workspace = await newWindow()
    const restoring = workspace.restore()
    await vi.waitFor(() => expect(held.reached).toBe(true), { timeout: 5000 })
    workspace.persist()
    expect(session()).toContain(words)
    open()
    held.stopAt = -1
    await restoring
    expect(workspace.tabs.map((tab) => tab.path)).toContain(`${ONE}/slow.md`)
    workspace.persist()
    expect(session()).toContain('"layout"')
  })
  const strips = (workspace: Workspace) =>
    workspace.panes.all.map(({ id }) => workspace.tabsIn(id).map((tab) => tab.name))
  test('a space left and shown again has its own tabs, though both sessions name their panes alike', async () => {
    freshRound(PAIRS)
    held.stopAt = -1
    const workspace = await newWindow()
    await workspace.restore()
    expect(workspace.closed.stack[0]?.paneId).toBe(workspace.panes.all[0]?.id)
    await workspace.showSpace('two')
    expect(strips(workspace)).toEqual([['c.md'], ['c.md']])
    await workspace.showSpace('one')
    expect(strips(workspace)).toEqual([['slow.md'], ['b.md']])
  })
  test.each([
    ['its panes, where an early tab is closed again', 'desktop' as const, [['slow.md'], ['b.md']]],
    ['one pane on a tablet', 'tablet' as const, [['slow.md', 'b.md']]],
  ])('comes back with the tab in front that was, in %s', async (_, device, back) => {
    freshRound(PAIRS)
    disk.files.set(`${ONE}/gap.md`, 'gap\n')
    let open: () => void = () => undefined
    held.gate = new Promise((go) => (open = go))
    held.reached = false
    held.stopAt = -1
    held.stopOn = 'read_note'
    const workspace = await newWindow()
    const { viewport } = await import('../../ui-kit/src/api')
    viewport.device = device
    const restoring = workspace.restore()
    await vi.waitFor(() => expect(workspace.tree && held.reached).toBe(true), { timeout: 5000 })
    await workspace.open(`${ONE}/gap.md`)
    workspace.close(workspace.activeTabId!, false)
    open()
    await restoring
    expect(strips(workspace)).toEqual(back)
    expect(workspace.active?.name).toBe('b.md')
  })
  test('a set whose build fails stays as it was read, and builds on the next asking', async () => {
    freshRound()
    held.stopAt = -1
    const workspace = await newWindow()
    await workspace.restore()
    const { sets } = await import('./sets.svelte')
    const spy = vi.spyOn(workspace, 'built').mockRejectedValueOnce(new Error('the disk went'))
    await sets.wake()
    spy.mockRestore()
    workspace.persist()
    expect(session()).toContain(IN_A_SET.trim())
    await sets.wake()
    expect(workspace.tabs.map((tab) => tab.note.text)).toContain(IN_A_SET)
  })
})
