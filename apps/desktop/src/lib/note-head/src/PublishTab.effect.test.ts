import { mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { serveSyncStore } from '../../../../test/sync-store'

const world = vi.hoisted(() => ({ asked: [] as string[] }))
vi.mock('../../accounts/src/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/client')>()
  return {
    ...original,
    api: {
      notePublished: () => Promise.resolve({ published: null }),
      publishPreview: () => {
        world.asked.push('preview')
        return Promise.resolve('<p>page</p>')
      },
      publishNote: () => {
        world.asked.push('publish')
        return Promise.reject(new Error('no'))
      },
    },
  }
})
vi.mock('../../protect/src/synced', () => ({ pushWays: () => Promise.resolve() }))
const { account } = await import('../../accounts/src/api')
const { workspace } = await import('../../workspace/src/api')
const { protection } = await import('../../protect/src/api')
const { default: PublishTab } = await import('./PublishTab.svelte')

const ROOT = '/spaces/Uni'
const NOTE = `${ROOT}/Diary/Day.md`
let stop: () => void = () => undefined
let target: HTMLElement
let close: (() => void) | undefined
beforeEach(() => {
  world.asked = []
  stop = serveSyncStore({
    engineReady: true,
    remoteIdFor: (root) => (root === ROOT ? 'uni' : null),
    idOf: (path) => (path === NOTE ? 'day' : null),
  })
  workspace.changeSpaces(() => [{ id: 'uni', name: 'Uni', root: ROOT }])
  account.token = 'session'
  account.user = { id: 'u1', email: 'emil@example.com', name: 'Emil' }
  account.spaces = [{ id: 'uni', name: 'Uni', role: 'owner', shared: false, sharedItems: [] } as never]
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  close?.()
  close = undefined
  target.remove()
  stop()
  account.spaces = []
  protection.set(ROOT, `${ROOT}/Diary`, null)
})
async function draw() {
  const shown = mount(PublishTab, { target, props: { path: NOTE, kind: 'note' } })
  close = () => void unmount(shown)
  await settle()
}
const publishButton = () =>
  [...target.querySelectorAll<HTMLButtonElement>('button')].find((one) => one.textContent.includes('Publish'))
describe('publishing a protected note (lxorb/orden-issues#1033)', () => {
  test('is refused in a word, with no Publish button and no preview asked for', async () => {
    protection.set(ROOT, `${ROOT}/Diary`, 'password')
    await draw()
    expect(target.textContent).toContain('Protected notes are not published.')
    expect(publishButton()).toBeUndefined()
    expect(target.querySelector('.preview')).toBeNull()
    expect(world.asked).toEqual([])
  })
  test('a note nothing protects still offers Publish and its preview', async () => {
    await draw()
    expect(target.textContent).not.toContain('Protected notes are not published.')
    expect(publishButton()).toBeDefined()
    await vi.waitFor(() => expect(world.asked).toEqual(['preview']))
  })
})
