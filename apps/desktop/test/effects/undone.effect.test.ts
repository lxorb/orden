import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { watchKeyboard } from '../../src/lib/ui-controls/src/api'
import { said, toastDoor } from '../../src/lib/ui-kit/src/api'
import { UNDO_LINGER, undoToast } from '../../src/lib/undo-toast/src/api'
import { focusEditor, focusShown, workspace } from '../../src/lib/workspace/src/api'
import UndoToast from '../../src/lib/workspace/src/UndoToast.svelte'

providePort('shell.focus', { editor: focusEditor, shown: focusShown })
await Promise.all([toastDoor.ask(), watchKeyboard()])
let shown: ReturnType<typeof mount>
beforeEach(() => {
  shown = mount(UndoToast, { target: document.body })
  flushSync()
})
afterEach(async () => {
  await unmount(shown)
  document.body.replaceChildren()
  workspace.undone.stack = []
  vi.restoreAllMocks()
  vi.useRealTimers()
})
const undo = () => document.querySelector<HTMLButtonElement>('button.undo')
function deleted(path: string) {
  workspace.undone.record({ kind: 'delete', path, content: 'a' })
  flushSync()
}
test('Undo takes back everything deleted while it was up, and gives the note the keyboard', async () => {
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 9, 9)] as unknown as DOMRectList)
  const taken = vi.spyOn(workspace, 'undoFileAction').mockImplementation(() => {
    workspace.undone.drop()
    return Promise.resolve()
  })
  const note = document.body.appendChild(document.createElement('div'))
  note.dataset.region = 'editor'
  note.innerHTML = '<div class="cm-content" tabindex="0"></div>'
  deleted('A.md')
  deleted('B.md')
  await vi.waitFor(() => expect(said.words).toBe('Deleted. Undo'))
  undo()?.focus()
  undo()?.click()
  await vi.waitFor(() => expect(taken).toHaveBeenCalledTimes(2))
  await vi.waitFor(() => expect(document.activeElement?.className).toBe('cm-content'))
  expect(undoToast.kind).toBeNull()
})
test('offers what was deleted before it was there to see it', async () => {
  await unmount(shown)
  deleted('Early.md')
  shown = mount(UndoToast, { target: document.body })
  flushSync()
  expect(undoToast.kind).toBe('delete')
})
test('stays as long as the keyboard is on it', () => {
  vi.useFakeTimers()
  deleted('A.md')
  undo()?.focus()
  vi.advanceTimersByTime(UNDO_LINGER * 2)
  expect(undoToast.kind).toBe('delete')
  undo()?.blur()
  vi.advanceTimersByTime(UNDO_LINGER)
  expect(undoToast.kind).toBeNull()
})
