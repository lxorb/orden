import { providePort, webPages } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { SvelteSet } from 'svelte/reactivity'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { EditorView } from '@orden/editor'
import { settle } from '../../../../test/effects/settle'

vi.mock('../../platform/src/tauri', () => ({
  invoke: () => Promise.resolve(undefined),
}))
const guest = vi.hoisted(() => ({ viewOnly: false }))
vi.mock('../../sharing/src/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../sharing/src/api')>()
  return {
    canWriteIn: (...said: Parameters<typeof real.canWriteIn>) => !guest.viewOnly && real.canWriteIn(...said),
  }
})
vi.mock('@orden/editor', async (importOriginal) => {
  const real = await importOriginal<typeof import('@orden/editor')>()
  return { createEditor: vi.fn(real.createEditor) }
})
vi.mock('../../surfaces/src/api', () => {
  const counted = () => import('../test/Counted.svelte').then((one) => one.default)
  return {
    tabSurfaces: { terminal: counted, web: counted, time: counted, pass: counted },
  }
})
Element.prototype.scrollIntoView = () => undefined
Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
  get(this: HTMLElement) {
    return this.getAttribute('contenteditable') === 'true'
  },
})
const { createEditor } = await import('@orden/editor')
const { workspace } = await import('../../workspace/src/api')
const { views } = await import('../../panes/src/api')
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
const { counted } = await import('../test/counted')
const Pane = (await import('./Pane.svelte')).default
const Beside = (await import('../test/Beside.svelte')).default
const PaneTree = (await import('./PaneTree.svelte')).default
const { recentLog } = await import('../../platform/src/api')
const coming = new SvelteSet<string>()
const noPages = webPages()
providePort('web.pages', { ...noPages, of: (tab) => ({ ...noPages.of(tab), coming: coming.has(tab) }) })
let target: HTMLElement
let shown: ReturnType<typeof mount> | null = null
beforeEach(() => {
  viewport.device = 'desktop'
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  target = document.createElement('div')
  document.body.append(target)
  vi.mocked(createEditor).mockClear()
  counted.mounts = 0
  counted.shown = {}
  counted.throws = false
  counted.leaveThrows = false
  counted.ticks = 0
  guest.viewOnly = false
})
afterEach(() => {
  if (shown) void unmount(shown, { outro: false })
  shown = null
  target.remove()
  workspace.tabs = []
})
function opened(): { one: string; two: string; shell: string; paneId: string } {
  workspace.openBlank('One', 'The first note.')
  const one = workspace.active?.id ?? ''
  workspace.openBlank('Two', 'The second note.')
  const two = workspace.active?.id ?? ''
  workspace.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'kept' }), 'Shell', null, false)
  const shell = workspace.tabs.find((tab) => tab.kind === 'terminal')?.id ?? ''
  workspace.activate(one)
  return { one, two, shell, paneId: workspace.panes.focusedId }
}
const lines = (one: Element): string | null =>
  one.querySelector('.cm-content')
    ? [...one.querySelectorAll('.cm-content .cm-line')].map((line) => line.textContent).join('')
    : null
