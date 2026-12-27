import { providePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { SvelteMap } from 'svelte/reactivity'
import { expect, onTestFinished, test, vi } from 'vitest'
import { Disk } from '../../../../test/disk'

const HOUR = 60 * 60 * 1000
const disk = new Disk()
const asked = new Map<string, (text: string) => void>()
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) => {
    if (command === 'list_snapshots')
      return ['new', 'old'].map((path, at) => ({ taken_at: (9 - at) * HOUR, size: 1, path })) as T
    if (command === 'read_snapshot') return new Promise<T>((done) => asked.set(String(args?.path), done as () => void))
    return (await disk.invoke(command, args)) as T
  },
})
const synced = new SvelteMap([['at', 0]])
vi.doMock('./updates', async (original) => {
  const real = await original<typeof import('./updates')>()
  return { ...real, listedOf: (path: string) => (synced.get('at'), real.listedOf(path)) }
})
const { default: History } = await (await import('./api')).loadHistory()
const { workspace } = await import('../../workspace/src/api')
const restore = () => [...document.querySelectorAll('button')].find((one) => one.textContent === 'Restore this version')
async function answers(path: string, text: string) {
  await vi.waitFor(() => expect(asked.has(path)).toBe(true))
  asked.get(path)?.(text)
  asked.delete(path)
}
test('the version put back is the one picked, never the one shown before its text came', async () => {
  disk.files.set('/a/Plan.md', 'as it is')
  workspace.changeSpaces(() => [{ id: 'a', name: 'Home', root: '/a' }])
  workspace.activeSpaceId = 'a'
  await workspace.loadTree()
  await workspace.open('/a/Plan.md')
  const put = vi.spyOn(workspace, 'restoreVersion').mockResolvedValue(true)
  const drawn = mount(History, { target: document.body, props: { open: true } })
  onTestFinished(() => unmount(drawn))
  await answers('old', 'the first thought')
  await answers('new', 'a second thought')
  await vi.waitFor(() => expect(restore()).toBeDefined())
  const page = document.querySelector('.page')?.textContent
  synced.set('at', 1)
  await vi.waitFor(() => expect(asked.has('new')).toBe(true))
  flushSync()
  expect([document.querySelector('.page')?.textContent, !!restore()]).toEqual([page, true])
  asked.clear()
  document.querySelector<HTMLElement>('.updates li:last-child button')?.click()
  flushSync()
  expect(restore()).toBeUndefined()
  expect(document.querySelector('.page')?.textContent.trim()).toBe('')
  await answers('old', 'the first thought')
  await vi.waitFor(() => expect(restore()).toBeDefined())
  restore()?.click()
  await vi.waitFor(() => expect(put.mock.calls.map(([text]) => text)).toEqual(['the first thought']))
})
