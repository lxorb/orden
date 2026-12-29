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
            thread.turns.push({ id: word, role: 'model', at: turn, parts: [{ kind: 'text', text: 'line' }] })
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
        thread.turns.push({ id: word, role: 'model', at: turn, parts: [part] })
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
