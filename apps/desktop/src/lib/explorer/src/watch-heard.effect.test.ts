import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { listing } from '../test/listing'

type Heard = (event: { payload: { folders: string[] } }) => void
const ears = vi.hoisted(() => ({
  heard: null as Heard | null,
  open: null as (() => void) | null,
  watched: null as Promise<void> | null,
  calls: [] as string[],
  disk: new Map<string, string[]>(),
}))
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  invoke: (command: string, args: { path: string; folder: string }) => {
    if (command === 'explorer_list') {
      ears.calls.push(`list ${args.path}`)
      return Promise.resolve(listing(args.path, ears.disk.get(args.path) ?? []))
    }
    if (command === 'explorer_watch' || command === 'explorer_unwatch') {
      ears.calls.push(`${command.slice('explorer_'.length)} ${args.folder}`)
      return ears.watched ?? Promise.resolve()
    }
    return Promise.resolve([])
  },
}))
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (_event: string, heard: Heard) => {
    await new Promise<void>((resolve) => (ears.open = resolve))
    ears.heard = heard
    return () => undefined
  },
}))
const { workspace } = await import('../../workspace/src/api')
const ExplorerColumn = (await import('./ExplorerColumn.svelte')).default
const { watchFolder } = await import('./commands')
const { viewOf } = await import('./view.svelte')
let close: (() => void) | undefined
afterEach(() => {
  close?.()
  close = undefined
  document.body.replaceChildren()
})
test('a folder is watched only once its changes can be heard, and the column beside the list follows its own folder', async () => {
  ears.disk.set('/home/me/letters', ['a.txt'])
  const view = viewOf(workspace.openUnsaved('explorer', JSON.stringify({ folder: '/home/me' }), 'me'))
  await view.appear()
  const target = document.createElement('div')
  document.body.append(target)
  const made = mount(ExplorerColumn, { target, props: { view, folder: '/home/me/letters' } })
  close = () => void unmount(made)
  await vi.waitFor(() => expect(ears.calls).toEqual(['list /home/me', 'list /home/me/letters']))
  ears.open?.()
  await vi.waitFor(() => expect(ears.calls.slice(2)).toEqual(['watch /home/me', 'watch /home/me/letters']))
  ears.calls.length = 0
  ears.disk.set('/home/me/letters', ['a.txt', 'b.txt'])
  ears.heard?.({ payload: { folders: ['/home/me/letters'] } })
  await vi.waitFor(() => {
    flushSync()
    const names = [...target.querySelectorAll('.orden-row-label')].map((one) => one.textContent)
    expect(names).toEqual(['a.txt', 'b.txt'])
  })
  close()
  close = undefined
  view.stop()
  await vi.waitFor(() =>
    expect(ears.calls).toEqual(['list /home/me/letters', 'unwatch /home/me/letters', 'unwatch /home/me']),
  )
})
test('a folder let go while its watch is still on the way is let go after it, never before', async () => {
  ears.calls.length = 0
  let answer: () => void = () => undefined
  ears.watched = new Promise((done) => (answer = done))
  const stop = watchFolder('/slow', () => undefined)
  await vi.waitFor(() => expect(ears.calls).toEqual(['watch /slow']))
  stop()
  await Promise.resolve()
  expect(ears.calls).toEqual(['watch /slow'])
  answer()
  await vi.waitFor(() => expect(ears.calls).toEqual(['watch /slow', 'unwatch /slow']))
})
