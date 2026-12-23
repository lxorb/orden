import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())

interface Node {
  name: string
  path: string
  is_dir: boolean
  children: Node[]
  unlisted?: boolean
}
const PLANS = `c_${'1'.repeat(32)}`
const disk = vi.hoisted(() => ({
  files: new Map<string, string>(),
  locked: new Set<string>(),
  unlisted: new Set<string>(),
  treeFails: false,
  answer: 204,
  ended: [] as string[],
}))
const pointer = (chat: string) => `${JSON.stringify({ v: 1, chat })}\n`
function tree(root: string, hidden: boolean): Node {
  const top: Node = { name: root, path: root, is_dir: true, children: [] }
  for (const path of disk.files.keys()) {
    if (!path.startsWith(`${root}/`)) continue
    const parts = path.slice(root.length + 1).split('/')
    if (!hidden && parts.some((one) => one.startsWith('.'))) continue
    let at = top
    for (const [index, name] of parts.entries()) {
      if (at.unlisted) break
      const here = `${root}/${parts.slice(0, index + 1).join('/')}`
      let next = at.children.find((one) => one.name === name)
      if (!next) {
        next = { name, path: here, is_dir: index < parts.length - 1, children: [] }
        if (disk.unlisted.has(here)) next.unlisted = true
        at.children.push(next)
      }
      at = next
    }
  }
  return top
}
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: (command: string, asked: { root?: string; path?: string; options?: { showHidden?: boolean } }) => {
    if (command === 'read_tree') {
      return disk.treeFails
        ? Promise.reject(new Error('the space could not be read'))
        : Promise.resolve(tree(asked.root ?? '', asked.options?.showHidden === true))
    }
    if (command !== 'read_note') return Promise.resolve()
    const text = disk.files.get(asked.path ?? '')
    return text === undefined || disk.locked.has(asked.path ?? '')
      ? Promise.reject(new Error('the file is held'))
      : Promise.resolve(text)
  },
  readText: (path: string) => Promise.resolve(disk.locked.has(path) ? null : (disk.files.get(path) ?? null)),
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    spaces: [] as { id: string; name: string; root: string }[],
    fileOps: { follow: () => undefined },
    spacesKnown() {
      this.spaces = [{ id: 'space-1', name: 'Space', root: '/space' }]
      return Promise.resolve()
    },
  },
}))
vi.mock('../../accounts/src/api', async (importOriginal) => {
  const accounts = await importOriginal<typeof import('../../accounts/src/api')>()
  return {
    ...accounts,
    request: (path: string, options: { method?: string }) => {
      if (options.method !== 'DELETE') return Promise.resolve(path === '/v2/chats' ? { chats: [] } : {})
      disk.ended.push(path)
      if (disk.answer === 204) return Promise.resolve(null)
      const { answer } = disk
      return Promise.reject(answer ? new accounts.ApiError(answer, 'no', { error: 'no' }) : new TypeError('offline'))
    },
  }
})
const { ending, endOwed } = await (await import('./api')).chatDeleting()
const { chats } = await (await import('./api')).chatStore()
const { account } = await import('../../accounts/src/api')
const { workspace } = await import('../../workspace/src/api')
const { said } = await import('../../ui-kit/src/api')
const signedIn = (id: string | null) => {
  account.user = id === null ? null : { id, email: `${id}@example.org`, name: null }
  account.token = id === null ? null : `token-${id}`
}
async function deleted(path: string) {
  const finish = await ending([path])
  disk.files.delete(path)
  await finish()
}
async function deletedUnheard(answer: number) {
  disk.answer = answer
  await deleted('/space/Plans.chat')
  expect(disk.ended).toEqual([`/v2/chats/${PLANS}`])
  disk.answer = 204
  disk.ended = []
}
beforeEach(() => {
  localStorage.clear()
  signedIn('u1')
  Object.assign(workspace, { spaces: [] })
  disk.answer = 204
  disk.files = new Map([['/space/Plans.chat', pointer(PLANS)]])
  disk.locked = new Set()
  disk.unlisted = new Set()
  disk.treeFails = false
  disk.ended = []
  said.words = ''
})
describe('a chat whose pointer is deleted here (lxorb/orden-issues#2158)', () => {
  test('is ended once no pointer to it is left', async () => {
    await deleted('/space/Plans.chat')
    expect(disk.ended).toEqual([`/v2/chats/${PLANS}`])
  })
  test('is not ended while a pointer to it is left in a hidden folder', async () => {
    disk.files.set('/space/.kept/Plans.chat', pointer(PLANS))
    await deleted('/space/Plans.chat')
    expect(disk.ended).toEqual([])
  })
  test('is not ended while another pointer could not be read, for it may name the same chat, and says which', async () => {
    disk.files.set('/space/Other.chat', pointer(PLANS))
    disk.locked.add('/space/Other.chat')
    await deleted('/space/Plans.chat')
    expect([disk.ended, said.words]).toEqual([
      [],
      'Other.chat could not be read, so the deleted chat stays open for its members',
    ])
  })
  test('is not ended while a folder of a space could not be listed, for a pointer may be in it', async () => {
    disk.files.set('/space/Far/Plans.chat', pointer(PLANS))
    disk.unlisted.add('/space/Far')
    await deleted('/space/Plans.chat')
    expect([disk.ended, said.words]).toEqual([
      [],
      'Far could not be read, so the deleted chat stays open for its members',
    ])
  })
  test('is not ended while a space could not be read at all', async () => {
    const finish = await ending(['/space/Plans.chat'])
    disk.files.delete('/space/Plans.chat')
    disk.treeFails = true
    await finish()
    expect(disk.ended).toEqual([])
    disk.treeFails = false
    await endOwed([])
    expect(disk.ended).toEqual([`/v2/chats/${PLANS}`])
  })
  test('is ended as the listed chat it is when its pointer cannot be read, and a chat nobody listed is said to stay (lxorb/orden-issues#2175)', async () => {
    disk.locked.add('/space/Plans.chat')
    await deleted('/space/Plans.chat')
    expect([disk.ended, said.words]).toEqual([
      [],
      'Plans.chat could not be read, so the deleted chat stays open for its members',
    ])
    said.words = ''
    disk.files.set('/space/Work/Plans.chat', pointer(PLANS))
    disk.locked = new Set(['/space/Work/Plans.chat'])
    chats.list = [{ id: PLANS, path: '/space/Work/Plans.chat' }] as typeof chats.list
    const finish = await ending(['/space/Work', '/space/Notes.md'])
    disk.files.clear()
    await finish()
    chats.list = []
    expect([disk.ended, said.words]).toEqual([[`/v2/chats/${PLANS}`], ''])
  })
})
test('looking for the chats names every place that could not be read, and finds the rest (lxorb/orden-issues#2175)', async () => {
  const places = await (await import('./api')).chatPlaces()
  await workspace.spacesKnown()
  disk.files.set('/space/Held.chat', pointer(PLANS))
  disk.files.set('/space/Far/Talk.chat', pointer(PLANS))
  disk.locked.add('/space/Held.chat')
  disk.unlisted.add('/space/Far')
  const unread: string[] = []
  const find = () =>
    places.find(
      () => 0,
      (path) => unread.push(path),
    )
  expect((await find()).get(PLANS)?.path).toBe('/space/Plans.chat')
  expect(unread.splice(0).sort()).toEqual(['/space/Far', '/space/Held.chat'])
  disk.treeFails = true
  expect([(await find()).size, unread]).toEqual([0, ['/space']])
})
describe('a chat deleted here whose ending the account did not hear (lxorb/orden-issues#2342)', () => {
  test.each([0, 401, 503])('is ended once the account lists its chats again, and only once (%s)', async (answer) => {
    await deletedUnheard(answer)
    await endOwed([])
    await endOwed([])
    expect(disk.ended).toEqual([`/v2/chats/${PLANS}`])
  })
  test('is ended by the first list after a start', async () => {
    await deletedUnheard(0)
    await chats.start('u1')
    await vi.waitFor(() => expect(disk.ended).toEqual([`/v2/chats/${PLANS}`]))
    await chats.start(null)
  })
  test('is let go when the account has no such chat', async () => {
    await deletedUnheard(404)
    await endOwed([])
    expect(disk.ended).toEqual([])
  })
  test('is let go once its pointer is back here, also before the spaces are known', async () => {
    await deletedUnheard(0)
    disk.files.set('/space/Plans.chat', pointer(PLANS))
    Object.assign(workspace, { spaces: [] })
    await endOwed([])
    disk.files.clear()
    await endOwed([])
    expect(disk.ended).toEqual([])
  })
  test('waits while the account still holds its pointer, which another member may have put back', async () => {
    await deletedUnheard(0)
    await endOwed([{ id: PLANS, file: 'note-1' }])
    expect(disk.ended).toEqual([])
    await endOwed([{ id: PLANS }])
    expect(disk.ended).toEqual([`/v2/chats/${PLANS}`])
  })
  test('is ended by the account that deleted it and by no other', async () => {
    await deletedUnheard(0)
    for (const other of ['u2', null]) {
      signedIn(other)
      await endOwed([])
    }
    expect(disk.ended).toEqual([])
    signedIn('u1')
    await endOwed([])
    expect(disk.ended).toEqual([`/v2/chats/${PLANS}`])
  })
})
