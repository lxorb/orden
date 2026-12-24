import { NEVER_OVER } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { AgentsMay, Reach, Touches } from '@orden/contracts'
import { callerOf } from '../../automation/src/api'

const CALL = { run: 1, of: 'this call' }
const ran: string[] = []
const reaches: (Reach | undefined)[] = []
const row = (id: string, touches: Touches, agents: AgentsMay) => ({
  id,
  touches,
  agents,
  label: id,
  run: async (answer?: (write: boolean) => Promise<string | null>, reach?: Reach) => {
    ran.push(id)
    reaches.push(reach)
    await answer?.(true)
  },
})
vi.mock('../../platform/src/api', () => ({
  invoke: async (_command: string, args: { path: string }) => ({
    status: 'ok',
    result: { path: args.path },
  }),
  reachedAt: (reach: (path: string) => boolean, path: string) => Promise.resolve(reach(path) ? path : null),
}))
vi.mock('@orden/contracts', () => ({
  commandRowsLoaded: async () => undefined,
}))
vi.mock('../../commands/src/api', () => ({
  appCommands: () => [
    row('export-space', 'note-and-space', 'notes.read'),
    row('export-pdf', 'note-and-space', 'notes.read'),
    row('reformat', 'note', 'notes.write'),
    row('protect.let-agents', 'nothing', 'reader'),
    row('undo-file', 'everywhere', 'tree'),
    row('agent-undo:codex', 'note', 'reader'),
  ],
}))
vi.mock('../../reader-verbs/src/api', () => ({
  placeFor: () => undefined,
}))
vi.mock('../../panes/src/api', () => ({ views: { of: () => undefined } }))
const plan = vi.hoisted(() => ({ path: '/s/Work/Plan.md', note: { path: '/s/Work/Plan.md' } }))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    panes: { focusedId: 'p1' },
    activeSpace: { id: 'work', root: '/s/Work' },
    spaces: [
      { id: 'work', name: 'Work', root: '/s/Work' },
      { id: 'home', name: 'Home', root: '/s/Home' },
    ],
    active: plan,
    tabs: [plan],
  },
}))
const shut = new Set<string>()
let waiting = false
vi.mock('../../protect/src/api', () => ({
  buried: async () => ({ waits: () => waiting }),
  protection: {
    agentsMay: (path: string) => !shut.has(path),
    agentsMayAll: (path: string) => ![...shut].some((one) => one === path || one.startsWith(`${path}/`)),
    agentsMayAllOf: (root?: string | null) =>
      ![...shut].some((one) => !root || one === root || one.startsWith(`${root}/`)),
    ways: (root: string) => (root === '/s/Home' ? { Journal: 'device' } : { 'Diary.md': 'password' }),
  },
}))
const { runCommand } = await import('./commands')
function call(id: string, path: string | null = '/tmp/out') {
  return {
    verb: 'run_command',
    args: path === null ? { id } : { id, path },
    caller: callerOf(
      {
        id: 'claude',
        name: 'Claude',
        scopes: ['workspace', 'notes.read', 'notes.write', 'tree'],
        spaces: 'all',
        mode: 'unsupervised',
      },
      undefined,
      CALL,
    ),
    over: NEVER_OVER,
  }
}
beforeEach(() => {
  ran.length = 0
  reaches.length = 0
  shut.clear()
  waiting = false
})
describe('an agent running a command that writes the note in front', () => {
  test('cannot when that note is locked to agents', async () => {
    shut.add('/s/Work/Plan.md')
    await expect(runCommand(call('reformat', null))).rejects.toMatchObject({ code: 'protected' })
    expect(ran).toEqual([])
  })
})
describe('an agent asking to open a lock to agents', () => {
  test('is refused, even with every permission', async () => {
    const all = {
      ...call('protect.let-agents', null),
      caller: callerOf(
        { id: 'claude', name: 'Claude', scopes: ['workspace'], spaces: 'all', mode: 'autonomous' },
        undefined,
        CALL,
      ),
    }
    await expect(runCommand(all)).rejects.toMatchObject({ code: 'by_hand' })
    expect(ran).toEqual([])
  })
})
test('an agent that may write notes does not press a row that is the reader’s and writes in the note', async () => {
  await expect(runCommand(call('agent-undo:codex', null))).rejects.toMatchObject({ code: 'by_hand' })
  expect(ran).toEqual([])
})
describe('an agent exporting', () => {
  test('cannot carry a note locked to agents out of the space', async () => {
    shut.add('/s/Work/Diary.md')
    await expect(runCommand(call('export-space'))).rejects.toMatchObject({ code: 'protected' })
    expect(ran).toEqual([])
  })
  test('cannot export the note in front when it is locked to agents', async () => {
    shut.add('/s/Work/Plan.md')
    await expect(runCommand(call('export-pdf'))).rejects.toMatchObject({ code: 'protected' })
    expect(ran).toEqual([])
  })
  test('exports a note while another space holds a note locked to agents, and reads no picture under that lock', async () => {
    shut.add('/s/Home/Journal')
    await runCommand(call('export-pdf'))
    expect(ran).toEqual(['export-pdf'])
    expect(['/s/Home/Journal', '/s/Home/Soup.png'].map((path) => reaches[0]?.(path))).toEqual([false, true])
  })
  test('exports what agents may read', async () => {
    await runCommand(call('export-space'))
    await runCommand(call('export-pdf'))
    expect(ran).toEqual(['export-space', 'export-pdf'])
  })
})
describe('an agent undoing a file change', () => {
  test('cannot while a lock waits to come back with what it would put back', async () => {
    waiting = true
    await expect(runCommand(call('undo-file', null))).rejects.toMatchObject({ code: 'protected' })
    expect(ran).toEqual([])
  })
  test('can when no lock waits', async () => {
    await runCommand(call('undo-file', null))
    expect(ran).toEqual(['undo-file'])
  })
  test('cannot when it reaches only some spaces, since the last change may be in another', async () => {
    const narrow = {
      ...call('undo-file', null),
      caller: callerOf(
        {
          id: 'claude',
          name: 'Claude',
          scopes: ['workspace', 'notes.write', 'tree'],
          spaces: ['Work'],
          mode: 'unsupervised',
        },
        undefined,
        CALL,
      ),
    }
    await expect(runCommand(narrow)).rejects.toMatchObject({ code: 'no_such_space' })
    expect(ran).toEqual([])
  })
})
