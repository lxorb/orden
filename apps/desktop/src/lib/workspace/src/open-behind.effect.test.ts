import { createEditor } from '@orden/editor'
import { flushSync } from 'svelte'
import { beforeEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { disk, machine } from '../../../../test/machine'

vi.mock('../../platform/src/tauri', () => machine({ isDesktop: false }))
const { workspace } = await import('./workspace.svelte')
await import('../../workspace-ports')
const { serveWorkspace } = await import('./services')
const { caretInto } = await import('../../app-support')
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
test('a tab whose file went elsewhere leaves the keyboard in the field outside the panes, before and after the next key', async () => {
  await workspace.openEntry(at('Away.md'), { beside: true })
  await workspace.openEntry(at('Board.canvas'), { beside: true })
  const pane = document.body.appendChild(document.createElement('div'))
  pane.dataset.pane = workspace.panes.focusedId
  const editor = createEditor({ parent: pane, doc: 'words' })
  const input = document.body.appendChild(document.createElement('input'))
  input.focus()
  const goes = async (name: string) => {
    disk.files.delete(at(name))
    await workspace.fileGone(at(name), 'file')
    flushSync()
    expect(workspace.tabs.some((tab) => tab.path === at(name))).toBe(false)
    caretInto(editor, workspace.active)
  }
  await goes('Board.canvas')
  await settle()
  expect(document.activeElement).toBe(input)
  await goes('Away.md')
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  expect(document.activeElement).toBe(input)
  caretInto(editor, workspace.active)
  await settle()
  expect(document.activeElement).toBe(editor.contentDOM)
  editor.destroy()
  pane.remove()
  input.remove()
})
