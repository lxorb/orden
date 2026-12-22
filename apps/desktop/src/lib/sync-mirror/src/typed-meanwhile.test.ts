import '../../sync-ports'
import { providePort } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { RemoteNote } from '../../accounts/src/api'
import { withLook } from '../../../../test/look'

const page = vi.hoisted(() => ({ notes: [] as RemoteNote[], theirs: '' }))
vi.mock('../../accounts/src/api', async (original) => {
  const real = await original<typeof import('../../accounts/src/api')>()
  return {
    ...real,
    api: {
      ...real.api,
      changes: () => Promise.resolve({ notes: page.notes, cursor: 2, more: false }),
      readNote: () => Promise.resolve({ content: page.theirs }),
      saidAs: () => Promise.reject(new Error('no such version')),
    },
  }
})
const { Disk, memoryStorage } = await import('../../../../test/disk')
const d = new Disk()
const ROOT = '/s'
let PATH = ''
let typing: (() => Promise<void>) | null = null
let meddling: ((args: Record<string, unknown>) => void) | null = null
providePort('backend.web', {
  invoke: withLook(async <T>(command: string, args?: Record<string, unknown>) => {
    if (command === 'list_snapshots') return [] as T
    const out = await d.invoke(command === 'path_exists' ? 'file_there' : command, args)
    if (command === 'read_note' && args?.path === PATH) meddling?.(args)
    if (command === 'read_note' && args?.path === PATH && typing) {
      const type = typing
      typing = null
      await type()
    }
    return out as T
  }),
})
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('../../workspace/src/api')
await (await acrossStarting()).startAcross()
const { sha256 } = await import('../../platform/src/api')
const { newMirror, notePass } = await import('./api')
const { pull } = await notePass()
const joined = { has: () => false }
const remote = async (one: Partial<RemoteNote>): Promise<RemoteNote> => ({
  id: 'n1',
  path: PATH.slice(ROOT.length + 1),
  seq: 2,
  version: 2,
  updatedAt: 0,
  deleted: false,
  size: 0,
  hash: await sha256(page.theirs),
  ...one,
})
async function trackedPlan(name: string, typed: string) {
  PATH = `${ROOT}/${name}`
  d.reset()
  d.folders.add(ROOT)
  d.files.set(PATH, 'plan\n')
  workspace.changeSpaces(() => [{ id: 'S', name: 's', root: ROOT }])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
  await workspace.open(PATH)
  const mirror = { ...newMirror('S', ROOT), rootId: 'disk' }
  mirror.notes[name] = { id: 'n1', version: 1, hash: await sha256('plan\n') }
  typing = async () => {
    workspace.active!.note.replace(typed)
    await workspace.savingSettled()
  }
  return mirror
}
beforeEach(() => {
  page.theirs = 'plan\ntheirs\n'
})
test('words typed after sync looked at a note stay when it writes what another device changed, and the next pass keeps both (lxorb/orden-issues#2271)', async () => {
  const mirror = await trackedPlan('Plan.md', 'plan, typed\n')
  page.notes = [await remote({})]
  await pull(mirror, 't', joined, { rule: 'both' })
  expect(typing).toBeNull()
  expect(d.files.get(PATH)).toBe('plan, typed\n')
  expect(workspace.active!.note.latest).toBe('plan, typed\n')
  await pull(mirror, 't', joined, { rule: 'both' })
  expect(d.files.get(PATH)).toBe('plan, typed\n')
  expect([...d.files.values()]).toContain('plan\ntheirs\n')
  expect(mirror.notes['Plan.md']?.hash).not.toBe(await sha256('plan, typed\n'))
})
test('a note typed in after sync looked at it is not deleted for a delete made elsewhere, and stays on the next pass (lxorb/orden-issues#2271)', async () => {
  const mirror = await trackedPlan('Goals.md', 'plan, typed in\n')
  page.notes = [await remote({ deleted: true })]
  await pull(mirror, 't', joined)
  expect(typing).toBeNull()
  expect(d.files.get(PATH)).toBe('plan, typed in\n')
  await pull(mirror, 't', joined)
  expect(d.files.get(PATH)).toBe('plan, typed in\n')
})
describe('words another program writes to a note right after any look of sync at it (lxorb/orden-issues#2275 step 2)', () => {
  const THEIRS = 'plan\nfrom another program\n'
  async function wroteAfterLook(at: number, deleted: boolean) {
    const mirror = await trackedPlan('Plan.md', '')
    typing = null
    let looks = 0
    let acted = false
    meddling = () => {
      if (looks++ !== at) return
      acted = true
      d.files.set(PATH, THEIRS)
    }
    try {
      page.notes = [await remote({ deleted })]
      await pull(mirror, 't', joined, { rule: 'both' })
      meddling = null
      await pull(mirror, 't', joined, { rule: 'both' })
    } finally {
      meddling = null
    }
    return { acted, kept: [...d.files.values()].includes(THEIRS) }
  }
  test.each([
    ['are not written over by what another device wrote', false],
    ['are not deleted for a delete made elsewhere', true],
  ])('%s', async (_, deleted) => {
    const lost: number[] = []
    let at = 0
    for (let met = await wroteAfterLook(at, deleted); met.acted; met = await wroteAfterLook(at, deleted)) {
      if (!met.kept) lost.push(at)
      at += 1
    }
    expect(at).toBeGreaterThanOrEqual(1)
    expect(lost).toEqual([])
  })
})
