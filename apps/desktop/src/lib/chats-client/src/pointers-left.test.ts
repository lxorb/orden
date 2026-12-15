import { beforeEach, describe, expect, test, vi } from 'vitest'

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
  ended: [] as string[],
}))
const pointer = (chat: string) => `${JSON.stringify({ v: 1, chat })}\n`
function tree(root: string, hidden: boolean): Node {
  const top: Node = { name: root, path: root, is_dir: true, children: [] }
  for (const path of disk.files.keys()) {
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
  workspace: { spaces: [{ id: 'space-1', name: 'Space', root: '/space' }] },
}))
vi.mock('../../accounts/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/api')>()),
  request: (path: string, options: { method?: string }) => {
    if (options.method === 'DELETE') disk.ended.push(path)
    return Promise.resolve({})
  },
}))
const { ending } = await (await import('./api')).chatDeleting()
const { account } = await import('../../accounts/src/api')
const { said } = await import('../../ui-kit/src/api')
async function deleted(path: string) {
  const finish = await ending([path])
  disk.files.delete(path)
  await finish()
}
beforeEach(() => {
  account.token = 'token-a'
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
  })
})
