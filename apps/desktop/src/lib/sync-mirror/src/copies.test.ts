import '../../no-workspace-ports'
import { providePort, workspaceView } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'
import { Disk, memoryStorage } from '../../../../test/disk'

const PATH = '/s/Plan.md'
const theirs = vi.hoisted(() => ({ version: 1, words: '' }))
const d = new Disk()
vi.stubGlobal('localStorage', memoryStorage())
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) =>
    (command === 'list_snapshots' ? [] : await d.invoke(command, args)) as T,
})
providePort('workspace.view', { ...workspaceView(), spaces: [{ id: 'S', name: 's', root: '/s' }] })
const { sha256 } = await import('../../platform/src/api')
const said = async () => ({
  id: 'n1',
  path: 'Plan.md',
  seq: theirs.version,
  version: theirs.version,
  updatedAt: 0,
  deleted: false,
  size: theirs.words.length,
  hash: await sha256(theirs.words),
})
vi.mock('../../accounts/src/api', async (original) => {
  const real = await original<typeof import('../../accounts/src/api')>()
  return {
    ...real,
    api: {
      ...real.api,
      changes: async () => ({ notes: [await said()], cursor: theirs.version, more: false }),
      readNote: async () => ({ note: await said(), content: theirs.words }),
      saidAs: () => Promise.reject(new Error('no such version')),
      createNote: async (_token: string, _spaceId: string, path: string, content: string) => ({
        note: { ...(await said()), id: path, path, version: 1, hash: await sha256(content) },
      }),
      writeNote: async (_token: string, _id: string, _path: string, content: string, base: number) => {
        if (base !== theirs.version) {
          throw new real.ApiError(409, 'a version behind', { note: await said(), content: theirs.words })
        }
        Object.assign(theirs, { version: base + 1, words: content })
        return { note: await said() }
      },
    },
  }
})
const { newMirror, notePass, record } = await import('./api')
const { pull, push } = await notePass()
const nobody = { has: () => false }
const mirror = { ...newMirror('S', '/s'), rootId: 'disk' }
const again = { ...mirror }
beforeEach(async () => {
  d.reset()
  d.folders.add('/s')
  Object.assign(theirs, { version: 1, words: 'plan\n' })
  Object.assign(mirror, { cursor: 0, notes: { 'Plan.md': { id: 'n1', version: 1, hash: await sha256('plan\n') } } })
})
const ways: Record<string, () => Promise<unknown>> = {
  'brought down': () => pull(mirror, 't', nobody, { rule: 'both' }),
  'met on the way up': () => push(mirror, 't', nobody, { rule: 'both' }),
  'answered with both': async () => {
    record.clash({ path: PATH, id: 'n1', version: theirs.version, theirs: theirs.words, at: 1 })
    await record.settle(record.clashes[0]!, 'both')
  },
}
test.each(Object.keys(ways))(
  'three conflicts of one note on one day, each %s, leave all three versions, and one met again after a crash makes no other copy (lxorb/orden-issues#2492)',
  async (way) => {
    const versions = ['theirs, one\n', 'theirs, two\n', 'theirs, three\n']
    for (const [at, words] of versions.entries()) {
      d.files.set(PATH, `mine, ${String(at)}\n`)
      Object.assign(theirs, { version: theirs.version + 1, words })
      Object.assign(again, structuredClone(mirror))
      await ways[way]!()
    }
    const copies = () => [...d.files].filter(([path]) => path !== PATH).map(([, words]) => words)
    expect(copies().sort()).toEqual([...versions].sort())
    expect(d.files.get(PATH)).toBe('mine, 2\n')
    Object.assign(mirror, again)
    Object.assign(theirs, { version: theirs.version + 1, words: versions[2] })
    await ways[way]!()
    expect(copies()).toHaveLength(3)
  },
)
