import 'fake-indexeddb/auto'
import { expect, onTestFinished, test, vi } from 'vitest'
import { fakeLocks } from '../../../../../test/fake-locks'

vi.mock('../../../platform/src/tauri', () => ({
  invoke: () => Promise.reject(new Error('not here')),
}))
const { deleteThread, keepThread, listThreads, newThread, threadCopy } = await import('./threads')
const { keep, storedKeys, storedText } = await import('../../../platform/src/api')
const { webMeta } = await import('../../../web-backend/src/api')
const { settleUp } = await import('../../../parting/src/api')
const another = () => {
  vi.resetModules()
  return import('./threads')
}
test('threads written at once in one space are all in its list', async () => {
  const made = Array.from({ length: 12 }, (_, at) => {
    const thread = newThread('space-1', 'anthropic', 'claude-opus-5-5', 'high', 'full')
    thread.title = `Chat ${String(at)}`
    return thread
  })
  await Promise.all(made.map((one) => keepThread(one)))
  const listed = (await listThreads('space-1')).map((one) => one.id).sort()
  expect(listed).toEqual(made.map((one) => one.id).sort())
  const [gone, ...rest] = made
  if (!gone) throw new Error('no thread')
  await Promise.all([deleteThread('space-1', gone.id), ...rest.map((one) => keepThread(one))])
  expect((await listThreads('space-1')).map((one) => one.id).sort()).toEqual(rest.map((one) => one.id).sort())
  expect(Object.keys(localStorage).filter((key) => key.includes('ai-left'))).toEqual([])
})
test('a thread is listed with its words for the search', async () => {
  const thread = newThread('space-3', 'anthropic', 'claude-opus-5-5', 'high', 'full')
  const draft = { text: 'What is in\nBirds.md?', attachments: [] }
  thread.turns = [
    { id: 'y1', role: 'you', at: 1, draft, parts: [] },
    {
      id: 'm1',
      role: 'model',
      at: 2,
      parts: [
        { kind: 'thinking', text: 'hm', ms: 40 },
        { kind: 'text', text: 'Herons.' },
      ],
    },
  ]
  await keepThread(thread)
  expect((await listThreads('space-3')).map((one) => one.words)).toEqual(['What is in Birds.md? Herons.'])
})
test('threads two windows write at once in one space are all in its list', async () => {
  const other = await another()
  const made = Array.from({ length: 12 }, (_, at) => {
    const thread = newThread('space-2', 'anthropic', 'claude-opus-5-5', 'high', 'full')
    thread.title = `Chat ${String(at)}`
    return thread
  })
  await Promise.all(made.map((one, at) => (at % 2 ? other.keepThread(one) : keepThread(one))))
  expect((await listThreads('space-2')).map((one) => one.id).sort()).toEqual(made.map((one) => one.id).sort())
})
test('what a chat was changed to as the page went is there at the next start, and goes over nothing newer (lxorb/orden-issues#3160)', async () => {
  type One = ReturnType<typeof newThread>
  const [changed, gone, fresh, newer, since] = ['Herons', 'Egrets', 'Terns', 'Storks', 'Rails'].map((title) => ({
    ...newThread('space-4', 'anthropic', 'claude-opus-5-5'),
    title,
  })) as [One, One, One, One, One]
  for (const one of [changed, gone, newer, since]) await keepThread(one)
  const refused = vi.spyOn(await webMeta(), 'change').mockRejectedValue(new Error('the page is gone'))
  Object.assign(changed, { archived: true, title: 'Snowy', pinned: 5 })
  fresh.turns.push({ id: 'y', role: 'you', at: 1, draft: { text: 'Quite new', attachments: [] }, parts: [] })
  const going = [
    keepThread(changed),
    deleteThread('space-4', gone.id),
    keepThread(fresh),
    keepThread(newer),
    keepThread(since),
  ]
  settleUp()
  const left = storedKeys().map((key) => [key, storedText(key) ?? ''] as const)
  await Promise.allSettled(going)
  refused.mockRestore()
  await keepThread(Object.assign(newer, { title: 'Newer', updated: newer.updated + 1 }))
  await deleteThread('space-4', since.id)
  for (const [key, text] of left) keep(key as Parameters<typeof keep>[0], text)
  const next = await another()
  const heads = await next.listThreads('space-4')
  expect(heads.map((one) => one.title).sort()).toEqual(['Newer', 'Snowy', 'Terns'])
  expect(heads.find((one) => one.id === changed.id)).toMatchObject({ archived: true, pinned: 5 })
  expect((await next.readThread('space-4', fresh.id))?.turns).toEqual(fresh.turns)
  expect(storedKeys().filter((key) => key.includes('ai-left'))).toEqual([])
})
test('a record of an earlier version goes over an older file only (lxorb/orden-issues#3160)', async () => {
  const thread = { ...newThread('space-5', 'anthropic', 'claude-opus-5-5'), updated: 10 }
  const you = (id: string) => ({ id, role: 'you' as const, at: 1, draft: { text: id, attachments: [] }, parts: [] })
  thread.turns.push(you('one'), you('two'))
  await keepThread(thread)
  const said = async (at: number) => {
    keep(`orden:ai-left:${thread.id}`, JSON.stringify({ at, after: ['one'], turns: [you('three')] }))
    const next = await another()
    return (await next.readThread('space-5', thread.id))?.turns.map((one) => one.id)
  }
  expect(await said(9)).toEqual(['one', 'two'])
  expect(await said(11)).toEqual(['one', 'three'])
})
test('what a page left undoes no goal that another window set (lxorb/orden-issues#3333)', async () => {
  const goal = { condition: 'Count', state: 'pursuing' as const, started: 1, turns: 1, tokens: 0, budget: { turns: 9 } }
  const thread = {
    ...newThread('space-8', 'anthropic', 'claude-opus-5-5'),
    goal: { ...goal, started: 2, id: 'other' },
  }
  await keepThread(thread)
  keep(`orden:ai-left:${thread.id}`, JSON.stringify({ ...thread, goal, title: 'Snowy', filed: true, after: [] }))
  const read = await (await another()).readThread('space-8', thread.id)
  expect(read).toMatchObject({ title: 'Snowy', goal: { started: 2, id: 'other' } })
})
const line = (id: string, text = id) => ({
  id,
  role: 'model' as const,
  at: 1,
  parts: [{ kind: 'text' as const, text }],
})
async function twoWindows() {
  Object.defineProperty(navigator, 'locks', { configurable: true, value: fakeLocks() })
  onTestFinished(() => void Reflect.deleteProperty(navigator, 'locks'))
  const thread = { ...newThread('space-9', 'anthropic', 'claude-opus-5-5'), turns: [line('one'), line('two')] }
  await keepThread(thread)
  const meta = await webMeta()
  const opened = async () => {
    let [writes, dies] = [(): void => undefined, (_: Error): void => undefined]
    const over = new Promise<void>((done, fail) => ([writes, dies] = [done, fail]))
    over.catch(() => undefined)
    const change = vi.fn<typeof meta.change>((...asked) => over.then(() => meta.change(...asked)))
    const api = { webMeta: () => Promise.resolve({ get: meta.get.bind(meta), change }) }
    vi.doMock('../../../web-backend/src/api', () => api)
    const threads = await another()
    const { settleUp } = await import('../../../parting/src/api')
    const chat = (await threads.readThread('space-9', thread.id))!
    const keeps = () => threads.keepThread(chat).catch(() => undefined)
    return { threads, chat, change, keeps, writes, leaves: settleUp, dies: () => dies(new Error('the page is gone')) }
  }
  const windows = [await opened(), await opened()] as const
  vi.doUnmock('../../../web-backend/src/api')
  const left = () => storedKeys().filter((key) => key.startsWith('orden:ai-left'))
  const next = async (id = thread.id) => {
    const threads = await another()
    return vi.waitFor(async () => {
      const read = await threads.readThread('space-9', id)
      expect(left()).toEqual([])
      return read
    }, 5_000)
  }
  return { windows, next, left, meta, wrote: (asked: Parameters<typeof meta.change>) => meta.change(...asked) }
}
const goal = { condition: 'Count', state: 'paused' as const, started: 1, turns: 1, tokens: 0, budget: { turns: 9 } }
test('what each of two windows left of a chat is in it at the next start, the write that was under way too (lxorb/orden-issues#3338)', async () => {
  const { windows, next, left, wrote } = await twoWindows()
  const [one, two] = windows
  one.chat.turns.push(line('new', 'wh'))
  one.chat.pinned = 5
  void one.keeps()
  await vi.waitFor(() => expect(one.change).toHaveBeenCalled())
  one.chat.turns[2]!.parts = line('new', 'whole').parts
  delete one.chat.pinned
  one.chat.title = 'Egrets'
  void one.keeps()
  two.chat.turns = [line('two'), line('other')]
  Object.assign(two.chat, { goal, archived: true })
  void two.keeps()
  for (const { leaves } of [two, one]) leaves()
  expect(left()).toHaveLength(2)
  await wrote(one.change.mock.calls[0]!)
  for (const { dies } of [two, one]) dies()
  const read = await next()
  expect(read).toMatchObject({ title: 'Egrets', archived: true, goal })
  expect(read?.pinned).toBeUndefined()
  const texts = read?.turns.flatMap(({ parts }) => parts.map((part) => ('text' in part ? part.text : '')))
  expect(texts?.sort()).toEqual(['other', 'two', 'whole'])
})
test('a window that wrote what it had left takes nothing away that another one left (lxorb/orden-issues#3338)', async () => {
  const { windows, next } = await twoWindows()
  const [stays, gone] = windows
  stays.chat.pinned = 5
  const kept = stays.keeps()
  await vi.waitFor(() => expect(stays.change).toHaveBeenCalled())
  stays.leaves()
  gone.chat.goal = goal
  void gone.keeps()
  gone.leaves()
  gone.dies()
  stays.writes()
  await kept
  expect(await next()).toMatchObject({ pinned: 5, goal })
})
test('what a window left stays until the file has it, a read that fails or finds no chat included (lxorb/orden-issues#3338)', async () => {
  const { windows, next, left, meta } = await twoWindows()
  const [{ chat, ...one }] = windows
  chat.title = 'Egrets'
  void one.keeps()
  one.leaves()
  one.dies()
  const get = vi.fn<typeof meta.get>(() => Promise.reject(new Error('the disk is away')))
  vi.doMock('../../../web-backend/src/api', () => ({ webMeta: () => Promise.resolve({ get, change: one.change }) }))
  await (await another()).readThread('space-9', chat.id).catch(() => null)
  vi.doUnmock('../../../web-backend/src/api')
  expect(get).toHaveBeenCalled()
  const key = `ai-thread:space-9:${chat.id}`
  const file = await meta.get(key)
  const says = (text: string) => meta.change('ai-threads:space-9', (was) => was ?? '[]', { [key]: text })
  await says('{')
  await (await another()).readThread('space-9', chat.id)
  expect(left()).toHaveLength(1)
  await says(file!)
  expect((await next())?.title).toBe('Egrets')
})
test('an answer that ended as its window went is whole and not a stopped one, whichever window left first (lxorb/orden-issues#3338)', async () => {
  for (const order of [0, 1]) {
    const { windows, next } = await twoWindows()
    const [answers, looks] = windows
    const { chat } = answers
    chat.turns.push(line('three', 'Half'))
    chat.answering = 'three'
    answers.writes()
    await answers.keeps()
    await looks.threads.readThread('space-9', chat.id)
    answers.change.mockImplementation(() => Promise.reject(new Error('the page is gone')))
    chat.turns[2]!.parts = line('three', 'Half and the rest').parts
    delete chat.answering
    void answers.keeps()
    looks.chat.title = 'Egrets'
    void looks.keeps()
    looks.dies()
    for (const { leaves } of order ? windows : [looks, answers]) leaves()
    const read = await next()
    expect(read?.title).toBe('Egrets')
    expect(read?.turns.at(-1)?.parts).toEqual(line('three', 'Half and the rest').parts)
  }
})
test('copies of a chat make the same chat in whatever order and however often they land (lxorb/orden-issues#3338)', async () => {
  let at = 3338
  const random = (most: number) => ((at = (at * 1_103_515_245 + 12_345) & 0x7fffffff) >> 8) % most
  const one = <T>(...all: T[]): T => all[random(all.length)]!
  const names = ['title', 'pinned', 'model', 'answering', 'later', 'a', 'b', 'c', 'd']
  const base = newThread('space-10', 'anthropic', 'claude-opus-5-5')
  const copy = () => ({
    ...base,
    title: one('Herons', 'Egrets', 'Storks'),
    provider: one('anthropic', 'openai'),
    model: one('x', 'y', 'z'),
    changed: Object.fromEntries(names.filter(() => random(2)).map((name) => [name, random(3)])),
    pinned: one(undefined, 1, 11),
    answering: one(undefined, 'a', 'b'),
    later: one(undefined, { known: 1 }, { known: 2 }),
    goal: one(undefined, {
      ...goal,
      state: one('paused', 'cleared'),
      started: random(2),
      tokens: random(3),
    }),
    turns: ['a', 'b', 'c', 'd'].flatMap((id, place) =>
      random(3)
        ? {
            ...line(id, one('', 'Half', 'Whole')),
            at: place,
            ...one({}, { place: [place + 1.5] }, { place: [place, 'a', 1] }),
          }
        : [],
    ),
  })
  const meta = await webMeta()
  const key = `ai-thread:space-10:${base.id}`
  for (let round = 0; round < 60; round++) {
    const [file, ...copies] = [copy(), copy(), copy(), copy()]
    const ends: unknown[] = []
    for (const order of ['012', '021', '102', '120', '201', '210', '2110202']) {
      await meta.change('ai-threads:space-10', () => '[]', { [key]: JSON.stringify(file) })
      for (const name of order) {
        keep(`orden:ai-left-by:${base.id}:${name}`, JSON.stringify({ ...copies[Number(name)], filed: true, at: 1 }))
        await listThreads('space-10')
      }
      ends.push({ ...JSON.parse((await meta.get(key))!), answeringAt: 0 })
    }
    for (const end of ends) expect(end).toEqual(ends[0])
  }
  expect(storedKeys().filter((name) => name.startsWith('orden:ai-left'))).toEqual([])
})
test('what a window left does not go over what was changed later, and a model stays with its provider (lxorb/orden-issues#3338)', async () => {
  const { windows, next } = await twoWindows()
  const [stays, gone] = windows
  const clock = vi.spyOn(Date, 'now')
  onTestFinished(() => clock.mockRestore())
  const start = Date.now()
  const at = (seconds: number) => clock.mockReturnValue(start + seconds * 1_000)
  const held = await stays.threads.take(stays.chat)
  Object.assign(gone.chat, { title: 'Older', provider: 'openai', model: 'one' })
  void gone.keeps()
  at(1)
  Object.assign(stays.chat, { title: 'Newer', model: 'two' })
  stays.writes()
  await held?.put()
  at(2)
  gone.leaves()
  gone.dies()
  held?.release()
  expect(await next()).toMatchObject({ title: 'Newer', provider: 'anthropic', model: 'two' })
})
test('what a window left and what it holds is only what it changed (lxorb/orden-issues#3338)', async () => {
  for (const isLeft of [true, false]) {
    const { windows, next, meta } = await twoWindows()
    const [{ chat, ...one }] = windows
    const key = `ai-thread:space-9:${chat.id}`
    const earlier = {
      ...JSON.parse((await meta.get(key))!),
      title: 'T',
      model: 'x',
      effort: 'low',
      turns: [line('one')],
    }
    await meta.change('ai-threads:space-9', (was) => was ?? '[]', { [key]: JSON.stringify(earlier) })
    chat.pinned = 5
    const kept = one.keeps()
    if (isLeft) one.leaves()
    if (isLeft) one.dies()
    else one.writes()
    await kept
    const read = await next()
    expect(read).toMatchObject({ title: 'T', model: 'x', effort: 'low', pinned: 5 })
    expect(read?.turns.map(({ id }) => id)).toEqual(['one'])
  }
})
test('what a window left stands also when the file was changed in the same moment (lxorb/orden-issues#3338)', async () => {
  const { windows, next } = await twoWindows()
  const [first, second] = windows
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  onTestFinished(() => clock.mockRestore())
  first.chat.goal = { ...goal, started: 1 }
  first.writes()
  await first.keeps()
  second.chat.goal = { ...goal, started: 2 }
  void second.keeps()
  await vi.waitFor(() => expect(second.change).toHaveBeenCalled())
  second.leaves()
  second.dies()
  expect((await next())?.goal?.started).toBe(2)
})
test('turns taken back and put back again stay, though the first of both is all that was written (lxorb/orden-issues#3338)', async () => {
  const { windows, next, wrote } = await twoWindows()
  const [{ chat, ...one }] = windows
  const back = chat.turns.splice(1)
  void one.keeps()
  await vi.waitFor(() => expect(one.change).toHaveBeenCalled())
  chat.turns.push(...back)
  void one.keeps()
  one.leaves()
  await wrote(one.change.mock.calls[0]!)
  one.dies()
  expect((await next())?.turns.map(({ id }) => id)).toEqual(['one', 'two'])
})
test('what is changed after a clock was set back still goes over what it follows (lxorb/orden-issues#3338)', async () => {
  const { windows, next } = await twoWindows()
  const [first, second] = windows
  const clock = vi.spyOn(Date, 'now')
  onTestFinished(() => clock.mockRestore())
  const start = Date.now()
  const at = (seconds: number) => clock.mockReturnValue(start + seconds * 1_000)
  const says = ({ chat }: typeof first, id: string) => {
    chat.title = id
    chat.turns.push({ ...line(id), at: Date.now() })
  }
  at(0)
  says(first, 'three')
  first.writes()
  await first.keeps()
  await second.threads.readThread('space-9', second.chat.id)
  at(-3_600)
  first.chat.turns[2]!.parts = line('three', 'again').parts
  void first.keeps()
  first.leaves()
  at(-3_590)
  says(second, 'four')
  void second.keeps()
  second.leaves()
  first.dies()
  second.dies()
  const read = await next()
  expect(read?.title).toBe('four')
  expect(read?.turns.map(({ id }) => id)).toEqual(['one', 'two', 'three', 'four'])
  expect(read?.turns[2]?.parts).toEqual(line('three', 'again').parts)
})
test('a chat no window had written yet is there whole at the next start (lxorb/orden-issues#3338)', async () => {
  const { windows, next } = await twoWindows()
  const [{ threads, leaves, dies }] = windows
  const chat = { ...threads.newThread('space-9', 'anthropic', 'claude-opus-5-5'), turns: [line('first')] }
  threads.leaveTo(chat)
  chat.title = 'Egrets'
  void threads.keepThread(chat).catch(() => undefined)
  leaves()
  dies()
  const read = await next(chat.id)
  expect(read).toMatchObject({ title: 'Egrets', turns: [{ id: 'first' }] })
})
test('a chat another window waits in is listed so, and its line in the list does not keep it (lxorb/orden-issues#3316)', async () => {
  Object.defineProperty(navigator, 'locks', { configurable: true, value: fakeLocks() })
  onTestFinished(() => void Reflect.deleteProperty(navigator, 'locks'))
  const thread = { ...newThread('space-7', 'anthropic', 'claude-opus-5-5'), state: 'error' as const }
  await keepThread(thread)
  const states = async () => (await listThreads('space-7')).map((one) => one.state)
  await navigator.locks.request(`orden-ai-waits:${thread.id}:window-b`, async () => {
    expect(await states()).toEqual(['waiting'])
    await keepThread(thread)
  })
  expect(await states()).toEqual(['error'])
})
test('what two windows write at once is all in the file, and nothing once one of them deletes the chat, though neither hears the other (lxorb/orden-issues#3263)', async () => {
  vi.stubGlobal('BroadcastChannel', undefined)
  Object.defineProperty(navigator, 'locks', { configurable: true, value: fakeLocks() })
  onTestFinished(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'locks')
  })
  const [one, two] = [await another(), await another()]
  const lost: string[] = []
  let clock = 0
  const says = (thread: ReturnType<typeof newThread> | null) =>
    thread?.turns.map(({ id, parts }) => `${id}: ${parts.map((part) => ('text' in part ? part.text : '')).join('')}`)
  for (let seed = 1; seed <= 150; seed++) {
    let at = seed * 7919
    const random = (most: number) => ((at = (at * 1_103_515_245 + 12_345) & 0x7fffffff) >> 8) % most
    const { id } = one.newThread('space-6', 'anthropic', 'claude-opus-5-5')
    await one.keepThread({ ...newThread('space-6', 'anthropic', 'claude-opus-5-5'), id })
    const [asked, lines]: string[][] = [[], []]
    const isDeleted = seed % 5 === 0
    const said = [one, two].map(async (window, name) => {
      const pause = async () => {
        for (let left = random(4); left > 0; left--) await window.readThread('space-6', id)
      }
      const thread = await window.readThread('space-6', id)
      if (!thread) throw new Error('no chat')
      for (let turn = 0; turn < 6; turn++) {
        await pause()
        if (isDeleted && name && turn === 3) {
          await navigator.locks.request(`orden-ai-answer:${id}`, () => window.deleteThread('space-6', id))
          break
        }
        const word = `${String(name)} ${String(turn)}`
        const how = random(4)
        if (how < 2) {
          if (how) Object.assign(thread, name ? { title: String(turn) } : { pinned: turn })
          else {
            lines?.push(`${word}: line`)
            thread.turns.push({ id: word, role: 'model', at: (clock += 1), parts: [{ kind: 'text', text: 'line' }] })
          }
          await window.keepThread(thread)
          continue
        }
        let taken = await window.take(thread)
        while (!taken && !window.isDeleted(id)) {
          await navigator.locks.request(`orden-ai-answer:${id}`, () => undefined)
          taken = await window.take(thread)
        }
        if (!taken) break
        asked?.push(`${word}: whole answer`)
        const part = { kind: 'text' as const, text: 'whole' }
        thread.turns.push({ id: word, role: 'model', at: (clock += 1), parts: [part] })
        await taken.put()
        await pause()
        part.text += ' answer'
        await taken.put()
        taken.release()
      }
      return thread
    })
    const [{ pinned } = {}, { title } = {}] = await Promise.all(said)
    await vi.waitFor(async () => {
      const file = await threadCopy('space-6', id)
      if (isDeleted && ![one, two].some((window) => window.keepOwed().length)) return
      const isKept = lines?.every((line) => says(file)?.includes(line))
      if (!isKept || file?.pinned !== pinned || (title && file?.title !== title)) throw new Error('not all kept yet')
    })
    const all = says(await threadCopy('space-6', id))
    if (isDeleted) {
      if (all) lost.push(`${String(seed)}: written again with ${all.join()}`)
      continue
    }
    const answers = all?.filter((turn) => !lines?.includes(turn))
    if (answers?.join() !== asked?.join() || all?.length !== new Set(all).size)
      lost.push(`${String(seed)}: ${String(asked?.join())} but ${String(all?.join())}`)
  }
  expect(lost).toEqual([])
})
