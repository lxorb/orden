import { providePort } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({ files: [] as string[], written: [] as string[] }))
vi.mock('../../web-backend/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../web-backend/src/api')>()),
  exportSpace: (_root: string, name: string, _metaOf: unknown, leftOut: (path: string, dir: boolean) => boolean) => {
    world.written = world.files.filter((path) => !leftOut(path, false))
    return Promise.resolve(`/picked/${name}`)
  },
}))
const { memoryStorage } = await import('../../../../test/disk')
vi.stubGlobal('localStorage', memoryStorage())
const { protection } = await import('../../protect/src/api')
const { exportUnprotected } = await import('./space-out')
const ROOT = '/spaces/Mine'
const SPACE = { root: ROOT, name: 'Mine' }
let said: string[] = []
let unbind: () => void = () => undefined
beforeEach(() => {
  localStorage.clear()
  said = []
  unbind = providePort('shell.notice', { say: (words: string) => said.push(words) })
  world.files = ['Plan.md', 'Diary/Day.md', 'Diary/photo.png', 'Work/Secret.md', 'Work/Open.md', '.Inbox.md']
  world.written = []
})
afterEach(() => {
  for (const key of Object.keys(protection.ways(ROOT))) protection.set(ROOT, key ? `${ROOT}/${key}` : ROOT, null)
  unbind()
})
describe('a space exported leaves its protected notes out (lxorb/orden-issues#1033)', () => {
  test('writes every file but those a lock covers, and says how many it left out', async () => {
    protection.set(ROOT, `${ROOT}/Diary`, 'password')
    protection.set(ROOT, `${ROOT}/Work/Secret.md`, 'device')
    expect(await exportUnprotected(SPACE, () => null, undefined)).toBe('/picked/Mine')
    expect(world.written).toEqual(['Plan.md', 'Work/Open.md', '.Inbox.md'])
    protection.set(ROOT, `${ROOT}/Diary`, null)
    await exportUnprotected(SPACE, () => null, undefined)
    expect(said).toEqual(['3 protected files were left out.', 'One protected file was left out.'])
  })
  test('says nothing when nothing is protected', async () => {
    await exportUnprotected(SPACE, () => null, undefined)
    expect(world.written).toEqual(world.files)
    expect(said).toEqual([])
  })
  test('refuses a space that is protected as a whole, with a word why', async () => {
    protection.set(ROOT, ROOT, 'password')
    expect(await exportUnprotected(SPACE, () => null, undefined)).toBeNull()
    expect(world.written).toEqual([])
    expect(said).toEqual(['This space is protected, so it is not exported.'])
  })
})
