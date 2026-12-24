import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'

function opened(name: string, version = 1) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, version)
    request.onupgradeneeded = () => request.result.createObjectStore('meta')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('not opened'))
  })
}
async function kept(name: string, key: string, value: string, version = 1) {
  const db = await opened(name, version)
  await new Promise<void>((resolve) => {
    const writing = db.transaction('meta', 'readwrite')
    writing.objectStore('meta').put(value, key)
    writing.oncomplete = () => resolve()
  })
  db.close()
}
async function names(): Promise<string[]> {
  return (await indexedDB.databases()).flatMap((one) => (one.name ? [one.name] : []))
}
function olderTab(channel: string, from = 0) {
  let heard = 0
  const line = new BroadcastChannel(channel)
  line.onmessage = (event: MessageEvent<{ kind?: string }>) => {
    if (event.data.kind !== 'hello') return
    heard += 1
    if (heard > from) line.postMessage({ kind: 'here', from: 'an-older-tab' })
  }
  return line
}
async function freshTab() {
  vi.resetModules()
  return await import('./carry-database')
}
test('a tab working in the older store with an older tab keeps it for tabs opened after that one closed', async () => {
  await kept('former-a', 'note', 'written before')
  const older = olderTab('former-a:windows')
  const first = await freshTab()
  expect(await first.databaseName('former-a', 'new-a', 'former-a')).toBe('former-a')
  older.close()
  const later = await freshTab()
  expect(await later.databaseName('former-a', 'new-a', 'former-a')).toBe('former-a')
  expect(await names()).toContain('former-a')
  expect(await names()).not.toContain('new-a')
})
test('an older tab heard only while carrying keeps its store: it is carried but not deleted', async () => {
  await kept('former-b', 'note', 'written before')
  const older = olderTab('former-b:windows', 1)
  const tab = await freshTab()
  expect(await tab.databaseName('former-b', 'new-b', 'former-b')).toBe('new-b')
  expect(await names()).toContain('former-b')
  expect(await names()).toContain('new-b')
  older.close()
})
test('with no other tab at all the older store is carried and deleted', async () => {
  await kept('former-c', 'note', 'written before')
  const tab = await freshTab()
  expect(await tab.databaseName('former-c', 'new-c', 'former-c')).toBe('new-c')
  expect(await names()).not.toContain('former-c')
  expect(await names()).toContain('new-c')
})
test('a store asked for twice at once is carried once', async () => {
  await kept('former-e2', 'note', 'written before')
  const tab = await freshTab()
  const removing = vi.spyOn(indexedDB, 'deleteDatabase')
  const asked = [tab.databaseName('former-e2', 'new-e2'), tab.databaseName('former-e2', 'new-e2')]
  expect(await Promise.all(asked)).toEqual(['new-e2', 'new-e2'])
  expect(removing).toHaveBeenCalledTimes(1)
  removing.mockRestore()
})
test('with no older store at all, no older tab is waited for', async () => {
  const older = olderTab('former-d:windows')
  const asking = vi.spyOn(BroadcastChannel.prototype, 'postMessage')
  const tab = await freshTab()
  expect(await tab.databaseName('former-d', 'new-d', 'former-d')).toBe('new-d')
  expect(asking).not.toHaveBeenCalled()
  asking.mockRestore()
  expect(await names()).not.toContain('former-d')
  older.close()
})
test('a tab left on the older store by a carry that did not finish keeps it, and the next tab or worker joins it there', async () => {
  await kept('former-e', 'note', 'written before', 2)
  const holding = await new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open('new-e', 1)
    request.onsuccess = () => resolve(request.result)
  })
  holding.onversionchange = () => undefined
  const first = await freshTab()
  expect(await first.databaseName('former-e', 'new-e', 'former-e')).toBe('former-e')
  holding.close()
  const later = await freshTab()
  expect(await later.databaseName('former-e', 'new-e', 'former-e')).toBe('former-e')
  expect(await names()).toContain('former-e')
})
test('a tab staying on one older store does not keep a new tab on another older store', async () => {
  await kept('former-g', 'note', 'written before', 2)
  const holding = await new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open('new-g', 1)
    request.onsuccess = () => resolve(request.result)
  })
  holding.onversionchange = () => undefined
  const first = await freshTab()
  expect(await first.databaseName('former-g', 'new-g', 'shared-g')).toBe('former-g')
  holding.close()
  await kept('former-h', 'note', 'written before')
  await kept('new-h', 'note', 'written before')
  const later = await freshTab()
  expect(await later.databaseName('former-h', 'new-h', 'shared-g')).toBe('new-h')
})
test('a tab that stayed on the older store stays there when it asks again, beside a tab that joined it', async () => {
  await kept('former-i', 'note', 'written before', 2)
  const holding = await new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open('new-i', 1)
    request.onsuccess = () => resolve(request.result)
  })
  holding.onversionchange = () => undefined
  const first = await freshTab()
  expect(await first.databaseName('former-i', 'new-i', 'former-i')).toBe('former-i')
  const joined = await freshTab()
  expect(await joined.databaseName('former-i', 'new-i', 'former-i')).toBe('former-i')
  holding.close()
  expect(await first.databaseName('former-i', 'new-i', 'former-i')).toBe('former-i')
})
test('an answer about some other older store does not send a tab past one staying on its own', async () => {
  await kept('former-j', 'note', 'written before', 2)
  const other = new BroadcastChannel('shared-j:windows')
  other.onmessage = (event: MessageEvent<{ kind?: string }>) => {
    if (event.data.kind === 'hello') other.postMessage({ kind: 'here', from: 'w', stays: ['x'] })
  }
  const holding = await new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open('new-j', 1)
    request.onsuccess = () => resolve(request.result)
  })
  holding.onversionchange = () => undefined
  const first = await freshTab()
  expect(await first.databaseName('former-j', 'new-j', 'shared-j')).toBe('former-j')
  holding.close()
  const later = await freshTab()
  expect(await later.databaseName('former-j', 'new-j', 'shared-j')).toBe('former-j')
  other.close()
})
