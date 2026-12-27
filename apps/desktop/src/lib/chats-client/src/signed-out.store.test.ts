import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { writeOwed } from '../../parting/src/api'

type Row = Record<string, unknown>
interface File {
  chats: Map<string, Row>
  outbox: Map<string, Row>
  drafts: Map<string, Row>
}
const CHAT = `c_${'1'.repeat(32)}`
const world = vi.hoisted(() => ({
  online: true,
  listed: true,
  posting: true,
  refused: false,
  held: [] as (() => void)[],
  holding: false,
  asked: [] as (() => void)[],
  asking: false,
  window: [] as Row[],
  read: [] as (() => void)[],
  reading: false,
  sent: [] as string[],
  wrote: [] as unknown[],
  full: false,
  unread: '',
  files: new Map<string, File>(),
}))
vi.mock('../../accounts/src/api', () => ({
  request: async (path: string, options: { body?: { events?: { id: string; body?: string }[] } }) => {
    if (!world.online) throw new TypeError('Failed to fetch')
    if (path === '/v2/chats') {
      const meta = { topic: '', posting: 'writers', slowmode: 0 }
      const row = { id: CHAT, space: 'space', role: 'write', members: 2, lastSeq: 0, lastAt: null, lastBy: null }
      const listed = { ...row, readSeq: 0, mentions: 0, notify: null, mutedUntil: null, meta }
      return { chats: world.listed ? [listed] : [] }
    }
    if (path.endsWith('/members')) {
      if (world.asking) await new Promise<void>((go) => world.asked.push(go))
      return { members: [] }
    }
    const events = options.body?.events
    if (!path.endsWith('/events') || !events || !world.posting) throw new TypeError('Failed to fetch')
    if (world.holding) await new Promise<void>((go) => world.held.push(go))
    if (world.refused) return { results: events.map((one) => ({ id: one.id, refused: 'role' })) }
    world.sent.push(...events.map((one) => one.body ?? ''))
    return { results: events.map((one, at) => ({ id: one.id, seq: at + 1, at: 1 })) }
  },
}))
vi.mock('../../platform/src/api', () => ({
  isNative: true,
  invoke: (command: string, asked: { account: string; all?: boolean; asks?: Row[]; changes?: Row[] }) => {
    if (command === 'chat_store_accounts') return Promise.resolve([...world.files.keys()])
    if (command === 'chat_store_forget') {
      if (world.full) return Promise.reject(new Error('disk full'))
      const { outbox, drafts, chats } = world.files.get(asked.account) ?? {}
      if (asked.all || !(outbox?.size || drafts?.size)) world.files.delete(asked.account)
      else chats?.clear()
    }
    const file = world.files.get(asked.account) ?? {
      chats: new Map<string, Row>(),
      outbox: new Map<string, Row>(),
      drafts: new Map<string, Row>(),
    }
    if (command === 'chat_store_read') {
      if (asked.asks?.some((ask) => ask.t === world.unread)) return Promise.reject(new Error('disk busy'))
      if (world.reading && (asked.asks ?? []).some((ask) => ask.t === 'window')) {
        world.reading = false
        return new Promise<void>((go) => world.read.push(go)).then(() => [world.window])
      }
      return Promise.resolve(
        (asked.asks ?? []).map((ask) => {
          if (ask.t === 'chats') return [...file.chats.values()]
          if (ask.t === 'outbox') return [...file.outbox.values()]
          if (ask.t === 'drafts') return [...file.drafts.values()]
          return ask.t === 'unread' ? 0 : []
        }),
      )
    }
    if (command !== 'chat_store_write') return Promise.resolve()
    if (world.full) return Promise.reject(new Error('disk full'))
    world.files.set(asked.account, file)
    world.wrote.push((asked.changes ?? []).map((one) => one.t))
    for (const { t, ...change } of asked.changes ?? []) {
      const id = String(change.id)
      const chat = String(change.chat)
      if (t === 'chat') file.chats.set(id, { ...change, read_seq: change.readSeq, complete: change.complete ? 1 : 0 })
      if (t === 'queue') file.outbox.set(id, { ...change, made_at: change.madeAt })
      if (t === 'unqueue') file.outbox.delete(id)
      const waiting = file.outbox.get(id)
      if (t === 'mark' && waiting) file.outbox.set(id, { ...waiting, tries: change.tries, refused: change.refused })
      if (t === 'draft') file.drafts.set(chat, change)
      if (t === 'undraft') file.drafts.delete(chat)
      if (t === 'forget') file.chats.delete(chat)
    }
    return Promise.resolve()
  },
}))
const { chats } = await (await import('./api')).chatStore()
const { account } = await import('../../accounts/src/api')
await account.restore()
async function signedOut(how?: 'deleted') {
  await account.signOut(how)
  await chats.forget(how === 'deleted')
}
async function signedIn(id: string) {
  account.token = `token-${id}`
  account.user = { id, email: `${id}@example.com`, name: null }
  await chats.start(id)
}
const post = (body: string, more: { parent?: string; from?: string } = {}) =>
  chats.post(CHAT, { body, account: chats.accountId, ...more })
