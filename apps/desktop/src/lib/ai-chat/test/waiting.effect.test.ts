import 'fake-indexeddb/auto'
import { flushSync } from 'svelte'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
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
const engine = vi.hoisted(() => ({
  asked: [] as string[],
  reached: 0,
  begins: true,
  end: (): void => undefined,
  context: () => Promise.resolve(),
  answer: () => new Promise<Response>(() => undefined),
}))
vi.mock('../../workspace/src/api', () => ({ workspace: place }))
vi.mock('../../protect/src/api', () => ({
  protection: { agentsMay: (path?: string) => !path || !shut.has(path) },
}))
vi.mock('../../platform/src/api', () => ({
  isNative: true,
  isDesktop: true,
  invoke: async (command: string, { space, id, body }: { space: string; id: string; body: string }) => {
    if (command === 'ai_agent_context') await engine.context()
    if (command === 'ai_thread_write') shelf.set(id, body)
    if (command === 'ai_thread_delete') shelf.delete(id)
    if (space === 'former') return []
    if (command === 'ai_threads_list') return [...shelf.values()].map((one) => JSON.parse(one) as object)
    return command === 'ai_thread_read' ? (shelf.get(id) ?? null) : null
  },
}))
vi.mock('../../ai-providers/src/api', async () => {
  const provider = { id: 'p', kind: 'compatible', model: 'm', name: 'Fake', baseUrl: 'http://fake' }
  return {
    ai: { provider: () => provider },
    providerFetch: async (url: string, { body }: { body?: string }) => {
      if (url.includes('/models')) return Response.json({ data: [{ id: 'm' }] })
      const { messages } = JSON.parse(String(body)) as { messages: { role: string; content: string }[] }
      engine.asked.push(messages.filter((one) => one.role === 'user').at(-1)?.content ?? '')
      return await engine.answer()
    },
  }
})
vi.mock('../../ui-kit/src/api', () => ({
  prompt: { confirm: () => Promise.resolve(true) },
}))
function answered(): Response {
  const choices = [{ delta: { content: 'Herons fish.' } }, { delta: {}, finish_reason: 'stop' }]
  return new Response(
    choices.map((one) => `data: ${JSON.stringify({ choices: [one] })}\n\n`).join('') + 'data: [DONE]\n\n',
  )
}
engine.context = () => {
  engine.reached++
  return engine.begins ? Promise.resolve() : new Promise(() => undefined)
}
engine.answer = () => new Promise((give) => (engine.end = () => give(answered())))
const nothing = { front: null, selection: '' }
async function start(slot = place.windowSlot, locks = fakeLocks()) {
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
  place.windowSlot = 0
  localStorage.clear()
  sessionStorage.clear()
  Object.assign(engine, { asked: [], reached: 0, begins: true })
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
test('words a start could not read are read before the next ones are kept', async () => {
  const before = await busyWith()
  before.chat.text = 'half a thou'
  await before.quit()
  const known = vi.spyOn(place, 'spacesKnown').mockRejectedValueOnce(new Error('not yet'))
  const { chat, quit } = await start()
  await vi.waitFor(() => expect(known).toHaveBeenCalled())
  await vi.waitFor(() => expect(chat.thread).not.toBeNull())
  expect(chat.text).toBe('')
  chat.text = 'and more'
  await quit()
  expect(chat.text).toBe('half a thou\n\nand more')
  expect(await onDisk()).toEqual(['half a thou\n\nand more'])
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
  await vi.waitFor(() => expect(engine.reached).toBe(2))
  await before.quit()
  const { chat } = await start()
  await vi.waitFor(() => expect(texts(chat.queue)).toEqual(['asked just now']))
})
test('a message its chat holds on disk does not wait too, though its row is still there', async () => {
  const before = await busyWith()
  await before.quit()
  engine.end()
  await vi.waitFor(() => expect(before.chat.busy).toBe(false))
  before.say('second')
  await vi.waitFor(async () => expect(await onDisk()).toEqual(['second']))
  await vi.waitFor(() => expect([...shelf.values()].join()).toContain('second'))
  const { chat, quit } = await start()
  await vi.waitFor(() => expect(chat.turns).toHaveLength(4))
  expect([chat.queue, chat.text]).toEqual([[], ''])
  await quit()
  expect(await onDisk()).toEqual([])
})
test('messages answered while the disk takes no chat wait until their chat is written, each of them', async () => {
  const { chat, say, quit } = await busyWith()
  const full = vi.spyOn(shelf, 'set').mockImplementation(() => {
    throw new Error('the disk is full')
  })
  onTestFinished(() => full.mockRestore())
  engine.end()
  await vi.waitFor(() => expect(chat.busy).toBe(false))
  for (const [at, sent] of ['second', 'third'].entries()) {
    say(sent)
    await vi.waitFor(() => expect(engine.asked).toHaveLength(at + 2))
    engine.end()
    await vi.waitFor(() => expect(chat.busy).toBe(false))
  }
  expect(chat.queue).toEqual([])
  expect(texts(chat.waiting())).toEqual(['second', 'third'])
  full.mockRestore()
  await quit()
  expect(chat.waiting()).toEqual([])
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
test('words a page left before the disk had them are back, also when the next page is left before it read them (lxorb/orden-issues#2767)', async () => {
  const leave = async () => {
    const { settleUp, written } = await import('../../parting/src/api')
    settleUp()
    const left = Object.entries(localStorage)
    await written()
    for (const [key, value] of left) localStorage.setItem(key, value)
    vi.stubGlobal('indexedDB', new IDBFactory())
  }
  const { chat } = await busyWith('second')
  chat.text = 'half a thou'
  await leave()
  const known = vi.spyOn(place, 'spacesKnown').mockReturnValueOnce(new Promise(() => undefined))
  const next = await start()
  await vi.waitFor(() => expect(known).toHaveBeenCalled())
  next.chat.text = 'and more'
  await leave()
  const last = await start()
  await vi.waitFor(() => expect(texts(last.chat.queue)).toEqual(['second']))
  expect(last.chat.text).toBe('half a thou\n\nand more')
})
test('words taken away or sent while the page is left do not come back from the write it cut off (lxorb/orden-issues#2767)', async () => {
  const { chat, quit } = await busyWith('second', 'third')
  chat.text = 'and more'
  await quit()
  const { settleUp, written } = await import('../../parting/src/api')
  const cut = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
    throw new Error('the page is gone')
  })
  onTestFinished(() => cut.mockRestore())
  chat.unqueue(chat.queue[0]!.id)
  chat.submit(nothing)
  settleUp()
  const left = Object.entries(localStorage)
  await written()
  expect(cut).toHaveBeenCalled()
  cut.mockRestore()
  for (const [key, value] of left) localStorage.setItem(key, value)
  expect((await onDisk()).sort()).toEqual(['and more', 'second', 'third'])
  const next = await start()
  await vi.waitFor(() => expect(texts(next.chat.queue)).toEqual(['third', 'and more']))
  expect(next.chat.text).toBe('')
})
test('the first message of a chat that never reached the disk comes back to the field', async () => {
  engine.begins = false
  const before = await start()
  before.say('asked just now')
  await vi.waitFor(() => expect(engine.reached).toBe(1))
  before.chat.text = 'and then'
  await before.quit()
  const { chat, quit } = await start()
  await vi.waitFor(() => expect(chat.text).toBe('asked just now\n\nand then'))
  await quit()
  expect(await onDisk()).toEqual(['asked just now\n\nand then'])
})
test('a window takes what a closed one left, at its start and while it stays, and leaves an open one its own', async () => {
  place.windowSlot = 1
  const other = await busyWith('of the other')
  await other.quit()
  const locks = fakeLocks()
  let close = (): void => undefined
  void locks.request('orden:window:1', () => new Promise<void>((over) => (close = over)))
  const beside = await start(0, locks)
  await vi.waitFor(() => expect(beside.chat.heads).toHaveLength(1))
  expect(beside.chat.queued).toEqual({})
  beside.chat.text = 'my own'
  const queued = () => texts(Object.values(beside.chat.queued).flat())
  for (const said of ['reloads', 'closed', 'closed']) {
    localStorage.setItem('orden:window-left:1', String(said === 'closed' ? 1 : Date.now()))
    close()
    window.dispatchEvent(new StorageEvent('storage', { key: 'orden:window-left:1' }))
    if (said === 'closed') await vi.waitFor(() => expect(queued()).toEqual(['of the other']))
    else await settle()
    expect([queued().length, beside.chat.text]).toEqual([said === 'closed' ? 1 : 0, 'my own'])
  }
  await beside.quit()
  beside.chat.text = ''
  await beside.quit()
  const { chat, quit } = await start()
  await vi.waitFor(() => expect(texts(Object.values(chat.queued).flat())).toEqual(['of the other']))
  await quit()
  expect((await start(1)).chat.queued).toEqual({})
  expect(await onDisk()).toEqual(['of the other'])
})
test.each([
  ['went on since it was written down', 'mine', 'mine and more', 'theirs\n\nmine and more'],
  ['holds the same words', 'theirs', 'theirs', 'theirs'],
])('words of a closed window come once, and are kept once, where the field %s', async (_, written, now, all) => {
  const locks = fakeLocks()
  let close = (): void => undefined
  void locks.request('orden:window:1', () => new Promise<void>((over) => (close = over)))
  const { chat, quit } = await start(0, locks)
  await vi.waitFor(() => expect(chat.thread).not.toBeNull())
  const { owed, oweTogether } = await import('../../held-database/src/api')
  const row = { id: 'left', chat: '', text: 'theirs', chips: [], window: 1 }
  await oweTogether([owed<object>('ai-waiting').owing('chats', row.id, () => row)])
  chat.text = written
  await vi.waitFor(async () => expect((await onDisk()).sort()).toEqual([written, 'theirs'].sort()))
  chat.text = now
  localStorage.setItem('orden:window-left:1', '1')
  close()
  window.dispatchEvent(new StorageEvent('storage', { key: 'orden:window-left:1' }))
  await vi.waitFor(async () => {
    await quit()
    expect([chat.text, await onDisk()]).toEqual([all, [all]])
  })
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
