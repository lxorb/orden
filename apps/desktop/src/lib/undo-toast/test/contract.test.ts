import { afterEach, describe, expect, test } from 'vitest'
import { undoToast } from '../src/api'

type FileAction = Parameters<typeof undoToast.heard>[0][number]
const deleted = (path: string): FileAction => ({ kind: 'delete', path, content: '' })
afterEach(() => {
  undoToast.dismiss()
})
describe('the undo toast', () => {
  test('undoes its batch newest first through what holds the actions', async () => {
    const first = deleted('/a.md')
    const second = deleted('/b.md')
    const before: FileAction = { kind: 'rename', from: '/z.md', to: '/y.md', folder: false }
    const stack = [before, first, second]
    undoToast.heard([before])
    undoToast.heard([...stack])
    const undone: FileAction[] = []
    await undoToast.undo({
      undone: {
        get stack() {
          return stack
        },
        get last() {
          return stack.at(-1)
        },
      },
      undoFileAction: (action) => {
        if (action) undone.push(action)
        stack.pop()
        return Promise.resolve()
      },
    })
    expect(undone).toEqual([second, first])
    expect(stack).toEqual([before])
    expect(undoToast.batch).toEqual([])
  })
})
