import 'fake-indexeddb/auto'
import { flushSync } from 'svelte'
import { SvelteSet } from 'svelte/reactivity'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fakeLocks } from '../../../../test/fake-locks'

const WORK = '/spaces/.orden/.work'
const rootOf = (name: string) => `/spaces/.orden/${name}/${name}`
const [Work, Team, Diary, Lost] = ['Work', 'Team', 'Diary', 'Lost'].map(rootOf) as [string, string, string, string]
const place = vi.hoisted(() => {
  const spaces = ['Work', 'Team', 'Diary'].map((name) => ({ id: name, name, root: `/spaces/.orden/${name}/${name}` }))
  return {
    spaces,
    activeSpace: spaces[0],
    activeSpaceId: 'Work',
    active: null,
    notes: [],
    documents: [],
    fileOps: { follow: () => () => undefined },
    windowSlot: 0,
    spacesKnown: () => Promise.resolve(),
    leftOutOf: () => [],
    noteText: () => Promise.resolve(null),
  }
})
interface Asked {
  id: string
  opening: { whole?: Record<string, unknown> }
  output: { onmessage: (said: unknown) => void }
  path?: string
  say?: { kind: string; command?: string }
}
const program = {
  opened: [] as Asked[],
  said: [] as Asked['say'][],
  closed: [] as string[],
  taken: '',
  untrusted: false,
}
const theirs = new SvelteSet<string>()
const LISTED = ['tidy', 'clear'].map((name) => ({ name, args: '[room]', description: 'Tidy up' }))
vi.mock('../../workspace/src/api', () => ({ workspace: place }))
vi.mock('../../sharing/src/api', () => ({ reachedByOthersIn: (root: string) => theirs.has(root) }))
vi.mock('../../web-backend/src/api', () => ({
  workFolders: (root: string) => {
    if (root === Lost) return Promise.reject(new Error('no identity'))
    const name = root.split('/').at(-1) ?? ''
    return Promise.resolve([`${WORK}/${name}-1`, `${WORK}/${name}`])
  },
}))
vi.mock('../../crate/src/api', () => ({ Channel: vi.fn() }))
vi.mock('../../platform/src/api', () => ({
  isNative: true,
  isDesktop: true,
  invoke: (command: string, args: unknown) => {
    const asked = args as Asked
    if (command === 'path_taken') return Promise.resolve(asked.path === program.taken)
    if (command === 'ai_cli_commands') return Promise.resolve(LISTED)
    if (command === 'ai_threads_list') return Promise.resolve([])
    if (command === 'ai_cli_stop') program.closed.push(asked.id)
    if (command === 'ai_cli_open') {
      if (program.untrusted && asked.opening.whole?.trust === null) return Promise.reject(new Error('trust'))
      program.opened.push(asked)
    }
    if (command === 'ai_cli_say') program.said.push(asked.say)
    if (command === 'ai_cli_say')
      void Promise.resolve().then(() => {
        const open = program.opened.find((one) => one.id === asked.id)
        const line = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Tidy.' })
        open?.output.onmessage({ kind: 'line', line })
      })
    return Promise.resolve(null)
  },
}))
const { protection } = await import('../../protect/src/api')
const { prompt } = await import('../../ui-kit/src/api')
const { ai } = await import('../../ai-providers/src/api')
Object.defineProperty(navigator, 'locks', { value: fakeLocks(), configurable: true })
const { chatCommands, chatStore } = await import('../src/api')
const { chat } = await chatStore()
ai.setDefault(ai.add('claude-code').id)
const mine = {
  root: Work,
  folder: `${WORK}/Work-1`,
  named: false,
  shared: false,
  open: [`${WORK}/Work-1`, `${WORK}/Team-1`, `${WORK}/Diary-1`],
  kept: [] as string[],
  trust: null,
}
const kept = { open: mine.open.slice(0, 2), kept: [`${WORK}/Diary-1`, `${WORK}/Diary`] }
async function sent(narrow: { without?: string[]; only?: string[] } = {}): Promise<Asked> {
  const before = program.opened.length
  chat.newThread()
  flushSync()
  Object.assign(chat.ensure(), narrow)
  chat.text = 'hello'
  chat.submit({ front: null, selection: '' })
  await vi.waitFor(() => expect(program.opened).toHaveLength(before + 1))
  return program.opened[before]!
}
const wholeOf = async (narrow?: { without?: string[]; only?: string[] }) => (await sent(narrow)).opening.whole ?? null
beforeEach(() => {
  theirs.clear()
  for (const root of protection.protectedRoots)
    for (const path of protection.protectedIn(root)) protection.set(root, path, null)
})
afterEach(async () => {
  program.untrusted = false
  await vi.waitFor(() => expect(chat.running).toHaveLength(0))
})
test('a chat with its own setup works in the working folder of its space, and every folder of a space with something protected is shut (lxorb/orden-issues#3366)', async () => {
  expect(await wholeOf()).toEqual(mine)
  program.taken = `${Work}/CLAUDE.md`
  expect(await wholeOf()).toEqual({ ...mine, named: true })
  program.taken = ''
  protection.set(Diary, `${Diary}/Dear.md`, 'password')
  theirs.add(Work)
  expect(await wholeOf()).toEqual({ ...mine, ...kept, shared: true })
  expect(await wholeOf({ without: ['edit_note'] })).toBeNull()
  expect(await wholeOf({ only: ['read_note'] })).toBeNull()
  protection.set(Work, Work, 'password')
  expect(await wholeOf()).toBeNull()
  protection.set(Work, Work, null)
  protection.set(Lost, `${Lost}/Dear.md`, 'password')
  expect(await wholeOf()).toBeNull()
})
test('a session ends as soon as others can write in its space, or something in a space is protected', async () => {
  const first = await sent()
  await vi.waitFor(() => expect(chat.running).toHaveLength(0))
  theirs.add(Work)
  flushSync()
  await vi.waitFor(() => expect(program.closed).toContain(first.id))
  const second = await sent()
  await vi.waitFor(() => expect(chat.running).toHaveLength(0))
  protection.set(Team, `${Team}/Plan.md`, 'password')
  flushSync()
  await vi.waitFor(() => expect(program.closed).toContain(second.id))
})
test('a folder is asked about by the name of its space, and once', async () => {
  program.untrusted = true
  const asked = wholeOf()
  await vi.waitFor(() => expect(prompt.open).toBe(true))
  expect([prompt.title, prompt.tip]).toEqual(['Trust “Work”?', `${WORK}/Work-1`])
  prompt.dismiss()
  expect(await asked).toMatchObject({ trust: false })
  expect(await wholeOf()).toMatchObject({ trust: false })
  expect(prompt.open).toBe(false)
})
test('the commands of the setup are in the menu under names Orden has not taken, and one goes out as a command', async () => {
  const provider = ai.provider(ai.providers[0]?.id ?? '')
  const send = chat.send.bind(chat)
  const panel = { provider, send, ensure: () => chat.ensure() } as never
  const { ownCommands } = await chatCommands()
  const own = await ownCommands(panel, Work)
  expect(own.map((one) => [one.name, one.source])).toEqual([['tidy', 'claude-code']])
  chat.newThread()
  await own[0]?.run({ args: 'the attic', attachments: [] } as never)
  await vi.waitFor(() => expect(program.said.at(-1)).toMatchObject({ kind: 'command', command: '/tidy the attic' }))
  chat.newThread()
  send('/tidy the cellar', chat.ensure(), { effort: 'low' })
  await vi.waitFor(() => expect(program.said.at(-1)).toMatchObject({ kind: 'turn' }))
  protection.set(Work, `${Work}/Plan.md`, 'password')
  expect(await ownCommands(panel, Work)).toEqual([])
})
