import { expect, test } from 'vitest'
import { type FileAction, FileActions } from './api'

const STEP: FileAction = { kind: 'many', steps: [{ kind: 'rename', from: '/s/a.md', to: '/s/b.md' }] }

test('a step is handed out as the very one it was given, so whoever holds it can give it up (lxorb/orden-issues#2357)', () => {
  const undone = new FileActions()
  undone.record(STEP)
  expect(undone.last).toBe(STEP)
  undone.giveUp(STEP)
  expect(undone.stack).toEqual([])
})
test('and so is a step to do again', () => {
  const undone = new FileActions()
  undone.ahead = [STEP]
  expect(undone.next).toBe(STEP)
  undone.giveUp(STEP)
  expect(undone.canRedo).toBe(false)
})
