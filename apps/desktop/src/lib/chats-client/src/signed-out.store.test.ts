import { beforeEach, describe, expect, test, vi } from 'vitest'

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
  files: new Map<string, File>(),
}))
vi.mock('../../accounts/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/api')>()),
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
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isNative: true,
  invoke: (command: string, asked: { account: string; asks?: Row[]; changes?: Row[] }) => {
    if (command === 'chat_store_forget') world.files.delete(asked.account)
    const file = world.files.get(asked.account) ?? {
      chats: new Map<string, Row>(),
      outbox: new Map<string, Row>(),
      drafts: new Map<string, Row>(),
    }
    if (command === 'chat_store_read') {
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
    world.files.set(asked.account, file)
    for (const { t, ...change } of asked.changes ?? []) {
      const id = String(change.id)
      const chat = String(change.chat)
      if (t === 'chat') file.chats.set(id, { ...change, read_seq: change.readSeq, complete: change.complete ? 1 : 0 })
      if (t === 'queue') file.outbox.set(id, { ...change, made_at: change.madeAt })
      if (t === 'unqueue') file.outbox.delete(id)
      const waiting = file.outbox.get(id)
      if (t === 'mark' && waiting) file.outbox.set(id, { ...waiting, tries: change.tries, refused: change.refused })
      if (t === 'draft') file.drafts.set(chat, change)
      if (t === 'undraft' || t === 'forget') file.drafts.delete(chat)
      if (t === 'forget') file.chats.delete(chat)
    }
    return Promise.resolve()
  },
}))
const { chats } = await (await import('./api')).chatStore()
const { account } = await import('../../accounts/src/api')
async function signedIn(id: string) {
  account.token = `token-${id}`
  account.user = { id, email: `${id}@example.com`, name: null }
  await chats.start(id)
}
async function wroteOffline() {
  await signedIn('ana')
  world.online = false
  await chats.post(CHAT, { body: 'written offline' })
  chats.keepDraft(CHAT, 'half a thought')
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
  })
  world.files = new Map()
})
describe('signing out (lxorb/orden-issues#2158)', () => {
  test('forgets the chats it was shown but keeps what the reader wrote and has not sent, which the same account sends when it signs in again', async () => {
    await wroteOffline()
    await chats.forget()
    expect([...(world.files.get('ana')?.chats.keys() ?? [])]).toEqual([])
    world.online = true
    await signedIn('bo')
    await chats.reconnected()
    expect(world.sent).toEqual([])
    await chats.forget()
    await signedIn('ana')
    await vi.waitFor(() => expect(world.sent).toEqual(['written offline']))
    expect(chats.draft(CHAT)).toBe('half a thought')
  })
  test('with nothing waiting to be sent, leaves no chat store of the account behind', async () => {
    await signedIn('ana')
    expect(world.files.has('ana')).toBe(true)
    await chats.forget()
    expect(world.files.has('ana')).toBe(false)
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
  test('of an account that is deleted, leaves nothing of it behind, though the answer to a post comes after', async () => {
    await (await import('./api')).wakeChats()
    await signedIn('ana')
    Object.assign(world, { holding: true, refused: true })
    await chats.post(CHAT, { body: 'on its way' })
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
    const message = await chats.post(CHAT, { body: 'not allowed yet' })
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
  test('keeps the words that waited in it, which can be sent again once it is listed again', async () => {
    await signedIn('ana')
    world.posting = false
    const message = await chats.post(CHAT, { body: 'written while away' })
    world.listed = false
    await chats.reconnected()
    await chats.reconnected()
    expect([...(world.files.get('ana')?.outbox.values() ?? [])].map((one) => one.refused)).toEqual(['gone'])
    Object.assign(world, { listed: true, posting: true })
    await chats.reconnected()
    await chats.retry(CHAT, message)
    await vi.waitFor(() => expect(world.sent).toEqual(['written while away']))
  })
})
describe('words written as one account (lxorb/orden-issues#2175)', () => {
  const sends = [
    ['a share left for it', (chat: string, as: string) => chats.post(chat, { body: 'Cy’s', account: as, kept: true })],
    ['a reply from its notification', (chat: string, as: string) => chats.post(chat, { body: 'Cy’s', account: as })],
    ['the composer', (chat: string) => chats.post(chat, { body: 'Cy’s' })],
    ['a scheduled post', (chat: string) => chats.schedule(chat, { body: 'Cy’s' }, Date.now() + 3_600_000)],
  ] as const
  test.each(sends)(
    'are never sent as another that signed in while they were on their way to the outbox, and kept as its draft when typed here (%s)',
    async (typed, write) => {
      for (const [at, leaving] of (['signed out', 'deleted'] as const).entries()) {
        const as = `cy-${String(sends.findIndex((one) => one[0] === typed))}-${String(at)}`
        await signedIn(as)
        world.asking = true
        const chat = `c_${String(at + 2)}${'1'.repeat(31)}`
        const posting = write(chat, as)
        await vi.waitFor(() => expect(world.asked).toHaveLength(1))
        await chats.forget(leaving === 'deleted')
        await signedIn('bo')
        world.asking = false
        for (const go of world.asked.splice(0)) go()
        await expect(posting, leaving).rejects.toThrow('written as another account')
        await chats.reconnected()
        expect([leaving, world.sent, [...(world.files.get('bo')?.outbox.keys() ?? [])]]).toEqual([leaving, [], []])
        const kept = world.files.get(as)?.drafts.get(chat)?.text ?? null
        expect([leaving, kept]).toEqual([
          leaving,
          leaving === 'deleted' || typed === 'a share left for it' ? null : 'Cy’s',
        ])
        await chats.forget()
      }
    },
  )
  test('kept as a draft join what that account had begun in the chat, and are written once (lxorb/orden-issues#2194)', async () => {
    await signedIn('eve')
    chats.keepDraft(CHAT, 'half a thought')
    await vi.waitFor(() => expect(world.files.get('eve')?.drafts.get(CHAT)?.text).toBe('half a thought'))
    for (let round = 0; round < 2; round++) {
      world.asking = true
      const posting = chats.post(CHAT, { body: 'Forwarded' })
      await vi.waitFor(() => expect(world.asked).toHaveLength(1))
      await chats.forget()
      await signedIn('bo')
      world.asking = false
      for (const go of world.asked.splice(0)) go()
      await expect(posting).rejects.toThrow('written as another account')
      await chats.forget()
      await signedIn('eve')
    }
    expect(world.files.get('eve')?.drafts.get(CHAT)?.text).toBe('half a thought\n\nForwarded')
  })
  test('kept as a draft go to the composer they were typed in, a thread’s or the chat’s (lxorb/orden-issues#2194)', async () => {
    await signedIn('gil')
    chats.keepDraft(CHAT, 'unfinished essay')
    await vi.waitFor(() => expect(world.files.get('gil')?.drafts.get(CHAT)?.text).toBe('unfinished essay'))
    world.asking = true
    const posting = chats.post(CHAT, { body: 'a reply in the thread', parent: 'm0' })
    await vi.waitFor(() => expect(world.asked).toHaveLength(1))
    await chats.forget()
    await signedIn('bo')
    world.asking = false
    for (const go of world.asked.splice(0)) go()
    await expect(posting).rejects.toThrow('written as another account')
    const drafts = world.files.get('gil')?.drafts
    expect([drafts?.get(CHAT)?.text, drafts?.get(`${CHAT}/m0`)?.text]).toEqual([
      'unfinished essay',
      'a reply in the thread',
    ])
  })
  test('typed as one account and kept late go to that account, never to the one signed in since (lxorb/orden-issues#2194)', async () => {
    await signedIn('fay')
    await chats.forget()
    await signedIn('bo')
    chats.keepDraft(CHAT, 'typed by Fay', { as: 'fay', emptied: false })
    await vi.waitFor(() => expect(world.files.get('fay')?.drafts.get(CHAT)?.text).toBe('typed by Fay'))
    expect(world.files.get('bo')?.drafts.get(CHAT)).toBeUndefined()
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
    expect(await unsending).toBeNull()
    await chats.reconnected()
    expect([world.sent, [...(world.files.get('bo')?.outbox.keys() ?? [])]]).toEqual([[], []])
  })
  test('sent from anywhere but the composer leave the draft that account has begun (lxorb/orden-issues#2194)', async () => {
    await signedIn('ivy')
    chats.keepDraft(CHAT, 'unfinished essay')
    await chats.post(CHAT, { body: 'Forwarded' })
    await chats.post(CHAT, { body: 'in the thread', parent: 'm0' })
    await chats.post(CHAT, { body: 'from a notification', account: 'ivy' })
    await vi.waitFor(() => expect(world.sent).toEqual(['Forwarded', 'in the thread', 'from a notification']))
    expect([chats.draft(CHAT), world.files.get('ivy')?.drafts.get(CHAT)?.text]).toEqual([
      'unfinished essay',
      'unfinished essay',
    ])
  })
  test('cleared late in another account’s composer leave that account’s draft as it was (lxorb/orden-issues#2194)', async () => {
    await signedIn('hal')
    chats.keepDraft(CHAT, 'half a thought')
    await vi.waitFor(() => expect(world.files.get('hal')?.drafts.get(CHAT)?.text).toBe('half a thought'))
    await chats.forget()
    await signedIn('bo')
    chats.keepDraft(CHAT, '', { as: 'hal', emptied: false })
    chats.keepDraft(`${CHAT}/m0`, 'a line', { as: 'hal', emptied: false })
    await vi.waitFor(() => expect(world.files.get('hal')?.drafts.get(`${CHAT}/m0`)?.text).toBe('a line'))
    expect(world.files.get('hal')?.drafts.get(CHAT)?.text).toBe('half a thought')
  })
  test('emptied by the person in another account’s composer are emptied there too (lxorb/orden-issues#2198)', async () => {
    await signedIn('kim')
    chats.keepDraft(CHAT, 'second thoughts')
    await vi.waitFor(() => expect(world.files.get('kim')?.drafts.get(CHAT)?.text).toBe('second thoughts'))
    await chats.forget()
    await signedIn('bo')
    chats.keepDraft(CHAT, '', { as: 'kim', emptied: true })
    await vi.waitFor(() => expect(world.files.get('kim')?.drafts.has(CHAT)).toBe(false))
  })
  test('are kept only for an account this run has held, never opening a store for an unknown one (lxorb/orden-issues#2198)', async () => {
    await signedIn('bo')
    chats.keepDraft(CHAT, 'not mine to keep', { as: 'stranger', emptied: false })
    chats.keepDraft(CHAT, '', { as: 'stranger', emptied: true })
    expect(await chats.answer(`c_8${'1'.repeat(31)}`, { body: 'forged', account: 'stranger' })).toBe(false)
    await chats.reconnected()
    expect([world.files.has('stranger'), world.sent]).toEqual([false, []])
  })
  test('answered as sent or not, another account signed in meaning not (lxorb/orden-issues#2198)', async () => {
    await signedIn('jo')
    expect(await chats.answer(CHAT, { body: 'here', account: 'jo' })).toBe(true)
    world.asking = true
    const answering = chats.answer(`c_9${'1'.repeat(31)}`, { body: 'away', account: 'jo' })
    await vi.waitFor(() => expect(world.asked).toHaveLength(1))
    await chats.forget()
    await signedIn('bo')
    world.asking = false
    for (const go of world.asked.splice(0)) go()
    expect(await answering).toBe(false)
  })
  test('are sent as that account while it is the one here', async () => {
    await signedIn('ana')
    await chats.post(CHAT, { body: 'Ana’s', account: 'ana' })
    await chats.post(CHAT, { body: 'Ana’s again' })
    await vi.waitFor(() => expect(world.sent).toEqual(['Ana’s', 'Ana’s again']))
  })
})