async function wroteOffline() {
  await signedIn('ana')
  world.online = false
  await post('written offline')
  chats.drafts.keep(CHAT, 'half a thought')
}
beforeEach(async () => {
  await chats.forget()
  Object.assign(world, {
    online: true,
    listed: true,
    posting: true,
    refused: false,
    held: [],
    holding: false,
    asked: [],
    asking: false,
    window: [],
    read: [],
    reading: false,
    sent: [],
    full: false,
    unread: '',
  })
  world.files = new Map()
})
describe('signing out (lxorb/orden-issues#2158)', () => {
  test('forgets the chats it was shown but keeps what the reader wrote and has not sent, which the same account sends when it signs in again', async () => {
    await wroteOffline()
    await signedOut()
    expect([...(world.files.get('ana')?.chats.keys() ?? [])]).toEqual([])
    world.online = true
    await signedIn('bo')
    await chats.reconnected()
    expect([world.sent, chats.drafts.of(CHAT)]).toEqual([[], ''])
    await chats.forget()
    await signedIn('ana')
    await vi.waitFor(() => expect(world.sent).toEqual(['written offline']))
    expect(chats.drafts.of(CHAT)).toBe('half a thought')
  })
  test('with nothing waiting to be sent, leaves no chat store of the account behind', async () => {
    await signedIn('ana')
    expect(world.files.has('ana')).toBe(true)
    await signedOut()
    expect(world.files.has('ana')).toBe(false)
  })
  test('the disk took no change of, is finished once it does (lxorb/orden-issues#2970)', async () => {
    await signedIn('ana')
    world.full = true
    await signedOut()
    expect(world.files.has('ana')).toBe(true)
    world.full = false
    await vi.waitFor(() => expect(world.files.has('ana')).toBe(false), 5000)
  })
  test('of an account that is deleted, leaves nothing of it behind, though words were waiting, while a plain sign-out of it keeps them', async () => {
    await (await import('./api')).wakeChats()
    await wroteOffline()
    await account.signOut()
    await vi.waitFor(() => {
      const file = world.files.get('ana')
      expect([file?.chats.size, file?.outbox.size]).toEqual([0, 1])
    })
    await wroteOffline()
    await account.signOut('deleted')
    await vi.waitFor(() => expect(world.files.has('ana')).toBe(false))
  })
  test('of an account that is deleted, leaves no draft of it behind, though the disk had refused the draft', async () => {
    await signedIn('gone')
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    chats.drafts.keep(CHAT, 'private words')
    world.full = true
    await vi.advanceTimersByTimeAsync(1000)
    const left = signedOut('deleted')
    world.full = false
    await vi.advanceTimersByTimeAsync(60_000)
    vi.useRealTimers()
    await left
    await vi.waitFor(() => expect(world.files.has('gone')).toBe(false))
  })
  test('of an account that is deleted, leaves nothing of it behind, though the answer to a post comes after', async () => {
    await (await import('./api')).wakeChats()
    await signedIn('ana')
    Object.assign(world, { holding: true, refused: true })
    await post('on its way')
    await vi.waitFor(() => expect(world.held).toHaveLength(1))
    await account.signOut('deleted')
    await vi.waitFor(() => expect(world.files.has('ana')).toBe(false))
    for (const go of world.held.splice(0)) go()
    world.holding = false
    await signedIn('ana')
    expect([...(world.files.get('ana')?.outbox.keys() ?? [])]).toEqual([])
  })
  test('keeps words the account refused, which the reader can still try again once signed in again', async () => {
    await signedIn('ana')
    world.refused = true
    const message = await post('not allowed yet')
    await vi.waitFor(() =>
      expect([...(world.files.get('ana')?.outbox.values() ?? [])].map((one) => one.refused)).toEqual(['role']),
    )
    await chats.forget()
    world.refused = false
    await signedIn('ana')
    await chats.retry(CHAT, message)
    await vi.waitFor(() => expect(world.sent).toEqual(['not allowed yet']))
  })
})
describe('a chat the account stops listing (lxorb/orden-issues#2158)', () => {
  test('keeps the words that waited in it where the reader finds them, to be deleted or sent again once it is listed again', async () => {
    await signedIn('ana')
    world.posting = false
    const other = await post('not wanted any more')
    world.listed = false
    await chats.reconnected()
    expect(chats.list.map((one) => [one.id, one.role])).toEqual([[CHAT, 'read']])
    await chats.discard(CHAT, other)
    await vi.waitFor(() => expect(chats.list).toEqual([]))
    world.listed = true
    await chats.reconnected()
    const message = await post('written while away')
    world.listed = false
    await chats.reconnected()
    await chats.reconnected()
    expect([...(world.files.get('ana')?.outbox.values() ?? [])].map((one) => one.refused)).toEqual(['role'])
    Object.assign(world, { listed: true, posting: true })
    await chats.reconnected()
    await chats.retry(CHAT, message)
    await vi.waitFor(() => expect(world.sent).toEqual(['written while away']))
  })
})
describe('words and the draft they were written in change places in one write (lxorb/orden-issues#2500)', () => {
  const onDisk = () => {
    const file = world.files.get('kim')
    const outbox = [...(file?.outbox.values() ?? [])].map((one) => (JSON.parse(String(one.event)) as Row).body)
    return [outbox, Object.fromEntries([...(file?.drafts ?? [])].map(([key, one]) => [key, one.text]))]
  }
  test('so a message waits in the outbox while nobody answers who it names, and holds up no other draft nor a sign-out', async () => {
    await signedIn('kim')
    chats.drafts.keep(CHAT, 'Dear @Lea')
    world.asking = true
    await post('Dear @Lea', { from: CHAT })
    expect([chats.drafts.of(CHAT), ...onDisk()]).toEqual(['', ['Dear @Lea'], {}])
    await vi.waitFor(() => expect(world.asked).toHaveLength(1))
    chats.drafts.keep('elsewhere', 'Half a thought')
    writeOwed()
    await vi.waitFor(() => expect(onDisk()).toEqual([['Dear @Lea'], { elsewhere: 'Half a thought' }]))
    await chats.forget()
    expect(onDisk()).toEqual([['Dear @Lea'], { elsewhere: 'Half a thought' }])
    world.asking = false
    await signedIn('kim')
    await vi.waitFor(() => expect(world.sent).toEqual(['Dear @Lea']))
  })
  test('so words that reach the draft while a message is being queued are in it with the message (lxorb/orden-issues#3083)', async () => {
    await signedIn('kim')
    chats.drafts.keep(CHAT, 'Dear all')
    writeOwed()
    await vi.waitFor(() => expect(onDisk()).toEqual([[], { [CHAT]: 'Dear all' }]))
    const sending = post('Dear all', { from: CHAT })
    chats.drafts.keep(CHAT, 'And one more')
    await sending
    expect(onDisk()).toEqual([['Dear all'], { [CHAT]: 'And one more' }])
  })
  test('so of two messages sent at once neither is a draft again (lxorb/orden-issues#3083)', async () => {
    await signedIn('kim')
    world.posting = false
    const send = (text: string) => {
      chats.drafts.keep(CHAT, text)
      return post(text, { from: CHAT })
    }
    await Promise.all([send('one'), send('two')])
    expect(onDisk()).toEqual([['one', 'two'], {}])
  })
  test('so words the outbox refuses stay the draft they were, a message as an edit', async () => {
    await signedIn('kim')
    const edited = `${CHAT}/edit/m1`
    chats.drafts.keep(CHAT, 'Dear all')
    chats.drafts.keep(edited, 'Rewritten')
    writeOwed()
    world.full = true
    await expect(post('Dear all', { from: CHAT })).rejects.toThrow('disk full')
    const edit = { kind: 'edit', target: 'm1', body: 'Rewritten' } as const
    await expect(chats.write(CHAT, edit, 'kim')).rejects.toThrow('disk full')
    expect([chats.drafts.of(CHAT), chats.drafts.of(edited)]).toEqual(['Dear all', 'Rewritten'])
    world.full = false
    await chats.drafts.save()
    expect(onDisk()).toEqual([[], { [CHAT]: 'Dear all', [edited]: 'Rewritten' }])
  })
  test('so words the store refused once are written before leaving, with nothing typed since', async () => {
    await signedIn('kim')
    chats.drafts.keep(CHAT, 'Dear all')
    world.full = true
    writeOwed()
    world.full = false
    await vi.waitFor(() => {
      writeOwed()
      expect(onDisk()).toEqual([[], { [CHAT]: 'Dear all' }])
    })
  })
  const slowly = () => {
    const waiting: { done: () => void; fail: (error: Error) => void }[] = []
    const queued = async ({ wrote }: { wrote: () => void }) => {
      await new Promise<void>((done, fail) => waiting.push({ done, fail }))
      wrote()
    }
    return { waiting, queued }
  }
  test('so every send takes the words of its moment, and what is typed meanwhile stays (lxorb/orden-issues#2652)', async () => {
    await signedIn('kim')
    const { drafts } = chats
    const { waiting, queued } = slowly()
    drafts.keep(CHAT, 'one')
    const first = drafts.hand(CHAT, queued)
    expect(drafts.of(CHAT)).toBe('')
    drafts.keep(CHAT, 'two')
    const second = drafts.hand(CHAT, queued)
    drafts.keep(CHAT, 'three')
    await drafts.save()
    expect(onDisk()).toEqual([[], { [CHAT]: 'one\n\ntwo\n\nthree' }])
    for (const one of waiting) one.done()
    await Promise.all([first, second])
    expect(drafts.of(CHAT)).toBe('three')
  })
  test('so sends that fail give their words back in the order they were written', async () => {
    await signedIn('kim')
    const { drafts } = chats
    const { waiting, queued } = slowly()
    const sent = ['ok', 'two', 'ok'].map((words) => {
      drafts.keep(CHAT, words)
      return drafts.hand(CHAT, queued).catch(() => undefined)
    })
    drafts.keep(CHAT, 'four')
    waiting[2]?.done()
    waiting[1]?.fail(new Error('disk full'))
    waiting[0]?.fail(new Error('disk full'))
    await Promise.all(sent)
    expect(drafts.of(CHAT)).toBe('ok\n\ntwo\n\nfour')
  })
  test('so a poll that fails while the next one is written leaves the next one whole', async () => {
    await signedIn('kim')
    const { drafts } = chats
    const { waiting, queued } = slowly()
    const poll = `${CHAT}/poll/`
    drafts.keep(poll, '{"question":"one"}')
    const sent = drafts.hand(poll, queued).catch(() => undefined)
    drafts.keep(poll, '{"question":"two"}')
    waiting[0]?.fail(new Error('disk full'))
    await sent
    expect(drafts.of(poll)).toBe('{"question":"two"}')
  })
})
test('a draft the disk would not read is neither written over nor taken for sent, and stands before the words typed since once it is read (lxorb/orden-issues#2969)', async () => {
  const drafts = new Map<string, Row>([[CHAT, { chat: CHAT, text: 'begun yesterday', at: 1 }]])
  world.files.set('lou', { chats: new Map(), outbox: new Map(), drafts })
  world.unread = 'drafts'
  await signedIn('lou')
  chats.drafts.keep(CHAT, 'Hello')
  writeOwed()
  await post('Hello', { from: CHAT })
  chats.drafts.keep(CHAT, 'typed since')
  await chats.drafts.save()
  await vi.waitFor(() => expect(world.sent).toEqual(['Hello']))
  expect(drafts.get(CHAT)?.text).toBe('begun yesterday')
  world.unread = ''
  const whole = 'begun yesterday\n\ntyped since'
  await vi.waitFor(() => expect(chats.drafts.of(CHAT)).toBe(whole), 5000)
  writeOwed()
  await vi.waitFor(() => expect([...drafts.values()].map((one) => one.text)).toEqual([whole]))
})
test('a message that waits is shown and sent though the disk would not read it at the start (lxorb/orden-issues#3005)', async () => {
  await wroteOffline()
  await chats.forget()
  Object.assign(world, { online: true, unread: 'outbox' })
  await signedIn('ana')
  expect(world.sent).toEqual([])
  world.unread = ''
  await vi.waitFor(() => expect(world.sent).toEqual(['written offline']), 5000)
})
test('a chat the account no longer lists goes though the disk would not read the chats at the start', async () => {
  await signedIn('ana')
  await chats.start(null)
  Object.assign(world, { listed: false, unread: 'chats' })
  await signedIn('ana')
  world.unread = ''
  await vi.waitFor(() => expect(world.files.get('ana')?.chats.size).toBe(0), 5000)
  expect(chats.list).toEqual([])
})
test('nothing done on a page of one account enters the outbox of another (lxorb/orden-issues#2512)', async () => {
  await signedIn('bo')
  await expect(chats.post(CHAT, { body: 'Lea’s', account: 'lea' })).rejects.toThrow('another account')
  const done = await Promise.all([
    chats.write(CHAT, { kind: 'post', body: 'Lea’s', sendAt: Date.now() + 3_600_000 }, 'lea'),
    chats.write(CHAT, { kind: 'edit', target: 'm1', body: 'Lea’s' }, 'lea'),
    chats.write(CHAT, { kind: 'delete', target: 'm1' }, 'lea'),
  ])
  expect(done).toEqual([false, false, false])
  expect([...(world.files.get('bo')?.outbox.keys() ?? [])]).toEqual([])
})
describe('words written as one account (lxorb/orden-issues#2175)', () => {
  test('and answered from outside while another is in join the draft that account had begun there, once, a thread’s or the chat’s (lxorb/orden-issues#2194)', async () => {
    await signedIn('eve')
    chats.drafts.keep(CHAT, 'half a thought')
    await chats.forget()
    await signedIn('bo')
    for (const parent of [undefined, undefined, 'm0'])
      expect(
        await chats.answer(CHAT, { body: 'Yes', account: 'eve', message: 'p1', ...(parent ? { parent } : {}) }),
      ).toBe(true)
    writeOwed()
    const text = (key: string) => world.files.get('eve')?.drafts.get(key)?.text
    await vi.waitFor(() => expect([text(CHAT), text(`${CHAT}/m0`)]).toEqual(['half a thought\n\nYes', 'Yes']))
    await chats.reconnected()
    expect([world.sent, [...(world.files.get('bo')?.outbox.keys() ?? [])]]).toEqual([[], []])
  })
  test('and answered twice from one notification are one message, that waits in the outbox as any other; signed out they are not taken (lxorb/orden-issues#2983)', async () => {
    const reply = { body: 'On it', account: 'fay', message: 'p1' }
    await signedIn('fay')
    world.online = false
    expect([await chats.answer(CHAT, reply), await chats.answer(CHAT, reply)]).toEqual([true, true])
    expect([...(world.files.get('fay')?.outbox.keys() ?? [])]).toEqual(['p1'])
    await chats.forget()
    expect(await chats.answer(CHAT, { ...reply, account: null })).toBe(false)
  })
  test('are not taken back by Unsend as another account that signed in while it read them (lxorb/orden-issues#2194)', async () => {
    await signedIn('dee')
    const words = {
      id: 'm1',
      seq: 1,
      at: Date.now(),
      author: 'user:dee',
      body: 'Dee’s',
      alsoToChat: false,
      files: [],
      mentions: [],
      reactions: {},
      pinned: false,
      history: [],
      deleted: false,
      replies: 0,
    }
    world.window = [{ json: JSON.stringify(words), upto: 1, marks: null }]
    world.reading = true
    const unsending = chats.unsend(CHAT)
    await vi.waitFor(() => expect(world.read).toHaveLength(1))
    await chats.forget()
    await signedIn('bo')
    for (const go of world.read.splice(0)) go()
    await unsending
    await chats.reconnected()
    expect([world.sent, [...(world.files.get('bo')?.outbox.keys() ?? [])]]).toEqual([[], []])
  })
  test('and taken back go to the draft in the one write that ends their message, as last changed, in the chat or the thread (lxorb/orden-issues#3053)', async () => {
    await signedIn('gus')
    world.online = false
    const said = await post('said')
    await post('replied', { parent: 'm0' })
    await chats.write(CHAT, { kind: 'edit', target: said, body: 'said better' }, chats.accountId)
    chats.drafts.keep(CHAT, 'typed since')
    world.wrote = []
    await chats.unsend(CHAT)
    const text = (key: string) => world.files.get('gus')?.drafts.get(key)?.text
    expect(world.wrote[0]).toEqual(['unqueue', 'unqueue', 'queue', 'draft'])
    expect(text(CHAT)).toBe('typed since\n\nsaid better')
    await chats.unsend(CHAT, 'm0')
    expect(text(`${CHAT}/m0`)).toBe('replied')
  })
  test('sent from anywhere but the composer leave the draft that account has begun (lxorb/orden-issues#2194)', async () => {
    await signedIn('ivy')
    chats.drafts.keep(CHAT, 'unfinished essay')
    await post('Forwarded')
    await post('in the thread', { parent: 'm0' })
    await vi.waitFor(() => expect(world.sent).toEqual(['Forwarded', 'in the thread']))
    expect(chats.drafts.of(CHAT)).toBe('unfinished essay')
    await chats.forget()
    expect(world.files.get('ivy')?.drafts.get(CHAT)?.text).toBe('unfinished essay')
  })
  test('are read back from the phone with the files they took, which its table has no column for (lxorb/orden-issues#2546)', async () => {
    const { nativeCache } = await import('./native-cache')
    const event = { kind: 'post', id: 'e1', message: 'm1', body: 'Look' } as const
    const row = { id: 'e1', chat: CHAT, event, madeAt: 1, tries: 0, refused: null, holds: ['f1', 'f2'] }
    await nativeCache('ana').write([{ t: 'queue', row }])
    expect(await nativeCache('ana').outbox()).toEqual([row])
    expect(world.files.get('ana')?.outbox.get('e1')).not.toHaveProperty('holds')
  })
  test('a chat is read back from the phone with the blocks it was copied under, and one an older app copied with those that app knew (lxorb/orden-issues#2784)', async () => {
    const { nativeCache } = await import('./native-cache')
    const cache = nativeCache('ana')
    const held = { id: CHAT, space: 'space', seq: 3, older: null, complete: true, row: null }
    await cache.write([{ t: 'chat', chat: { ...held, under: ['user:ben'] } }])
    expect(await cache.chats([])).toEqual([{ ...held, under: ['user:ben'] }])
    world.files.get('ana')?.chats.set(CHAT, { ...held, read_seq: 2, complete: 1, row: 'null' })
    expect(await cache.chats(['user:cem'])).toEqual([{ ...held, under: ['user:cem'] }])
  })
  test('are kept only for an account this run has held, never opening a store for an unknown one (lxorb/orden-issues#2198)', async () => {
    await signedIn('bo')
    const forged = { body: 'forged', account: 'stranger', message: 'p1' }
    expect(await chats.answer(`c_8${'1'.repeat(31)}`, forged)).toBe(false)
    await chats.reconnected()
    expect([world.files.has('stranger'), world.sent]).toEqual([false, []])
  })
})