function written(): string {
  return [...target.querySelectorAll<HTMLElement>('.editor')].map((one) => lines(one) ?? '').join('|')
}
async function drawn(paneId: string): Promise<EditorView> {
  shown = mount(Pane, { target, props: { pane: workspace.panes.focused } })
  await vi.waitFor(() => {
    flushSync()
    expect(views.of(paneId)).toBeDefined()
  })
  return views.of(paneId)!
}
test('a note switched away from and back to keeps its editor, and is shown after one flush', async () => {
  const { one, two, paneId } = opened()
  const first = await drawn(paneId)
  const swapped = vi.spyOn(first, 'setState')
  workspace.activate(two)
  flushSync()
  expect(written()).toBe('The second note.')
  const second = views.of(paneId)
  expect(second).not.toBe(first)
  workspace.activate(one)
  flushSync()
  expect(written()).toBe('The first note.')
  expect(views.of(paneId)).toBe(first)
  expect(swapped).not.toHaveBeenCalled()
  expect(vi.mocked(createEditor)).toHaveBeenCalledTimes(2)
})
test.each(['one', 'shell'] as const)('a tab opened before the session is back stays as mounted: %s', async (which) => {
  const front = opened()[which]
  workspace.activate(front)
  await workspace.writesSettled()
  const { frame } = workspace.layout()
  if (frame.kind !== 'pane') throw new Error('one pane')
  const side = (id: string) => ({ kind: 'pane' as const, pane: { ...frame.pane, id } })
  const both = { id: 'both', along: 'row' as const, fraction: 0.5, sides: [side('left'), side('right')] }
  workspace.sets.read({ frame: { kind: 'split', ...both }, focused: 'right', panel: null } as never, undefined)
  shown = mount(Beside, { target })
  const node = () => target.querySelector(`[data-kept="${front}"]`)?.firstElementChild
  await vi.waitFor(() => {
    flushSync()
    expect(node()).toBeTruthy()
  })
  const before = node()
  await workspace.sets.land()
  flushSync()
  expect(workspace.panes.all.map(({ id }) => workspace.tabsIn(id).length)).toEqual([3, 3])
  expect(workspace.activeTabId).toBe(front)
  expect(node()).toBe(before)
})
test('the caret is kept in the tab, also in an editor that was away for the reading view', async () => {
  const tall = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
  const { one, paneId } = opened()
  await drawn(paneId)
  await settle()
  const kept = () => workspace.tabs.find((tab) => tab.id === one)?.place?.caret
  views.of(paneId)?.dispatch({ selection: { anchor: 3 } })
  await settle()
  expect(kept()).toBe(3)
  workspace.toggleReading(one)
  await settle()
  expect(views.of(paneId)).toBeUndefined()
  workspace.toggleReading(one)
  await settle()
  views.of(paneId)?.dispatch({ selection: { anchor: 9 } })
  await settle()
  expect(kept()).toBe(9)
  tall.mockRestore()
})
test('a note shown again after a terminal is not built again', async () => {
  const { one, shell, paneId } = opened()
  const first = await drawn(paneId)
  workspace.activate(shell)
  flushSync()
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('.counted')).not.toBeNull()
  })
  expect(written()).toBe('')
  expect(views.of(paneId)).toBeUndefined()
  workspace.activate(one)
  flushSync()
  expect(written()).toBe('The first note.')
  expect(views.of(paneId)).toBe(first)
  expect(vi.mocked(createEditor)).toHaveBeenCalledTimes(1)
  expect(target.querySelectorAll('.cm-content')).toHaveLength(1)
})
test('whatever a pane showed stays under a web page until that page stands in it (lxorb/orden-issues#2994)', async () => {
  const { one, two, shell, paneId } = opened()
  workspace.openPage('https://example.com/')
  const web = workspace.active?.id ?? ''
  workspace.activate(one)
  await drawn(paneId)
  const seen = () =>
    [...target.querySelectorAll<HTMLElement>('[data-kept]')]
      .filter((node) => !node.hidden && !node.matches('.unseen'))
      .map((node) => node.dataset.kept)
  for (const before of [one, shell]) {
    workspace.activate(two)
    flushSync()
    workspace.activate(before)
    flushSync()
    expect(seen()).toEqual([before])
    coming.add(web)
    workspace.activate(web)
    flushSync()
    expect(seen().sort()).toEqual([before, web].sort())
    expect(written()).toBe(before === one ? 'The first note.' : '')
    expect(target.querySelector<HTMLElement>(`[data-kept="${before}"]`)?.inert).toBe(true)
    coming.delete(web)
    flushSync()
    expect(seen()).toEqual([web])
    coming.add(web)
    flushSync()
    expect(seen()).toEqual([web])
  }
  workspace.activate(one)
  flushSync()
  expect(seen()).toEqual([one])
  coming.clear()
})
test('keeps no more than six editors, and a note let go of keeps its undo', async () => {
  const ids: string[] = []
  for (let at = 0; at < 8; at += 1) {
    workspace.openBlank(`Note ${at}`, `Words ${at}.`)
    ids.push(workspace.active?.id ?? '')
  }
  const paneId = workspace.panes.focusedId
  workspace.activate(ids[0] ?? '')
  const first = await drawn(paneId)
  first.dispatch({ changes: { from: 0, insert: 'Typed. ' } })
  for (const id of ids.slice(1)) {
    workspace.activate(id)
    flushSync()
  }
  expect(target.querySelectorAll('.editor, .kept')).toHaveLength(6)
  expect(target.querySelectorAll('.editor')).toHaveLength(1)
  workspace.activate(ids[0] ?? '')
  flushSync()
  expect(written()).toBe('Typed. Words 0.')
  const again = views.of(paneId)!
  expect(again).not.toBe(first)
  const { undoEdit } = await import('@orden/editor')
  expect(undoEdit(again)).toBe(true)
  expect(again.state.doc.toString()).toBe('Words 0.')
})
test('a terminal shown again after a note is not mounted again, and only the shown tab takes keys', async () => {
  const { one, shell, paneId } = opened()
  await drawn(paneId)
  workspace.activate(shell)
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('.counted')).not.toBeNull()
  })
  expect(counted.shown[shell]).toBe(true)
  workspace.activate(one)
  flushSync()
  expect(written()).toBe('The first note.')
  expect(counted.shown[shell]).toBe(false)
  const shellBox = target.querySelector('.counted')?.parentElement
  expect(shellBox?.inert).toBe(true)
  expect(shellBox?.hidden).toBe(true)
  expect(target.querySelector<HTMLElement>('.editor')?.inert).toBeFalsy()
  workspace.activate(shell)
  flushSync()
  expect(counted.shown[shell]).toBe(true)
  expect(shellBox?.inert).toBe(false)
  expect(shellBox?.hidden).toBe(false)
  expect(counted.mounts).toBe(1)
})
test('a web tab shown again after a note is not mounted again, is told when it is behind and has its size there', async () => {
  const { one, paneId } = opened()
  await drawn(paneId)
  workspace.openPage('https://example.com/')
  const page = workspace.active?.id ?? ''
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('.counted')).not.toBeNull()
  })
  expect(counted.shown[page]).toBe(true)
  workspace.activate(one)
  flushSync()
  expect(written()).toBe('The first note.')
  expect(counted.shown[page]).toBe(false)
  const pageBox = target.querySelector('.counted')?.parentElement
  expect(pageBox?.inert).toBe(true)
  expect(pageBox?.hidden).toBe(false)
  expect(pageBox?.matches('.unseen:not(.kept)')).toBe(true)
  workspace.activate(page)
  flushSync()
  expect(counted.shown[page]).toBe(true)
  expect(pageBox?.inert).toBe(false)
  expect(written()).toBe('')
  expect(counted.mounts).toBe(1)
})
test('a note switched to takes the keyboard from the note it hides, in the same turn', async () => {
  const { one, two, paneId } = opened()
  const first = await drawn(paneId)
  first.focus()
  expect(first.hasFocus).toBe(true)
  workspace.activate(two)
  flushSync()
  const second = views.of(paneId)!
  expect(second).not.toBe(first)
  expect(second.hasFocus).toBe(true)
  expect(document.activeElement).toBe(second.contentDOM)
  workspace.activate(one)
  flushSync()
  expect(first.hasFocus).toBe(true)
})
test('words being composed in a note stay in it when another note is switched to, and the next keys go there', async () => {
  const { two, paneId } = opened()
  const first = await drawn(paneId)
  first.focus()
  let ended = false
  first.contentDOM.addEventListener('blur', () => (ended = true))
  first.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }))
  first.dispatch({ changes: { from: 0, insert: 'wor' } })
  workspace.activate(two)
  flushSync()
  const second = views.of(paneId)!
  expect(ended).toBe(true)
  expect(second.hasFocus).toBe(true)
  second.dispatch(second.state.replaceSelection('d'))
  expect(first.state.doc.toString()).toBe('worThe first note.')
  expect(second.state.doc.toString()).toBe('dThe second note.')
})
test('a field in a note, as its title is, hears that it is left when another note is shown', async () => {
  const { two, paneId } = opened()
  const first = await drawn(paneId)
  const field = first.dom.appendChild(document.createElement('input'))
  const left = vi.fn(() => field.isConnected)
  field.addEventListener('blur', left)
  field.focus()
  workspace.activate(two)
  flushSync()
  expect(left.mock.results).toEqual([{ type: 'return', value: true }])
})
test('a note shown when the hidden one did not have the keyboard leaves it waiting in the pane', async () => {
  const { two, paneId } = opened()
  await drawn(paneId)
  const outside = document.createElement('button')
  document.body.append(outside)
  outside.focus()
  workspace.activate(two)
  flushSync()
  expect(document.activeElement).toBe(target.querySelector('[data-pane]'))
  outside.remove()
})
test('a surface that fails as it is put behind still leaves the pane showing the tab in front', async () => {
  const { one, shell, paneId } = opened()
  await drawn(paneId)
  workspace.activate(shell)
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('.counted')).not.toBeNull()
  })
  const shellBox = target.querySelector('.counted')?.parentElement
  counted.throws = true
  workspace.activate(one)
  try {
    flushSync()
  } catch {
    flushSync()
  }
  expect(shellBox?.hidden).toBe(true)
  expect(written()).toBe('The first note.')
})
test('a surface that fails as it is taken down leaves the pane rebuilt, showing the tab in front then and after', async () => {
  const { one, two, shell, paneId } = opened()
  shown = mount(PaneTree, { target, props: { frame: workspace.panes.frame } })
  workspace.activate(shell)
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('.counted')).not.toBeNull()
  })
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  counted.leaveThrows = true
  workspace.activate(two)
  workspace.close(shell, false)
  flushSync()
  await vi.waitFor(() => {
    flushSync()
    expect(written()).toBe('The second note.')
  })
  expect(target.querySelector('.counted')).toBeNull()
  expect(said).toHaveBeenCalled()
  expect(recentLog().some((line) => line.includes(' error pane failed: '))).toBe(true)
  for (const [id, words] of [
    [one, 'The first note.'],
    [two, 'The second note.'],
    [one, 'The first note.'],
  ] as const) {
    workspace.activate(id)
    flushSync()
    expect(written()).toBe(words)
  }
  expect(views.of(paneId)).toBeDefined()
  said.mockRestore()
})
test('a pane that fails again as it is rebuilt offers a reload instead of rebuilding over and over', async () => {
  opened()
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const failing = vi.spyOn(workspace, 'showing').mockImplementation(() => {
    throw new Error('a pane failed as it was drawn')
  })
  shown = mount(PaneTree, { target, props: { frame: workspace.panes.frame } })
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('[role="alert"] button')?.textContent).toBe('Reload')
  })
  expect(failing.mock.calls.length).toBeLessThan(10)
  const logged = recentLog().filter((line) => line.includes(' error pane failed: Error: a pane failed as it was drawn'))
  expect(logged.length).toBeGreaterThan(0)
  expect(logged.at(-1)).toMatch(/\n\s+at /)
  failing.mockRestore()
  said.mockRestore()
})
test('every kind of tab switched away from and back to keeps its surface, and the least recent past six goes', async () => {
  const { one, paneId } = opened()
  await drawn(paneId)
  const time = workspace.openUnsaved('time', '{}', 'Time tracker').id
  await vi.waitFor(() => {
    flushSync()
    expect(counted.shown[time]).toBe(true)
  })
  const box = target.querySelector('.counted')?.parentElement
  workspace.activate(one)
  flushSync()
  expect(counted.shown[time]).toBe(false)
  expect(box?.hidden).toBe(true)
  workspace.activate(time)
  flushSync()
  expect(counted.shown[time]).toBe(true)
  expect(target.querySelector('.counted')?.parentElement).toBe(box)
  expect(counted.mounts).toBe(1)
  for (let at = 0; at < 6; at += 1) {
    workspace.openBlank(`Other ${at}`, `Words ${at}.`)
    flushSync()
  }
  expect(target.querySelector('.counted')).toBeNull()
  workspace.activate(time)
  await vi.waitFor(() => {
    flushSync()
    expect(counted.shown[time]).toBe(true)
  })
  expect(counted.mounts).toBe(2)
})
test('a tab put behind stops its clock, and shown again ticks at once and on', async () => {
  const { one, shell, paneId } = opened()
  await drawn(paneId)
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    const before = vi.getTimerCount()
    workspace.activate(shell)
    await vi.waitFor(() => {
      flushSync()
      expect(target.querySelector('.counted')).not.toBeNull()
    })
    expect(vi.getTimerCount()).toBe(before + 1)
    workspace.activate(one)
    flushSync()
    const ticked = counted.ticks
    vi.advanceTimersByTime(5000)
    expect(counted.ticks).toBe(ticked)
    expect(vi.getTimerCount()).toBe(before)
    workspace.activate(shell)
    flushSync()
    vi.advanceTimersByTime(0)
    expect(counted.ticks).toBe(ticked + 1)
    vi.advanceTimersByTime(2000)
    expect(counted.ticks).toBe(ticked + 3)
  } finally {
    vi.useRealTimers()
  }
})
test('a note shown keeps its editor while settings it was dressed with change and the file list is read again', async () => {
  const { paneId } = opened()
  const first = await drawn(paneId)
  const { modes } = await import('../../modes/src/api')
  const was = modes.width
  modes.set('width', was + 4)
  flushSync()
  await workspace.loadTree()
  flushSync()
  modes.set('width', was)
  flushSync()
  expect(views.of(paneId)).toBe(first)
  expect(first.dom.isConnected).toBe(true)
  expect(vi.mocked(createEditor)).toHaveBeenCalledTimes(1)
})
test("a note the reader may only view is read-only from the editor's first frame, built or swapped in", async () => {
  guest.viewOnly = true
  const { two, paneId } = opened()
  await drawn(paneId)
  expect(vi.mocked(createEditor).mock.calls[0]?.[0]).toMatchObject({ readOnly: true })
  workspace.activate(two)
  flushSync()
  expect(vi.mocked(createEditor).mock.calls[1]?.[0]).toMatchObject({ readOnly: true })
})
