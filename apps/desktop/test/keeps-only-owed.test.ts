import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'

await import('../src/lib/backend-ports')
const { invoke, mustRead } = await import('../src/lib/platform/src/api')
const { account } = await import('../src/lib/accounts/src/api')
const { keepOnlyOwed, owed: owedIn } = await import('../src/lib/held-database/src/api')
const { openTodoDisk } = await import('../src/lib/tasks-model/src/disk')
const { openTimeDisk } = await import('../src/lib/time/src/disk')
const { openSyncStore, put, scan } = await import('../src/lib/sync-client/src/api')
const { openIndex } = await import('../src/lib/sync-client/src/index-store')

const stamp = '2026-12-24T00:00:00.000Z:device'
const todo = (id: string, dirty: string[]) => ({ id, fields: { title: id }, stamps: { title: stamp }, dirty })
const entry = (id: string, own: null | undefined[]) => ({ kind: 'entry', id, value: { note: id }, seq: 1, own, at: 1 })
async function fills(owner: string | null) {
  const todos = await openTodoDisk(owner)
  await todos.put([todo('told', []), todo('owed', ['title'])], (_was, one) => one as never, 7)
  const time = await openTimeDisk(owner)
  const rows = [entry('told', null), entry('owed', [undefined])]
  await time.put(rows, (_was, one) => one, { since: 0, cursor: 7 })
  await time.keepMinutes([{ at: 60_000, active: 1, samples: 1 }] as never, 0)
  if (owner) {
    const index = await openIndex(owner)
    await index.put([{ id: 'note', space: 's', docSeq: 1, scan: {} as never }])
    index.close()
  }
  todos.close()
  time.close()
}
async function held() {
  const out: Record<string, unknown> = {}
  for (const { name = '' } of await indexedDB.databases()) {
    const db = await new Promise<IDBDatabase>((done) => {
      const asked = indexedDB.open(name)
      asked.onsuccess = () => done(asked.result)
    })
    for (const store of db.objectStoreNames) {
      const asked = db.transaction(store).objectStore(store).getAll()
      const rows = await new Promise<unknown[]>((done) => (asked.onsuccess = () => done(asked.result)))
      const said = rows.map((row) => {
        if (typeof row === 'string') return row
        const { id, at, path, notePath = path } = row as Record<string, unknown>
        return name.startsWith('orden-t') ? (id ?? at ?? row) : (notePath ?? id ?? row)
      })
      if (said.length && name !== 'orden-owed' && !/files|stats|meta/.test(name === 'orden' ? store : '')) {
        out[`${name}/${store}`] = said
      }
    }
    db.close()
  }
  return out
}
const FULL = { items: ['owed', 'told'], meta: [7, expect.any(String)], rows: ['owed', 'told'], minutes: [60_000] }
const all = (owner: string) => ({
  [`orden-todos${owner}/items`]: FULL.items,
  [`orden-todos${owner}/meta`]: FULL.meta,
  [`orden-time${owner}/rows`]: FULL.rows,
  [`orden-time${owner}/meta`]: FULL.meta,
  [`orden-time${owner}/minutes`]: FULL.minutes,
})
const owed = (owner: string) => ({
  [`orden-todos${owner}/items`]: ['owed'],
  [`orden-time${owner}/rows`]: ['owed'],
  [`orden-time${owner}/minutes`]: FULL.minutes,
})
const isIn = (account: string | null) => () => ({ account, owners: [account] })
const version = (path: string) => invoke('snapshot_note', { path, content: `words of ${path}` })
test('of an account that is not here only what it has not been told stays, and of a space that is not here nothing', async () => {
  for (const owner of [null, 'ann', 'ben']) await fills(owner)
  const PATHS = ['/Here/a.md', '/Gone/b.md', '/Binned/c.md', '/.orden/Scratchpad.md']
  for (const path of PATHS) {
    await invoke('write_note', { path, content: '# Heading', was: { fresh: path } })
    await version(path)
  }
  for (const root of ['/Here', '/Gone', '/Binned']) await invoke('scan_links', { root })
  const LOCKED = ['here', 'gone', 'moving'].map((id) => `/.orden-locked-history/${id}/d.md`)
  const named = { '/Here\nd.md\n1': '/.orden-locked-history/here', '/Gone\n\n2': '/.orden-locked-history/gone' }
  localStorage.setItem('orden:protected-buried-history', JSON.stringify(named))
  const versions = { '/.orden-locked-history/moving': '/Later/d.md' }
  localStorage.setItem('orden:protected-crossing', JSON.stringify({ 1: { root: '/Later', at: 'd.md', versions } }))
  for (const path of LOCKED) await version(path)
  await invoke('trash_item', { path: '/Binned', kind: 'space' })
  const seen = await mustRead('file_stamp', { path: '/Gone/b.md' })
  await invoke('trash_item', { path: '/Gone', kind: 'space', held: { 'b.md': seen?.modified ?? 0 } })
  const VERSIONS = [...PATHS, ...LOCKED]
  const scans = { 'orden-scans/notes': ['/Here/a.md'] }
  await keepOnlyOwed(isIn('ben'))
  const index = { 'orden-index:ben/notes': ['note'] }
  expect(await held()).toEqual({
    ...all(''),
    ...owed(':ann'),
    ...all(':ben'),
    ...index,
    'orden/snapshots': VERSIONS,
    ...scans,
  })
  await account.restore()
  const left = VERSIONS.filter((path) => !/gone/i.test(path))
  await vi.waitFor(async () =>
    expect(await held()).toEqual({ ...all(''), ...owed(':ann'), ...owed(':ben'), 'orden/snapshots': left, ...scans }),
  )
})
test('signing out lets go once every part of the app is done with the account', async () => {
  await account.restore()
  account.forgetWithSession(async () => {
    await new Promise((done) => setTimeout(done, 50))
    await fills('cara')
  })
  await account.signOut()
  await vi.waitFor(async () => expect(Object.keys(await held())).toContain('orden-todos:cara/items'))
  await vi.waitFor(async () => expect(await held()).toMatchObject(owed(':cara')))
  expect(Object.keys(await held())).not.toContain('orden-index:cara/notes')
})
test('who signs in while what an account left goes keeps all that was opened for the new session', async () => {
  await fills('dan')
  let here: string | null = null
  const listed = indexedDB.databases.bind(indexedDB)
  const open = vi.spyOn(indexedDB, 'databases').mockImplementation(async () => {
    const names = await listed()
    here = 'dan'
    return names
  })
  await keepOnlyOwed(() => isIn(here)())
  open.mockRestore()
  expect(await held()).toMatchObject({ ...all(':dan'), 'orden-index:dan/notes': ['note'] })
})
const person = (id: string) => ({ user: { id, email: `${id}@example.org`, name: id } }) as never
test('one account straight after another finds no name and no version of the one before, and nobody after them finds more', async () => {
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
  const kept = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null') as unknown
  const keep = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value))
  await account.arrive(account.question(), 'first', person('eve'))
  for (const path of ['/Here/a.md', '/Left/b.md']) await version(path)
  keep('orden:recent', ['/Left/b.md', '/Here/a.md'])
  keep('orden:outline-folds', { '/Left/b.md': ['Words'], tab: ['Words'] })
  const scrolled = ['0:view:/Left/b.canvas|div.a:0', '0:view:/Here/a.canvas|div.a:0', '0:settings:|div.a:0']
  keep(
    'orden:kept-scroll',
    scrolled.map((place) => [place, 9]),
  )
  keep('orden:palette-picks', { 'note:/Left/b.md': [1, 1], 'command:new': [1, 1] })
  keep('orden:first-screen', { path: '/Left/b.md', words: 'words' })
  keep('orden:spaces-deleted', [{ root: '/Left' }])
  keep('orden:space-ids', { who: 'eve', ids: ['s'] })
  keep('orden:site-icons', [{ site: 'example.org' }])
  await account.arrive(account.question(), 'second', person('fay'))
  await vi.waitFor(() => expect(kept('orden:left-behind')).toBeNull())
  const names = [
    'recent',
    'outline-folds',
    'kept-scroll',
    'palette-picks',
    'first-screen',
    'spaces-deleted',
    'space-ids',
    'site-icons',
  ]
  const now = () => names.map((name) => kept(`orden:${name}`))
  const scrolls = scrolled.slice(1).map((place) => [place, 9])
  const lists = [['/Here/a.md'], { tab: ['Words'] }, scrolls, { 'command:new': [1, 1] }, null, [], null]
  expect(now()).toEqual([...lists, [{ site: 'example.org' }]])
  const versions = (await held())['orden/snapshots']
  expect(versions).toContain('/Here/a.md')
  expect(versions).not.toContain('/Left/b.md')
  await account.signOut()
  await vi.waitFor(() => expect(now()).toEqual([...lists, null]))
})
test('the sync store of a sign-out that was cut short goes, unless it holds what was never sent or belongs to the guest here or the one who became this account', async () => {
  const [none, bytes] = [new Uint8Array(), new Uint8Array([1])]
  const doc = { epoch: 0, client_id: 1, confirmed: none, confirmed_sv: none }
  const told = put('docs', { ...doc, id: 'd', pending: null, pending_at: null })
  const left = {
    told,
    typed: put('docs', { ...doc, id: 'd', pending: bytes, pending_at: 1 }),
    moved: put('outbox', { op_id: 'o', space_id: 's', op: bytes, seen: 0, made_at: 1 }),
    apart: put('held', { id: 'd', remote: bytes, remote_sv: bytes, device: null, at: 1 }),
    removing: told,
    'guest:g': told,
    'guest:h': told,
    'guest:i': told,
  }
  const space = put('spaces', { space_id: 's', root: '/Here', cursor: 1, role: 'owner', store: null })
  for (const [who, row] of Object.entries(left)) {
    const store = await openSyncStore(who)
    await store.write([space, row])
    await store.close()
  }
  await owedIn('sync-act').owe('removing', 'k', {})
  const stay = async () => {
    const stays: string[] = []
    for (const who of Object.keys(left)) {
      const store = await openSyncStore(who)
      if ((await store.read([scan('spaces')]))[0].length) stays.push(who)
      await store.close()
    }
    return stays
  }
  const owes = ['typed', 'moved', 'apart', 'removing']
  await account.arrive(account.question(), 'guest', { guest: { id: 'g', name: 'Gus' } })
  localStorage.setItem('orden:left-record', JSON.stringify({ account: 'guest:g', mirrors: {}, from: 'guest:h' }))
  await account.restore()
  await vi.waitFor(async () => expect(await stay()).toEqual([...owes, 'guest:g', 'guest:h']))
  localStorage.removeItem('orden:left-record')
  await account.signOut()
  await vi.waitFor(async () => expect(await stay()).toEqual(owes))
})
test('what two guests are still owed stays with a version that takes the two for one guest', async () => {
  const rows = [
    put('spaces', { space_id: 's', root: '/Here', cursor: 1, role: 'owner', store: null }),
    put('outbox', { op_id: 'o', space_id: 's', op: new Uint8Array([1]), seen: 0, made_at: 1 }),
  ]
  const left = async () => {
    const now = await held()
    return ['guest:a', 'guest:b'].map((who) => [now[`orden-sync:${who}/spaces`], now[`orden-sync:${who}/outbox`]])
  }
  for (const who of ['guest:a', 'guest:b']) {
    const store = await openSyncStore(who)
    await store.write(rows)
    await store.close()
  }
  const before = await left()
  expect(before.flat()).not.toContain(undefined)
  await keepOnlyOwed(() => ({ account: 'u', owners: ['u', 'guest:a b'] }))
  expect(await left()).toEqual(before)
})
