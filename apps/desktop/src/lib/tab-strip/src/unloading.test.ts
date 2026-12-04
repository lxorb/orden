import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: () => Promise.resolve(undefined),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../../workspace/src/api')
const { NoteDoc, Tab } = await import('../../documents/src/api')
const { pages } = await import('../../web-tab/src/pages.svelte')
const { agentMarks } = await import('../../workspace/src/api')
const { prompt } = await import('../../ui-kit/src/prompt.svelte')
const { tabMenu } = await import('./menu')
const { mayUnload, pickedUnloadEntries, unload, unloadEntries, unloadPicked, unloadsAround } =
  await import('./unloading.svelte')
const { default: Moon } = await import('lucide/dist/esm/icons/moon.mjs')
const { chosen } = await import('./picking.svelte')
const { unloadTabs } = await import('./unload-choice.svelte')
type Tab = import('../../workspace/src/api').Tab
type TabKind = import('../../tab-kinds/src/api').TabKind
function add(kind: TabKind, name: string): Tab {
  const doc = new NoteDoc({ kind, path: null, name, text: '', dirty: false }, () => undefined)
  const tab = new Tab(doc, workspace.panes.focusedId)
  workspace.tabs = [...workspace.tabs, tab]
  return tab
}
function three(kind: TabKind = 'note'): [Tab, Tab, Tab] {
  const tabs: [Tab, Tab, Tab] = [add(kind, 'One'), add(kind, 'Two'), add(kind, 'Three')]
  for (const one of tabs) workspace.activate(one.id)
  return tabs
}
function labels(tab: Tab): string[] {
  return tabMenu(tab, tab.paneId).flatMap((row) => (row ? [row.label] : []))
}
const strip = () => workspace.tabsIn(workspace.panes.focusedId).map((one) => one.shown)
let parked: [string, boolean | undefined][] = []
beforeEach(() => {
  workspace.panes.collapse()
  workspace.tabs = []
  agentMarks.on = {}
  unloadTabs.set(true)
  parked = []
  vi.spyOn(pages, 'park').mockImplementation((id: string, hidden?: boolean) => {
    parked.push([id, hidden])
    return Promise.resolve()
  })
})
afterEach(() => {
  vi.restoreAllMocks()
})
describe('the setting', () => {
  test('is off out of the box, and off the menu offers none of it', () => {
    localStorage.removeItem('orden:unload-tabs')
    unloadTabs.set(false)
    const [one] = three()
    expect(labels(one).filter((label) => label.startsWith('Unload'))).toEqual([])
  })
  test('on, a tab offers its three rows, in front of the ones that close', () => {
    const [one] = three()
    const rows = labels(one)
    expect(rows).toEqual(expect.arrayContaining(['Unload tab', 'Unload other tabs', 'Unload tabs to the right']))
    expect(rows.indexOf('Unload tabs to the right')).toBeLessThan(rows.indexOf('Close'))
  })
  test('every unload row wears the moon, a tab put to sleep, wherever it is offered (lxorb/orden-issues#1977)', () => {
    const [one, two] = three()
    const rows = [...unloadEntries(one), ...pickedUnloadEntries([one, two])].flatMap((row) => (row ? [row] : []))
    expect(rows.map((row) => row.label)).toEqual([
      'Unload tab',
      'Unload other tabs',
      'Unload tabs to the right',
      'Unload tabs',
    ])
    for (const row of rows) expect(row.icon, row.label).toBe(Moon)
  })
})
describe('what can be unloaded', () => {
  test('is a tab whose kind comes back as it was', () => {
    for (const kind of ['note', 'canvas', 'pages', 'pdf', 'graph', 'web', 'view'] as const) {
      expect(mayUnload(add(kind, kind)), kind).toBe(true)
    }
  })
  test('is never a shell, the AI panel, a private page or an agent’s tab', () => {
    for (const kind of ['terminal', 'chat'] as const) {
      const tab = add(kind, kind)
      expect(mayUnload(tab), kind).toBe(false)
      expect(unloadEntries(tab).map((row) => row?.label)).not.toContain('Unload tab')
    }
    const secret = add('web', 'Private')
    secret.inPrivate = true
    expect(mayUnload(secret)).toBe(false)
    const lent = add('note', 'Lent')
    agentMarks.on = { [lent.id]: { colour: '#f00', stopped: false } as never }
    expect(mayUnload(lent)).toBe(false)
  })
  test('is never a tab already unloaded, nor a note drawn as a column of a stacked pane', () => {
    const [one, two] = three()
    one.unloaded = true
    expect(mayUnload(one)).toBe(false)
    workspace.panes.setStacked(two.paneId, true)
    expect(mayUnload(two)).toBe(false)
    workspace.panes.setStacked(two.paneId, false)
  })
  test('around a tab leaves out what cannot go, and greys a row with nothing to take', () => {
    const one = add('note', 'One')
    const shell = add('terminal', 'Shell')
    workspace.activate(one.id)
    expect(unloadsAround(one, 'others')).toEqual([])
    expect(unloadsAround(one, 'right')).toEqual([])
    const rows = unloadEntries(one).flatMap((row) => (row ? [row] : []))
    expect(rows.find((row) => row.label === 'Unload other tabs')?.disabled).toBe(true)
    expect(rows.find((row) => row.label === 'Unload tabs to the right')?.disabled).toBe(true)
    expect(shell.unloaded).toBe(false)
  })
})
describe('a tab unloaded', () => {
  test('keeps its place and its name, and its page is parked out of sight', async () => {
    const [one, two, three_] = three('web')
    const order = strip()
    await unload(one, 'tab')
    expect(one.unloaded).toBe(true)
    expect(strip()).toEqual(order)
    expect(workspace.active).toBe(three_)
    expect(two.unloaded).toBe(false)
    expect(parked).toEqual([[one.id, true]])
  })
  test('has what it owed the disk written first', async () => {
    const [one] = three()
    const said: string[] = []
    vi.spyOn(workspace, 'flush').mockImplementation(() => void said.push('flush'))
    vi.spyOn(workspace, 'writesSettled').mockImplementation(async () => {
      said.push('settled')
      expect(one.unloaded).toBe(false)
    })
    await unload(one, 'tab')
    expect(said).toEqual(['flush', 'settled'])
    expect(one.unloaded).toBe(true)
  })
  test('in front hands the pane to the tab used before it', async () => {
    const [, two, three_] = three()
    await unload(three_, 'tab')
    expect(workspace.active).toBe(two)
    expect(three_.unloaded).toBe(true)
  })
  test('in front with nothing used before it hands the pane to its neighbour, past tabs unloaded before', async () => {
    const one = add('note', 'One')
    const two = add('note', 'Two')
    const three_ = add('note', 'Three')
    add('note', 'Four')
    one.unloaded = true
    workspace.activate(two.id)
    workspace.panes.used = []
    await unload(two, 'tab')
    expect(workspace.active).toBe(three_)
  })
  test('in front with every other tab unloaded hands the pane to the neighbour closing would, not to nothing', async () => {
    const one = add('note', 'One')
    const two = add('note', 'Two')
    one.unloaded = true
    workspace.activate(two.id)
    workspace.panes.used = []
    await unload(two, 'tab')
    expect(workspace.active).toBe(one)
    expect(two.unloaded).toBe(true)
    expect(strip()).toEqual(['One', 'Two'])
  })
  test('alone in its pane leaves the pane showing nothing, and stays in the strip', async () => {
    const only = add('note', 'Only')
    workspace.activate(only.id)
    await unload(only, 'tab')
    expect(workspace.active).toBeNull()
    expect(strip()).toEqual(['Only'])
    expect(only.unloaded).toBe(true)
  })
  test('is not offered again until it has been shown', async () => {
    const [one] = three()
    await unload(one, 'tab')
    expect(labels(one)).not.toContain('Unload tab')
  })
})
describe('the tabs around one', () => {
  test('Unload other tabs shows the tab it was asked on and unloads every other', async () => {
    const [one, two, three_] = three()
    await unload(one, 'others')
    expect(workspace.active).toBe(one)
    expect([one, two, three_].map((tab) => tab.unloaded)).toEqual([false, true, true])
  })
  test('Unload tabs to the right takes only those after it, a shell among them left', async () => {
    const one = add('web', 'One')
    const two = add('web', 'Two')
    const shell = add('terminal', 'Shell')
    const four = add('web', 'Four')
    workspace.activate(one.id)
    await unload(two, 'right')
    expect([one, two, shell, four].map((tab) => tab.unloaded)).toEqual([false, false, false, true])
    expect(parked).toEqual([[four.id, true]])
  })
})
describe('a page with something in it that would be lost', () => {
  test('asks first, and kept, the tab stays loaded', async () => {
    const [one] = three('web')
    vi.spyOn(pages, 'losing').mockResolvedValue(true)
    const asked = vi.spyOn(prompt, 'confirm').mockResolvedValue(false)
    await unload(one, 'tab')
    expect(asked).toHaveBeenCalledOnce()
    expect(asked.mock.calls[0]?.[0].title).toBe(`Unload ${one.shown}?`)
    expect(one.unloaded).toBe(false)
    expect(parked).toEqual([])
  })
  test('let go of, it goes the same way', async () => {
    const [one, two] = three('web')
    vi.spyOn(pages, 'losing').mockResolvedValue(true)
    vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
    await unload(one, 'right')
    expect(two.unloaded).toBe(true)
    expect(parked.map(([id]) => id)).toContain(two.id)
  })
  test('and nothing is asked of a page with nothing in it', async () => {
    const [one] = three('web')
    vi.spyOn(pages, 'losing').mockResolvedValue(false)
    const asked = vi.spyOn(prompt, 'confirm')
    await unload(one, 'tab')
    expect(asked).not.toHaveBeenCalled()
    expect(one.unloaded).toBe(true)
  })
})
describe('tabs picked together', () => {
  test('a picked tab unloaded on its own leaves the pick, the others staying picked', async () => {
    const [one, two, three_] = three()
    chosen.hold(workspace.panes.focusedId, [one.id, two.id, three_.id])
    await unload(one, 'tab')
    expect(one.unloaded).toBe(true)
    expect(chosen.of(workspace.panes.focusedId)).toEqual([two, three_])
  })
  test('picked tabs unloaded as the others of one leave the pick, and one alone is no pick', async () => {
    const [one, two, three_] = three()
    chosen.hold(workspace.panes.focusedId, [one.id, two.id, three_.id])
    await unload(three_, 'others')
    expect([one.unloaded, two.unloaded]).toEqual([true, true])
    expect(chosen.of(workspace.panes.focusedId)).toEqual([])
    expect(workspace.active).toBe(three_)
  })
  test('offer Unload tabs, and unloaded, hand the pane to a tab not among them and are picked no more', async () => {
    const [one, two, three_] = three()
    chosen.hold(workspace.panes.focusedId, [two.id, three_.id])
    expect(labels(three_)).toContain('Unload tabs')
    await unloadPicked([two, three_])
    expect(workspace.active).toBe(one)
    expect([two.unloaded, three_.unloaded]).toEqual([true, true])
    expect(strip()).toEqual(['One', 'Two', 'Three'])
    expect(chosen.of(workspace.panes.focusedId)).toEqual([])
  })
})
