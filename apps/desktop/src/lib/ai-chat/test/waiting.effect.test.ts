import 'fake-indexeddb/auto'
import { flushSync } from 'svelte'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Draft, EngineEvent, Thread } from '../../ai-providers/src/api'
import { fakeLocks } from '../../../../test/fake-locks'

const shelf = vi.hoisted(() => new Map<string, string>())
const place = vi.hoisted(() => ({
  spaces: [{ id: 'work', name: 'Work', root: '/notes/Work' }],
  activeSpace: { id: 'work', name: 'Work', root: '/notes/Work' },
  activeSpaceId: 'work',
  active: null,
  notes: [],
  documents: [],
  fileOps: { follow: () => () => undefined },
  windowSlot: 0,
  spacesKnown: () => Promise.resolve(),
  leftOutOf: () => [],
  noteText: () => Promise.resolve(null),
}))
const shut = vi.hoisted(() => new Set<string>())
const engine = vi.hoisted((): { asked: string[]; begins: boolean; end: () => void } => ({
  asked: [],
  begins: true,
  end: () => undefined,
}))
vi.mock('../../workspace/src/api', () => ({ workspace: place, agentMarks: { open: null } }))
vi.mock('../../protect/src/api', () => ({
  noteBehind: () => null,
  protection: { any: true, agentsMay: (path?: string) => !path || !shut.has(path), agentsMayAll: () => true },
}))
vi.mock('../src/commands/found', () => ({
  fromOthers: () => Promise.resolve(false),
  fromOthersIn: () => Promise.resolve(false),
}))
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<object>()),
  isNative: true,
  invoke: (command: string, { id, body }: { id: string; body: string }) => {
    if (command === 'ai_thread_write') shelf.set(id, body)
    if (command === 'ai_thread_delete') shelf.delete(id)
    if (command === 'ai_threads_list')
      return Promise.resolve([...shelf.values()].map((one) => JSON.parse(one) as object))
    return Promise.resolve(command === 'ai_thread_read' ? (shelf.get(id) ?? null) : null)
  },
}))
vi.mock('../../ai-providers/src/store.svelte', () => {
  const provider = { id: 'p', kind: 'compatible', model: 'm', name: 'Fake' }
  return { ai: { providerFor: () => provider, provider: () => provider } }
})
vi.mock('../../ui-kit/src/prompt.svelte', () => ({ prompt: { confirm: () => Promise.resolve(true) } }))
vi.mock('../src/store/setup', () => ({
  engineOf: () =>
    Promise.resolve({
      models: () => Promise.resolve([]),
      send: async (thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
        engine.asked.push(draft.text)
        const ended = new Promise<void>((end) => (engine.end = end))
        if (engine.begins) {
          for (const role of ['you', 'model'] as const) {
            const turn = { id: crypto.randomUUID(), role, at: 1, parts: [], ...(role === 'you' ? { draft } : {}) }
            thread.turns.push(turn)
            on({ type: 'turn', turn })
          }
        }
        await ended
        on({ type: 'done', stop: 'end' })
      },
    }),
}))
const nothing = { front: null, selection: '' }
async function start(slot = 0, locks = fakeLocks()) {
  vi.resetModules()
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  place.windowSlot = slot
  const { chat } = await (await import('../src/api')).chatStore()
  flushSync()
  const say = (text: string) => {
    chat.text = text
    chat.submit(nothing)
  }
  const quit = async () => {
    const { writeOwed, written } = await import('../../parting/src/api')
    await vi.waitFor(async () => {
      flushSync()
      writeOwed()
      await written()
      expect((await onDisk()).sort()).toEqual(texts(chat.waiting()).sort())
    })
  }
  return { chat, say, quit }
}
async function onDisk(): Promise<string[]> {
  const { owed } = await import('../../held-database/src/api')
  return (await owed<{ text: string }>('ai-waiting').of('chats')).map((one) => one.value.text)
}
async function busyWith(...queued: string[]) {
  const app = await start()
  await vi.waitFor(() => expect(app.chat.thread).not.toBeNull())
  app.say('first')
  await vi.waitFor(() => expect(app.chat.turns).toHaveLength(2))
  for (const one of queued) app.say(one)
  return app
}
const texts = (list: readonly { text: string }[]) => list.map((one) => one.text)
beforeEach(() => {
  shelf.clear()
  shut.clear()
  localStorage.clear()
  sessionStorage.clear()
  Object.assign(engine, { asked: [], begins: true })
  vi.stubGlobal('indexedDB', new IDBFactory())
})
test('messages that waited and the words in the field are back after a start, and none is sent by itself (lxorb/orden-issues#2551)', async () => {
  const before = await busyWith('second', 'third')
  before.chat.text = 'half a thou'
  await before.quit()
  const { chat, say } = await start()
  await vi.waitFor(() => expect(texts(chat.queue)).toEqual(['second', 'third']))
  expect(chat.text).toBe('half a thou')
  expect(chat.thread?.id).toBe(before.chat.thread?.id)
  chat.retry()
  await vi.waitFor(() => expect(engine.asked).toEqual(['first', 'first']))
  engine.end()
  await vi.waitFor(() => expect(chat.busy).toBe(false))
  expect(texts(chat.queue)).toEqual(['second', 'third'])
  say('go on')
  for (const sent of ['go on', 'second', 'third']) {
    await vi.waitFor(() => expect(engine.asked.at(-1)).toBe(sent))
    engine.end()
  }
  await vi.waitFor(() => expect(chat.busy).toBe(false))
  expect(engine.asked).toEqual(['first', 'first', 'go on', 'second', 'third'])
})
test('words typed for a chat not begun yet come back to an empty chat', async () => {
  const before = await busyWith()
  before.chat.newThread()
  before.chat.text = 'something else'
  await before.quit()
  const { chat } = await start()
  await vi.waitFor(() => expect(chat.text).toBe('something else'))
  await vi.waitFor(() => expect(chat.heads).toHaveLength(1))
  expect(chat.turns).toEqual([])
})
test('a message on its way waits after a start until its chat holds it on disk', async () => {
  const before = await busyWith()
  await before.quit()
  expect(await onDisk()).toEqual([])
  engine.end()
  await vi.waitFor(() => expect(before.chat.busy).toBe(false))
  engine.begins = false
  before.say('asked just now')
  await vi.waitFor(() => expect(engine.asked).toHaveLength(2))
  await before.quit()
  const { chat } = await start()
  await vi.waitFor(() => expect(texts(chat.queue)).toEqual(['asked just now']))
})
test('a message sent is on the disk at once, before anything is gathered for it', async () => {
  engine.begins = false
  const { chat, quit, say } = await start()
  await quit()
  say('asked just now')
  flushSync()
  chat.waitingSoon.cancel()
  await vi.waitFor(async () => expect(await onDisk()).toEqual(['asked just now']))
})
test('the first message of a chat that never reached the disk comes back to the field', async () => {
  engine.begins = false
  const before = await start()
  before.say('asked just now')
  await vi.waitFor(() => expect(engine.asked).toHaveLength(1))
  before.chat.text = 'and then'
  await before.quit()
  const { chat, quit } = await start()
  await vi.waitFor(() => expect(chat.text).toBe('asked just now\n\nand then'))
  await quit()
  expect(await onDisk()).toEqual(['asked just now\n\nand then'])
})
test('a window takes what a closed one left, and leaves an open one its own', async () => {
  const other = await busyWith('of the other')
  place.windowSlot = 1
  await other.quit()
  const locks = fakeLocks()
  void locks.request('orden:window:1', () => new Promise(() => undefined))
  const beside = await start(0, locks)
  await vi.waitFor(() => expect(beside.chat.heads).toHaveLength(1))
  expect(beside.chat.queued).toEqual({})
  const { chat, quit } = await start()
  await vi.waitFor(() => expect(texts(Object.values(chat.queued).flat())).toEqual(['of the other']))
  await quit()
  expect((await start(1)).chat.queued).toEqual({})
  expect(await onDisk()).toEqual(['of the other'])
})
test('a deleted chat leaves nothing that waited, and a note shut to agents is not written beside a message', async () => {
  shut.add('/notes/Work/Diary.md')
  const { chat, quit } = await busyWith()
  chat.chips = [{ kind: 'words', id: 'a', label: 'Diary', text: 'secret quote', from: '/notes/Work/Diary.md' }]
  chat.text = 'about it'
  chat.submit({
    front: { path: 'Diary.md', name: 'Diary.md', text: 'secret note' },
    selection: 'secret pick',
    picked: { path: '/notes/Work/Diary.md', shared: null },
  })
  await quit()
  const { owed } = await import('../../held-database/src/api')
  const kept = JSON.stringify(await owed('ai-waiting').of('chats'))
  expect(kept).toContain('about it')
  expect(kept).not.toContain('secret')
  await chat.remove()
  await quit()
  expect(await onDisk()).toEqual([])
})
