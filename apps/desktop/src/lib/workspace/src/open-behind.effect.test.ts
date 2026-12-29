import { createEditor } from '@orden/editor'
import { flushSync } from 'svelte'
import { beforeEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { disk, machine } from '../../../../test/machine'
import type { Layout } from '../../session/src/api'
import { satDown } from '../../../../test/laid-out'

vi.mock('../../platform/src/tauri', () => machine({ isDesktop: false }))
const { workspace } = await import('./workspace.svelte')
await import('../../workspace-ports')
const { serveWorkspace } = await import('./services')
const { Panes } = await import('../../panes/src/api')
const { essentials, outsideHearing } = await import('./api')
const { caretInto } = await import('../../app-support')
const { asks } = await import('../../ui-kit/src/api')
const ROOT = '/spaces/Work'
const at = (name: string) => `${ROOT}/${name}`
const scratched: string[] = []
const view = () => ({
  space: workspace.activeSpaceId,
  pane: workspace.panes.focusedId,
  shown: workspace.panes.all.map((one) => one.activeTabId),
  focus: document.activeElement,
})
beforeEach(async () => {
  disk.reset()
  disk.folders.add(ROOT)
  for (const name of ['Here.md', 'Away.md', 'Scratch.md']) disk.files.set(at(name), `# ${name}\n`)
  disk.files.set(at('Board.canvas'), '{"nodes":[],"edges":[]}')
  scratched.length = 0
  serveWorkspace({
    scratchpad: {
      on: true,
      holds: (path) => path === at('Scratch.md'),
      open: () => {
        scratched.push('opened')
        return Promise.resolve()
      },
      show: () => undefined,
      hide: () => undefined,
    },
  })
  workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: ROOT }])
  workspace.activeSpaceId = 'work'
  for (const tab of [...workspace.tabs]) workspace.close(tab.id, false)
  await workspace.loadTree()
  await workspace.openEntry(at('Here.md'))
  workspace.openUnsaved('note', '', undefined, null, false)
  flushSync()
})
test('what an agent opens behind leaves the tab in front, the pane, the space and the keyboard where they were', async () => {
  const input = document.body.appendChild(document.createElement('input'))
  input.focus()
  const before = view()
  const count = workspace.tabs.length
  const opener = workspace.active?.id ?? null
  await workspace.openEntry(at('Away.md'), { activate: false, beside: true })
  await workspace.openEntry(at('Board.canvas'), { activate: false, beside: true })
  workspace.openPage('https://example.com/', 'behind')
  workspace.openUnsaved('note', 'words', undefined, opener, false)
  await workspace.openEntry(at('Scratch.md'), { activate: false, beside: true })
  flushSync()
  expect(view()).toEqual(before)
  expect(scratched).toEqual([])
  expect(workspace.tabs.length).toBe(count + 5)
  input.remove()
})
type Ends = (path: string) => unknown
test.each<[string, string, 'input' | 'button', Ends]>([
  ['told gone', 'stays', 'input', (path) => workspace.fileGone(path, 'file')],
  ['deleted by another program', 'stays', 'input', (path) => deletedOutside(path)],
  [
    'found missing',
    'stays',
    'input',
    (path) => workspace.fileWentFrom(workspace.documentAt(path)!, { now: 'gone' } as never),
  ],
  ['no longer shared', 'stays', 'input', (path) => noLongerShared(path)],
  ['closed by the app', 'stays', 'input', () => workspace.close(workspace.activeTabId!)],
  ['told gone, with a row in use', 'goes to the note', 'button', (path) => workspace.fileGone(path, 'file')],
  ['closed by the person', 'goes to the note', 'input', () => (asks(), workspace.closeActive())],
])('a tab %s: the keyboard %s, and a tab picked has it, the one in front too', async (_, expected, used, ends) => {
  await workspace.openEntry(at('Away.md'), { beside: true })
  await workspace.openEntry(at('Board.canvas'), { beside: true })
  const pane = document.body.appendChild(document.createElement('div'))
  pane.dataset.pane = workspace.panes.focusedId
  const editor = createEditor({ parent: pane, doc: 'words' })
  const field = document.body.appendChild(document.createElement(used))
  const after = expected === 'stays' ? field : editor.contentDOM
  const owed = async () => {
    flushSync()
    const stop = caretInto(editor, workspace.active)
    await settle()
    stop()
  }
  field.focus()
  disk.files.delete(at('Board.canvas'))
  await ends(at('Board.canvas'))
  expect(workspace.active?.path).toBe(at('Away.md'))
  await owed()
  expect(document.activeElement).toBe(after)
  field.focus()
  if (after !== field) asks()
  const stop = caretInto(editor, workspace.active)
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  expect(document.activeElement).toBe(after)
  stop()
  for (const name of ['Away.md', 'Here.md']) {
    field.focus()
    asks()
    workspace.activate(workspace.tabs.find((tab) => tab.path === at(name))!.id)
    await owed()
    expect(document.activeElement).toBe(editor.contentDOM)
  }
  editor.destroy()
  pane.remove()
  field.remove()
})
const { openEssential } = await essentials()
test.each<[string, string, (tab: string) => unknown]>([
  ['its tab', 'Away.md', (tab) => workspace.activate(tab)],
  ['the tab of a canvas', 'Board.canvas', (tab) => workspace.activate(tab)],
  ['a bookmark of it', 'Away.md', () => openEssential(at('Away.md'))],
])('what is open already takes the keyboard off the button at once: pressed was %s', async (_, name, presses) => {
  await workspace.openEntry(at(name), { beside: true })
  const { id } = workspace.active!
  const pane = document.body.appendChild(document.createElement('div'))
  pane.dataset.pane = workspace.panes.focusedId
  const button = document.createElement('button')
  for (const place of [document.body, pane]) {
    workspace.activate(workspace.tabs.find((tab) => tab.path === at('Here.md'))!.id)
    place.append(button)
    button.focus()
    asks()
    const done = presses(id)
    expect(document.activeElement).toBe(pane)
    expect(pane.hasAttribute('tabindex')).toBe(true)
    await done
    expect(workspace.active?.path).toBe(at(name))
  }
  pane.remove()
  button.remove()
})
test.each([
  ['stays in the field a person has written in since', true],
  ['goes to the note while nobody has done anything since', false],
])('a note chosen from a field that comes late: the keyboard %s', async (_, written) => {
  const field = document.body.appendChild(document.createElement('input'))
  field.focus()
  asks()
  const { invoke } = disk
  let answer: () => void = () => undefined
  const slow = new Promise<void>((done) => (answer = done))
  disk.invoke = (command, args) => slow.then(() => invoke(command, args))
  const coming = workspace.openEntry(at('Away.md'))
  await settle()
  if (written) field.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }))
  disk.invoke = invoke
  answer()
  await coming
  expect(workspace.active?.path).toBe(at('Away.md'))
  const pane = document.body.appendChild(document.createElement('div'))
  pane.dataset.pane = workspace.panes.focusedId
  const editor = createEditor({ parent: pane, doc: 'words' })
  const stop = caretInto(editor, workspace.active)
  await settle()
  stop()
  expect(document.activeElement).toBe(written ? field : editor.contentDOM)
  editor.destroy()
  pane.remove()
  field.remove()
})
const putBack = (layout: Layout) => satDown(workspace, layout)
async function firstNote() {
  const { frame, focusedId } = new Panes(() => undefined)
  workspace.panes.restore(frame, focusedId)
  await workspace.openFirst(at('Here.md'))
}
test.each<[string, string[], string[], string | null, (layout: Layout) => Promise<void>]>([
  ['puts back a tab', ['Here.md'], [], 'Here.md', putBack],
  ['puts back a tab, with another opened meanwhile', ['Here.md'], ['Away.md'], 'Away.md', putBack],
  ['puts back an empty pane', [], [], null, putBack],
  ['has no session and opens the first note', [], [], 'Here.md', firstNote],
])('the start that %s leaves the keyboard in the field in use', async (_, kept, meanwhile, front, put) => {
  const only = async (names: string[]) => {
    for (const tab of [...workspace.tabs]) workspace.close(tab.id, false)
    for (const name of names) await workspace.openEntry(at(name))
  }
  await only(kept)
  const layout = workspace.layout()
  await only(meanwhile)
  const field = document.body.appendChild(document.createElement('input'))
  field.focus()
  await put(layout)
  flushSync()
  expect(workspace.active?.path ?? null).toBe(front && at(front))
  const pane = document.body.appendChild(document.createElement('div'))
  pane.dataset.pane = workspace.panes.focusedId
  const editor = createEditor({ parent: pane, doc: 'words' })
  const armed = () => caretInto(workspace.active && editor, workspace.active)
  armed()
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', bubbles: true }))
  expect(document.activeElement).toBe(field)
  const stop = armed()
  await settle()
  stop()
  expect(document.activeElement).toBe(field)
  editor.destroy()
  pane.remove()
  field.remove()
})
test.each([
  ['that is no longer there leaves the keyboard in the field in use', 'gone'],
  ['that is archived leaves the keyboard in the field in use', 'archived'],
  ['for another gives the keyboard to the note', null],
])('the space left %s', async (_, lost) => {
  const work = { id: 'work', name: 'Work', root: ROOT }
  const home = { id: 'home', name: 'Home', root: '/spaces/Home' }
  disk.folders.add(home.root)
  disk.files.set(`${home.root}/There.md`, '# There\n')
  workspace.changeSpaces(() => [work, home])
  await workspace.showSpace('home')
  await workspace.openEntry(`${home.root}/There.md`)
  const pane = document.body.appendChild(document.createElement('div'))
  pane.dataset.pane = workspace.panes.focusedId
  const editor = createEditor({ parent: pane, doc: 'words' })
  await workspace.showSpace('work')
  await settle()
  const field = document.body.appendChild(document.createElement('input'))
  field.focus()
  if (!lost) asks()
  if (lost === 'gone') workspace.changeSpaces(() => [home])
  workspace.archivedSpaces.set(ROOT, lost === 'archived')
  await (lost === 'archived' ? workspace.leaveArchived() : workspace.showSpace('home'))
  workspace.archivedSpaces.set(ROOT, false)
  expect(workspace.active?.path).toBe(`${home.root}/There.md`)
  const stop = caretInto(editor, workspace.active)
  await settle()
  stop()
  expect(document.activeElement).toBe(lost ? field : editor.contentDOM)
  editor.destroy()
  pane.remove()
  field.remove()
})
async function deletedOutside(path: string) {
  const { heardNews } = await outsideHearing()
  const change = { kind: 'removed', path, dir: false, id: 'a' } as const
  await heardNews({ root: ROOT, scan: false, gone: false, changes: [change] })
}
function noLongerShared(path: string) {
  workspace.opened.at(path)!.lent = { id: 'lent', to: 'me' }
  workspace.closeShared('lent')
}
