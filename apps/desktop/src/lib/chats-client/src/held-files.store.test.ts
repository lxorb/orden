import 'fake-indexeddb/auto'
import type { Event } from '@orden/chats'
import { fileNameOf } from '@orden/chats/file-name'
import { beforeEach, expect, test, vi } from 'vitest'

const CHAT = `c_${'1'.repeat(32)}`
const server = vi.hoisted((): { takes: boolean | null; up: string[]; sent: Event[] } => ({
  takes: true,
  up: [],
  sent: [],
}))
vi.mock('./http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./http')>()),
  membersOf: () => Promise.resolve([]),
  putBlob: (hash: string) => {
    if (server.takes) server.up.push(hash)
    return Promise.resolve(server.takes)
  },
  sendEvents: (_chat: string, events: Event[]) => {
    server.sent.push(...events)
    return Promise.resolve({ results: events.map((one, at) => ({ id: one.id, seq: at + 1, at: 1 })) })
  },
}))
async function begun() {
  vi.resetModules()
  const [{ chats }, { heldFiles }, { account }] = await Promise.all([
    import('./store.svelte'),
    import('./held-files.svelte'),
    import('../../accounts/src/account.svelte'),
  ])
  account.user = { id: 'ana' } as typeof account.user
  await chats.start('ana')
  return { chats, heldFiles }
}
const hash = (one: string) => one.repeat(64)
const photo = (draft: string, message: string | null = null) => ({
  who: 'ana',
  draft,
  message,
  ref: { hash: hash('a'), name: fileNameOf('photo.webp'), size: 5, type: 'image/webp', preview: hash('b') },
  blob: new Blob(['photo']),
  preview: new Blob(['small']),
})
beforeEach(() => {
  Object.assign(server, { takes: true, up: [], sent: [] })
})
test('a message never goes without its files: they wait with it, and all go once they can', async () => {
  const { chats, heldFiles } = await begun()
  heldFiles.add(photo(CHAT))
  server.takes = null
  const files = heldFiles.send('ana', CHAT, 'm1')
  await chats.post(CHAT, { body: 'Look', message: 'm1', files })
  await chats.post(CHAT, { body: 'Words alone' })
  void chats.reconnected()
  await vi.waitFor(() => expect(server.sent.map((one) => 'body' in one && one.body)).toEqual(['Words alone']))
  server.takes = false
  void chats.reconnected()
  const view = chats.open(CHAT)
  const refused = () => view.pending.map((one) => [one.body, one.refused])
  await vi.waitFor(() => expect(refused()).toContainEqual(['Look', 'large']), 5000)
  expect(await chats.fileBlob(CHAT, hash('a'))).not.toBeNull()
  server.takes = true
  await chats.retry(CHAT, 'm1')
  await vi.waitFor(() => expect(server.sent.at(-1)).toMatchObject({ message: 'm1', files }))
  expect(server.up).toEqual([hash('a'), hash('b')])
})
test('words and files of a draft are there after the page closed and after a sign-out, until the account is gone', async () => {
  const drafts = async () => {
    const { chats, heldFiles } = await begun()
    return ['d1', 'd2'].map((draft) => [chats.draft(draft), heldFiles.ofDraft('ana', draft).length])
  }
  const first = await begun()
  first.heldFiles.add(photo('d1'))
  first.heldFiles.add(photo('d2', 'm2'))
  first.chats.keepDraft('d1', 'Half a thought')
  const kept = [
    ['Half a thought', 1],
    ['', 1],
  ]
  await vi.waitFor(async () => expect(await drafts()).toEqual(kept), 5000)
  await (await begun()).chats.forget()
  expect(await drafts()).toEqual(kept)
  await (await begun()).chats.forget(true)
  const gone = [
    ['', 0],
    ['', 0],
  ]
  await vi.waitFor(async () => expect(await drafts()).toEqual(gone))
})
