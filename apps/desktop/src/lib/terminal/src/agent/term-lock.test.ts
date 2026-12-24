import { NEVER_OVER } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { callerOf } from '../../../automation/src/api'

const CALL = { run: 1, of: 'this call' }
const spaceA = { id: 'a', root: '/s/A', name: 'A' }
const lockedTerm = '/s/A/Servers/Prod.term'
const tab = {
  id: 'tt',
  kind: 'terminal',
  shown: 'Prod',
  path: lockedTerm,
  doc: '',
  paneId: 'p1',
  note: { path: lockedTerm, home: 'a', shared: null, live: { readerAt: null }, kind: 'terminal', shown: 'Prod' },
}
vi.mock('../../../workspace/src/api', () => ({
  workspace: {
    spaces: [spaceA],
    activeSpace: spaceA,
    tabs: [tab],
  },
}))
const keys: unknown[] = []
vi.mock('../../../platform/src/api', () => ({
  invoke: (_command: string, args?: { key?: string }) => {
    keys.push(args?.key)
    return Promise.resolve({ status: 'error', code: 'denied', message: 'the reader said no' })
  },
}))
const { protection } = await import('../../../protect/src/api')
const may = vi.spyOn(protection, 'agentsMay').mockImplementation((path) => path !== lockedTerm)
const { readTerminal, typeTerminal } = await import('./tab')
describe('a terminal note behind a lock shut to agents', () => {
  test('is not read by an agent of its space', async () => {
    const caller = callerOf({ id: 'x', name: 'X', scopes: ['context'], spaces: ['A'] }, undefined, CALL)
    await expect(
      readTerminal({ verb: 'read_terminal', caller, args: { tab: 'tt' }, over: NEVER_OVER }),
    ).rejects.toMatchObject({
      code: 'protected',
    })
  })
  test('is not typed into by an agent of its space', async () => {
    const caller = callerOf(
      {
        id: 'x',
        name: 'X',
        scopes: ['terminal'],
        spaces: ['A'],
        mode: 'unsupervised',
      },
      undefined,
      CALL,
    )
    await expect(
      typeTerminal({ verb: 'type_terminal', caller, args: { tab: 'tt', text: 'ls' }, over: NEVER_OVER }),
    ).rejects.toMatchObject({ code: 'protected' })
  })
})
test('a title the program in the terminal sets does not make another question of the same line', async () => {
  const caller = callerOf(
    { id: 'x', name: 'X', scopes: ['terminal'], spaces: ['A'], mode: 'unsupervised' },
    undefined,
    CALL,
  )
  may.mockReturnValue(true)
  for (const title of ['Prod', 'Prod 2']) {
    tab.shown = title
    const typed = typeTerminal({ verb: 'type_terminal', caller, args: { tab: 'tt', text: 'ls' }, over: NEVER_OVER })
    await expect(typed).rejects.toMatchObject({ message: 'the reader said no' })
  }
  expect(keys[0]).toContain('ls')
  expect(keys[1]).toBe(keys[0])
})
