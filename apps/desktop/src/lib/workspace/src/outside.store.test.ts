import { beforeEach, describe, expect, test, vi } from 'vitest'

const watching = vi.hoisted(() => ({ roots: [] as string[][], stops: 0 }))
vi.mock('../../crate/src/native', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../crate/src/native')>()),
  Channel: class {
    onmessage: unknown = null
  },
  invoke: (command: string, args?: { roots?: string[] }) => {
    if (command === 'space_watch') watching.roots.push(args?.roots ?? [])
    if (command === 'space_unwatch') watching.stops++
    return Promise.resolve(undefined)
  },
}))
vi.mock('../../sync-client/src/lead', () => ({
  leadSync: () => Promise.resolve({ release: () => undefined }),
}))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: () => Promise.resolve(undefined),
}))
const { memoryStorage } = await import('../../../../test/disk')
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./workspace.svelte')
const { account } = await import('../../accounts/src/account.svelte')
const { sync } = await import('../../sync-store/src/api')
const engine = vi.spyOn(sync, 'engine', 'get')
const { onUnwatched, unwatchSpaces } = await import('../../crate/src/api')
const { hearsUnwatched, TheWatch, hearOutside, heardNews } = await import('./outside.svelte')
const { links } = await import('../../link-index/src/api')
const settle = async () => {
  for (let turn = 0; turn < 5; turn++) await new Promise((go) => setTimeout(go, 0))
}
beforeEach(() => {
  watching.roots.length = 0
  watching.stops = 0
  account.user = null
  engine.mockReturnValue(null)
  workspace.changeSpaces(() => [])
})
describe('the watch of the spaces', () => {
  test('signed out it runs, once, and follows the spaces', async () => {
    const watch = new TheWatch()
    workspace.changeSpaces(() => [{ id: 'S', name: 's', root: '/s' }])
    watch.settle()
    await settle()
    expect(watching.roots).toEqual([['/s']])
    workspace.changeSpaces(() => [...workspace.spaces, { id: 'T', name: 't', root: '/t' }])
    watch.settle()
    await settle()
    expect(watching.roots).toEqual([['/s'], ['/s', '/t']])
    watch.settle()
    await settle()
    expect(watching.roots.length).toBe(2)
  })
  test('the engine has it signed in, and it comes back when the engine lets go', async () => {
    workspace.changeSpaces(() => [
      { id: 'S', name: 's', root: '/s' },
      { id: 'T', name: 't', root: '/t' },
    ])
    const watch = new TheWatch()
    const stop = onUnwatched(() => watch.letGoOfByEngine())
    account.user = { id: 'u', syncVersion: 2 } as NonNullable<typeof account.user>
    engine.mockReturnValue({} as NonNullable<typeof sync.engine>)
    watch.settle()
    await settle()
    expect(watching.roots).toEqual([])
    expect(watching.stops).toBe(0)
    account.user = null
    watch.settle()
    await settle()
    expect(watching.roots).toEqual([['/s', '/t']])
    await unwatchSpaces()
    await settle()
    expect(watching.roots).toEqual([
      ['/s', '/t'],
      ['/s', '/t'],
    ])
    stop()
  })
  test('it runs signed in for as long as no engine has started', async () => {
    workspace.changeSpaces(() => [{ id: 'S', name: 's', root: '/s' }])
    const watch = new TheWatch()
    account.user = { id: 'u' } as NonNullable<typeof account.user>
    watch.settle()
    await settle()
    expect(watching.roots).toEqual([['/s']])
  })
  test('the engine letting go in another window is heard here', async () => {
    workspace.changeSpaces(() => [{ id: 'S', name: 's', root: '/s' }])
    const said: Record<string, () => void> = {}
    const line = {
      say: (kind: string) => said[kind]?.(),
      hear: (kind: string, listener: () => void) => {
        said[kind] = listener
        return () => true
      },
    }
    const watch = new TheWatch()
    watch.settle()
    await settle()
    const first = watching.roots.length
    const stop = hearsUnwatched(watch, line)
    line.say('spaces-unwatched')
    await settle()
    expect(watching.roots.length).toBe(first + 1)
    stop()
  })
  test('a space Orden keeps is not handed to the watcher, so the folders beside it are still watched', async () => {
    const watch = new TheWatch()
    workspace.changeSpaces(() => [
      { id: 'S', name: 's', root: '/s' },
      { id: 'K', name: 'K', root: '/n/.orden/K/K' },
    ])
    watch.settle()
    await settle()
    expect(watching.roots).toEqual([['/s']])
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
    await heardNews({ root: '/t', changes: [], scan: false, gone: false, unwatched: 'folders' })
    focus.dispatchEvent(new Event('focus'))
    expect(caught).toEqual(['/s', '/t'])
    workspace.changeSpaces(() => [{ id: 'U', name: 'u', root: '/u' }])
    new TheWatch().settle()
    await settle()
    focus.dispatchEvent(new Event('focus'))
    expect(caught).toEqual(['/s', '/t'])
    catchUp.mockRestore()
  })
})
