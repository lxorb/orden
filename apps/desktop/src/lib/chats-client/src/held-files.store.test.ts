import 'fake-indexeddb/auto'
import type { Event } from '@orden/chats'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'

const CHAT = `c_${'1'.repeat(32)}`
const server = vi.hoisted((): { blobs: number; up: string[]; sent: Event[]; loses: boolean } => ({
  blobs: 200,
  up: [],
  sent: [],
  loses: false,
}))
vi.mock('../../accounts/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/api')>()),
  request: (path: string, { body }: { body?: { events?: Event[]; hashes?: string[] } }) => {
    if (path.endsWith('/members')) return Promise.resolve({ members: [] })
    if (body?.hashes) return Promise.resolve({ kept: body.hashes.filter((one) => server.up.includes(one)) })
    if (!body?.events) return Promise.reject(new TypeError('Failed to fetch'))
    server.sent.push(...body.events)
    const seqOf = (one: Event, at: number) => (one.kind === 'schedule' ? 0 : at + 1)
    if (!server.loses)
      return Promise.resolve({ results: body.events.map((one, at) => ({ id: one.id, seq: seqOf(one, at), at: 1 })) })
    Object.assign(server, { loses: false, up: [] })
    return Promise.resolve({ results: body.events.map((one) => ({ id: one.id, refused: 'invalid' })) })
  },
}))
vi.stubGlobal('fetch', (url: string) => {
  if (server.blobs === 200) server.up.push(url.split('/').at(-1) ?? '')
  return Promise.resolve(new Response(null, { status: server.blobs }))
})
async function begun() {
  vi.resetModules()
  const { chatFiles, chatStore } = await import('./api')
  const { account } = await import('../../accounts/src/api')
  account.token = 'token'
  account.user = { id: 'ana', email: 'ana@example.com', name: null }
  const [{ chats }, { Attachments, hold }] = await Promise.all([chatStore(), chatFiles()])
  await chats.start('ana')
  await vi.dynamicImportSettled()
  const photo = (draft: string, words = 'photo') =>
    hold([{ blob: new Blob([words]), preview: new Blob(['small']), name: 'photo.webp', type: 'image/webp' }], {
      who: 'ana',
      draft,
    }).then(([one]) => one?.ref)
  const deleted = async () => {
    await account.restore()
    await account.signOut('deleted')
    await chats.forget(true)
  }
  return { chats, photo, deleted, held: (draft: string) => new Attachments('ana', () => draft) }
}
const pageOf = async (chat: string) => new (await import('./view/chat.svelte')).ChatPage(chat)
beforeEach(() => {
  Object.assign(server, { blobs: 200, up: [], sent: [] })
})
test('a message never goes without its files: they wait with it, through a sign-out too, all go once they can, and the same file in the draft stays there', async () => {
  const { chats, photo, held } = await begun()
  const ref = await photo(CHAT)
  if (!ref) throw new Error('the photo was not held')
  server.blobs = 503
  const { files } = held(CHAT)
  expect(files.map((one) => one.ref)).toEqual([ref])
  const message = await chats.post(CHAT, { body: 'Look', files, account: 'ana' })
  await photo(CHAT)
  await chats.forget()
  await chats.start('ana')
  expect(held(CHAT).list).toHaveLength(1)
  await chats.post(CHAT, { body: 'Words alone', account: 'ana' })
  void chats.reconnected()
  await vi.waitFor(() => expect(server.sent.map((one) => 'body' in one && one.body)).toEqual(['Words alone']))
  server.blobs = 413
  void chats.reconnected()
  const view = chats.open(CHAT)
  const refused = () => view.pending.map((one) => [one.body, one.refused])
  await vi.waitFor(() => expect(refused()).toContainEqual(['Look', 'large']), 5000)
  expect(await chats.files.blob(CHAT, ref.hash)).not.toBeNull()
  server.blobs = 200
  await chats.retry(CHAT, message)
  await vi.waitFor(() => expect(server.sent.at(-1)).toMatchObject({ message, files: [ref] }))
  expect(server.up).toEqual([ref.hash, ref.preview])
  expect(held(CHAT).list).toHaveLength(1)
})
test.each([
  ['files', 'chat-file', `c_${'3'.repeat(32)}`],
  ['words', 'chat', `c_${'4'.repeat(32)}`],
])(
  'a waiting message whose %s the device would not read at the start goes once it is read, whole, and no draft shows its files meanwhile (lxorb/orden-issues#3005)',
  async (_, kind, other) => {
    const { chats, photo, held } = await begun()
    const ref = await photo(other, 'other photo')
    server.blobs = 503
    const message = await chats.post(other, { body: 'Look', files: held(other).files, account: 'ana' })
    const sent = () => server.sent.filter((one) => one.kind === 'post' && one.message === message)
    await chats.forget()
    const bound = IDBKeyRange.bound.bind(IDBKeyRange)
    const unread = vi.spyOn(IDBKeyRange, 'bound').mockImplementation((from: string[], to) => {
      if (from[0] === kind) throw new Error('disk busy')
      return bound(from, to)
    })
    onTestFinished(() => unread.mockRestore())
    await chats.start('ana')
    await chats.reconnected()
    expect([sent(), held(other).list]).toEqual([[], []])
    unread.mockRestore()
    server.blobs = 200
    await vi.waitFor(() => expect(sent()).toMatchObject([{ files: [ref] }]), 5000)
    expect(server.up).toContain(ref?.hash)
  },
)
test('a scheduled message takes the files of its draft, and changing it later leaves the same file in the draft alone', async () => {
  const { chats, photo, held } = await begun()
  const other = `c_${'2'.repeat(32)}`
  const page = await pageOf(other)
  const placed = async (many: number) => {
    const posts = () => server.sent.flatMap((one) => (one.kind === 'schedule' ? [one.post] : []))
    await vi.waitFor(() => expect(posts()).toHaveLength(many))
    const last = posts().at(-1)
    if (!last) throw new Error('nothing was scheduled')
    await vi.waitFor(() => expect(chats.owes(last.message)).toBe(false))
    return last
  }
  const ref = await photo(other)
  const sendAt = Date.now() + 3_600_000
  await page.post('At nine', { sendAt, files: held(other).files })
  expect(held(other).list).toEqual([])
  const scheduled = await placed(1)
  await photo(other)
  await page.resend(scheduled, { body: 'At ten', sendAt })
  expect(held(other).list).toHaveLength(1)
  expect(await placed(2)).toMatchObject({ body: 'At ten', files: [ref] })
  expect(held(other).list).toHaveLength(1)
})
test('a scheduled message that went while it was being changed gets the new words as an edit', async () => {
  await begun()
  const page = await pageOf(CHAT)
  const post = { kind: 'post', id: 'e_1', message: 'm_1', body: 'At nine' } as const
  const held = { id: 'e_1', sendAt: 1, post }
  page.doing = { t: 'rewrite', held }
  await page.rewrite(held, 'At ten')
  expect(page.doing).toBeNull()
  await vi.waitFor(() =>
    expect(server.sent).toContainEqual(expect.objectContaining({ kind: 'edit', target: 'm_1', body: 'At ten' })),
  )
})
test('a message refused because the account let its files go sends them again when it is tried again', async () => {
  await (await begun()).chats.forget(true)
  const { chats, photo, held } = await begun()
  const ref = await photo(CHAT)
  if (!ref) throw new Error('the photo was not held')
  server.loses = true
  const message = await chats.post(CHAT, { body: 'Look', files: held(CHAT).files, account: 'ana' })
  const view = chats.open(CHAT)
  await vi.waitFor(() => expect(view.pending.map((one) => one.refused)).toEqual(['invalid']))
  expect(server.up).toEqual([])
  await chats.retry(CHAT, message)
  const tries = () => server.sent.filter((one) => 'message' in one && one.message === message)
  await vi.waitFor(() => expect(tries()).toHaveLength(2))
  expect(server.up).toEqual([ref.hash, ref.preview])
})
test('a WebP that moves goes as it is, without where it was taken', async () => {
  const { held } = await begun()
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 4, height: 3, close: () => undefined }))
  const chunk = (name: string, data: string) => `${name}${String.fromCharCode(data.length)}\0\0\0${data}`
  const webp = (flags: string, place = '') => {
    const frames = `${chunk('VP8X', `${flags}\0\0\0\x03\0\0\x02\0\0`)}${chunk('ANIM', 'ab')}${chunk('ANMF', 'cd')}`
    return new File([chunk('RIFF', `WEBP${frames}${place}`)], 'wave.webp', { type: 'image/webp' })
  }
  const draft = held('moving')
  await draft.add([webp('\x0a', chunk('EXIF', '47N'))])
  const { sha256 } = await import('../../platform/src/api')
  const hash = await sha256(await webp('\x02').arrayBuffer())
  const moving = { hash, name: 'wave.webp', size: 50, type: 'image/webp' }
  expect(draft.files.map((one) => one.ref)).toEqual([{ ...moving, width: 4, height: 3 }])
  vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('cannot be decoded')))
  const unread = held('unread')
  const scan = new File(['II*'], 'scan.tiff', { type: 'image/tiff' })
  const cut = new File(['\x89PNG\r\n\x1a\n'], 'cut.png', { type: 'image/png' })
  await unread.add([webp('\x0a', chunk('EXIF', '47N')), scan, cut])
  const asFile = { name: 'scan.tiff', size: 3, type: 'image/tiff' }
  expect(unread.files.map((one) => one.ref)).toMatchObject([moving, asFile])
  expect(unread.list.map((one) => [one.name, one.failed])).toContainEqual(['cut.png', true])
})
test('a page that dies once its message was sent finds the message waiting with its file, never the file back in the draft', async () => {
  const other = `c_${'3'.repeat(32)}`
  const { chats, photo, held } = await begun()
  await photo(other)
  const { owed } = await import('../../held-database/src/api')
  const rows = await owed<{ draft: string }>('chat-file').of('ana')
  const file = rows.find((one) => one.value.draft === other)?.at
  const gone = Reflect.get(IDBObjectStore.prototype, 'delete') as (key: unknown) => IDBRequest<undefined>
  const dying = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, key) {
    const asked = gone.call(this, key)
    if (key !== file) return asked
    this.transaction.onabort = null
    this.transaction.abort()
    return asked
  })
  const died = vi.waitFor(() => expect(dying).toHaveBeenCalledWith(file))
  const sending = (one: Event) => one.kind === 'schedule' && one.post.body === 'Look again'
  const sendAt = Date.now() + 3_600_000
  await chats.post(other, { body: 'Look again', files: held(other).files, account: 'ana', sendAt })
  await died
  dying.mockRestore()
  const next = await begun()
  expect(next.held(other).list).toEqual([])
  await vi.waitFor(() => expect(new Set(server.sent.filter(sending).map((one) => one.id)).size).toBe(1))
  await vi.waitFor(() => expect(server.sent.filter(sending)).toHaveLength(2))
  await vi.waitFor(async () => expect((await begun()).chats.open(other).pending).toEqual([]))
  expect((await begun()).held(other).list).toEqual([])
})
test('a file taken out of the draft in a window that does not know it was sent stays with its message', async () => {
  const other = `c_${'4'.repeat(32)}`
  const sender = await begun()
  const ref = await sender.photo(other, 'another photo')
  const window = await begun()
  const [shown] = window.held(other).files
  server.blobs = 503
  await sender.chats.post(other, { body: 'Yours', files: sender.held(other).files, account: 'ana' })
  window.held(other).remove(shown?.id ?? '')
  await sender.chats.forget()
  await window.chats.forget()
  server.blobs = 200
  await begun()
  await vi.waitFor(() => expect(server.up).toContain(ref?.hash), 4000)
  await vi.waitFor(() => expect(server.sent.map((one) => 'body' in one && one.body)).toContain('Yours'), 4000)
})
test('a file this device has no room for never becomes a file of the draft, and says that it failed', async () => {
  const { held } = await begun()
  const refusing = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore) {
    this.transaction.abort()
    return {} as IDBRequest<IDBValidKey>
  })
  const draft = held('d0')
  expect(await draft.add([new File(['words'], 'notes.txt', { type: 'text/plain' })])).toBe(false)
  refusing.mockRestore()
  expect([draft.files, draft.ready, draft.list.map((one) => one.failed)]).toEqual([[], false, [true]])
})
test('words and files of a draft are there after the page closed and after a sign-out, until the account is gone', async () => {
  const drafts = async () => {
    const { chats, held } = await begun()
    return ['d1', 'd2'].map((draft) => [chats.drafts.of(draft), held(draft).list.length])
  }
  const first = await begun()
  await first.photo('d1')
  await first.photo('d2')
  first.chats.drafts.keep('d1', 'Half a thought')
  const kept = [
    ['Half a thought', 1],
    ['', 1],
  ]
  await vi.waitFor(async () => expect(await drafts()).toEqual(kept), 5000)
  await (await begun()).chats.forget()
  expect(await drafts()).toEqual(kept)
  await (await begun()).deleted()
  const gone = [
    ['', 0],
    ['', 0],
  ]
  await vi.waitFor(async () => expect(await drafts()).toEqual(gone))
})
test('a voice message the page died with is a file of its draft at the next start, once, and one still running is left alone', async () => {
  const speaking = async (draft: string) => {
    const { providePort } = await import('@orden/contracts')
    const { recordVoice } = await import('./voice')
    let hand: (bytes: ArrayBuffer, extension: string) => void = () => undefined
    providePort('voice', {
      record: (piece) => ((hand = piece), Promise.resolve({ stop: () => Promise.resolve() })),
      wordsIn: () => Promise.resolve(''),
    })
    const voice = await recordVoice({ who: 'ana', draft }, () => undefined)
    for (const said of ['one ', 'two ']) hand(new TextEncoder().encode(said).buffer, 'webm')
    return voice
  }
  const found = async (draft: string) => {
    const { chats, held } = await begun()
    const [file] = held(draft).files
    return [held(draft).list.length, file && (await (await chats.files.blob(CHAT, file.ref.hash))?.text())]
  }
  await begun()
  const running = await speaking('d3')
  expect(await found('d3')).toEqual([0, undefined])
  await running.drop()
  const locks = vi.spyOn(navigator, 'locks', 'get').mockReturnValue(undefined as never)
  await speaking('d4')
  await vi.waitFor(async () => expect(await found('d4')).toEqual([1, 'one two ']), 5000)
  locks.mockRestore()
  expect(await found('d4')).toEqual([1, 'one two '])
  expect(await found('d3')).toEqual([0, undefined])
})
test('shares an earlier version left on the phone go out once with their files, each as its own account, and stay where they were when they cannot be read', async () => {
  const { takeOldShares } = await import('./api')
  const held = async () => (await indexedDB.databases()).some((one) => one.name === 'orden-chat-shares')
  const file = { name: 'a.txt', type: 'text/plain', bytes: new Uint8Array([1]) }
  const share = (at: number, account: string, files: unknown) => ({
    id: `01JZ000000000000000000000${String(at)}`,
    account,
    chat: CHAT,
    body: account,
    files,
  })
  const left = async (...shares: object[]) => {
    const opening = indexedDB.open('orden-chat-shares', 1)
    opening.onupgradeneeded = () => {
      const parcels = opening.result.createObjectStore('parcels', { keyPath: 'id' })
      for (const one of shares) parcels.add(one)
    }
    await new Promise((done) => (opening.onsuccess = done))
    opening.result.close()
  }
  await takeOldShares()
  expect(await held()).toBe(false)
  await left(share(1, 'ana', [file]), share(2, 'bo', null))
  await takeOldShares()
  expect(await held()).toBe(true)
  indexedDB.deleteDatabase('orden-chat-shares')
  await left(share(1, 'ana', [file]), share(2, 'bo', []))
  await takeOldShares()
  await vi.waitFor(async () => expect(await held()).toBe(false))
  await begun()
  await vi.waitFor(() => expect(server.sent).toHaveLength(1))
  expect(server.sent).toMatchObject([{ body: 'ana', files: [{ name: 'a.txt', size: 1 }] }])
  expect(server.up).toHaveLength(1)
})
