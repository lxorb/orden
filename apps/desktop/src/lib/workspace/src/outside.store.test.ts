import { beforeEach, describe, expect, test, vi } from 'vitest'

type Tell = (news: unknown) => void
const watching = vi.hoisted(() => ({ roots: [] as string[][], tell: (_news: unknown): void => undefined }))
vi.mock('../../crate/src/native', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../crate/src/native')>()),
  Channel: class {
    onmessage: unknown = null
  },
  invoke: (command: string, args?: { roots: string[]; news: { onmessage: Tell } }) => {
    if (command === 'space_watch' && args) {
      watching.roots.push(args.roots)
      watching.tell = (news) => args.news.onmessage(news)
    }
    return Promise.resolve(undefined)
  },
}))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: () => Promise.resolve(undefined),
}))
const { memoryStorage } = await import('../../../../test/disk')
const { fakeLocks } = await import('../../../../test/fake-locks')
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./workspace.svelte')
const { TheWatch, hearOutside, heardNews } = await import('./outside.svelte')
const { links } = await import('../../link-index/src/api')
const settle = async () => {
  for (let turn = 0; turn < 5; turn++) await new Promise((go) => setTimeout(go, 0))
}
beforeEach(() => {
  watching.roots.length = 0
  vi.stubGlobal('navigator', { locks: fakeLocks() })
  workspace.changeSpaces(() => [{ id: 'S', name: 's', root: '/s' }])
})
const NEWS = { root: '/s', changes: [], scan: true, gone: false }
function windowsApart() {
  const heard: (() => void)[][] = []
  return () => {
    const mine: (() => void)[] = []
    heard.push(mine)
    return new TheWatch({
      say: () => heard.filter((one) => one !== mine).forEach((one) => one.forEach((hear) => hear())),
      hear: (_kind, listener) => {
        mine.push(() => listener({ kind: '' }))
        return () => undefined
      },
    })
  }
}
describe('the watch of the spaces', () => {
  test('is armed once for the folders of all spaces but those Orden keeps, and again when they change', async () => {
    const watch = new TheWatch()
    watch.follow()
    watch.follow()
    await settle()
    expect(watching.roots).toEqual([['/s']])
    workspace.changeSpaces((was) => [
      ...was,
      { id: 'T', name: 't', root: '/t' },
      { id: 'K', name: 'K', root: '/n/.orden/K/K' },
    ])
    watch.follow()
    await settle()
    expect(watching.roots).toEqual([['/s'], ['/s', '/t']])
  })
  test('goes to the window whose engine hears it, stays there without one, and no other window arms it', async () => {
    const opened = windowsApart()
    const [first, second] = [opened(), opened()]
    first.follow()
    second.follow()
    await settle()
    expect(watching.roots).toHaveLength(1)
    const heard = vi.fn()
    const stop = second.heardBy(heard)
    await settle()
    watching.tell(NEWS)
    const third = opened()
    third.follow()
    first.follow()
    await settle()
    watching.tell(NEWS)
    expect(heard.mock.calls).toEqual([[NEWS], [NEWS]])
    stop()
    const armed = watching.roots.length
    workspace.changeSpaces(() => [{ id: 'T', name: 't', root: '/t' }])
    first.follow()
    await settle()
    expect(watching.roots).toHaveLength(armed)
    second.follow()
    await settle()
    expect(watching.roots.at(-1)).toEqual(['/t'])
    watching.tell({ ...NEWS, root: '/t' })
    expect(heard).toHaveBeenCalledTimes(2)
  })
})
describe('the link index of a watched space', () => {
  test('is brought up to the disk after a rescan, and on focus while a folder of it goes unwatched', async () => {
    const caught: string[] = []
    const catchUp = vi.spyOn(links, 'catchUp').mockImplementation((root) => {
      caught.push(root)
      return Promise.resolve()
    })
    const focus = new EventTarget()
    vi.stubGlobal('window', focus)
    hearOutside()
    await heardNews({ root: '/s', changes: [], scan: true, gone: false })
    focus.dispatchEvent(new Event('focus'))
    await settle()
    await heardNews({ root: '/t', changes: [], scan: false, gone: false, unwatched: 'folders' })
    focus.dispatchEvent(new Event('focus'))
    expect(caught).toEqual(['/s', '/t'])
    workspace.changeSpaces(() => [{ id: 'U', name: 'u', root: '/u' }])
    focus.dispatchEvent(new Event('focus'))
    await settle()
    focus.dispatchEvent(new Event('focus'))
    expect(caught).toEqual(['/s', '/t'])
    catchUp.mockRestore()
  })
})
