import { expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'
import { draw } from '../../test/stage.svelte'

const { workspace } = await import('../../../workspace/src/api')
const Asked = (await import('./Asked.svelte')).default
test('a write asked in a thread of another space shows the note of the thread’s space, named without its ending (#2310)', async () => {
  const notes: Record<string, string> = { '/home/Diary.md': 'garden plans', '/work/Diary.md': 'payroll secrets' }
  workspace.changeSpaces(() => [
    { id: 'home', name: 'Home', root: '/home' },
    { id: 'work', name: 'Work', root: '/work' },
  ])
  workspace.activeSpaceId = 'work'
  vi.spyOn(workspace, 'noteText').mockImplementation((path) => Promise.resolve(notes[path] ?? null))
  const args = { path: 'Diary', content: 'new words' }
  const part = { kind: 'tool', id: 'w', verb: 'write_note', args, state: 'asking' }
  const { target, texts } = draw(Asked, { part, thread: { space: 'home' } })
  await settle()
  expect(target.textContent).toContain('garden plans')
  expect(target.textContent).not.toContain('payroll')
  expect(texts('.name')).toEqual(['Diary'])
})
