import { beforeEach, describe, expect, test, vi } from 'vitest'

const owner = vi.hoisted(() => ({ can: true, says: true }))
vi.mock('../../owner-check/src/device', () => ({
  deviceCan: () => Promise.resolve(owner.can),
  deviceName: () => 'Windows Hello',
  deviceSays: () => Promise.resolve(owner.can && owner.says),
}))
const { workspace } = await import('../../workspace/src/api')
const { unlocks } = await import('../../protect/src/unlocked.svelte')
const { unprotect } = await import('./unlocking')
const ROOT = '/space'
const NOTE = `${ROOT}/Plans.md`
beforeEach(() => {
  Object.assign(owner, { can: true, says: true })
  workspace.protection.set(ROOT, NOTE, null)
  unlocks.lockAll()
})
describe('the word of the device', () => {
  test('is what takes a lock away, the password forgotten', async () => {
    workspace.protection.set(ROOT, NOTE, 'password')
    await unprotect(ROOT, NOTE)
    expect(workspace.protection.own(ROOT, NOTE)).toBeNull()
  })
  test('cannot take a lock away when the system says no and there is no password', async () => {
    workspace.protection.set(ROOT, NOTE, 'device')
    owner.says = false
    await unprotect(ROOT, NOTE)
    expect(workspace.protection.own(ROOT, NOTE)?.way).toBe('device')
  })
})
