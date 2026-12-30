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
const { registerSurfaces } = await import('../../surfaces/src/api')
registerSurfaces({ reading: () => import('../../reading/src/api').then((one) => one.loadReading()) })
const restore = () => document.querySelector<HTMLButtonElement>('[aria-label="Restore this version"]')
const words = () => document.querySelector('article')?.textContent
async function answers(path: string, text: string) {
  await vi.waitFor(() => expect(asked.has(path)).toBe(true))
  asked.get(path)?.(text)
  asked.delete(path)
}
async function opened() {
  disk.files.set('/a/Plan.md', 'as it is')
  disk.files.set('/a/Other.md', 'elsewhere')
  workspace.changeSpaces(() => [{ id: 'a', name: 'Home', root: '/a' }])
  workspace.activeSpaceId = 'a'
  await workspace.loadTree()
  await workspace.open('/a/Plan.md')
  const onclose = vi.fn()
  const drawn = mount(History, { target: document.body, props: { open: true, onclose } })
  onTestFinished(() => unmount(drawn))
  return onclose
}
test('the version put back is the one picked, never the one shown before its text came', async () => {
  const put = vi.spyOn(workspace, 'restoreVersion').mockResolvedValue(true)
  await opened()
  await answers('old', 'the first thought')
  await answers('new', 'a second thought')
  await vi.waitFor(() => expect(restore()?.disabled).toBe(false))
  await vi.waitFor(() => expect(words()).toContain('a second thought'))
  const page = words()
  synced.set('at', 1)
  await vi.waitFor(() => expect(asked.has('new')).toBe(true))
  flushSync()
  expect([words(), restore()?.disabled]).toEqual([page, false])
  asked.clear()
  document.querySelector<HTMLElement>('.updates li:last-child button')?.click()
  flushSync()
  expect(restore()?.disabled).toBe(true)
  expect(words()).toBeUndefined()
  await answers('old', 'the first thought')
  await vi.waitFor(() => expect(restore()?.disabled).toBe(false))
  restore()?.click()
  await vi.waitFor(() => expect(put.mock.calls.map(([text]) => text)).toEqual(['the first thought']))
})
test('a version is shown by the reading view, a changed property too, until another note is in front (lxorb/orden-issues#3403)', async () => {
  const onclose = await opened()
  const rest = '| a | b |\n| - | - |\n| 1 | $A = QR$ |\n'
  await answers('old', `---\nstage: draft\n---\n${rest}`)
  await answers('new', `---\nstage: ready\n---\n${rest}`)
  await vi.waitFor(() => expect(document.querySelector('article td [data-tex="A = QR"]')).not.toBeNull())
  const said = (change: string) =>
    [...document.querySelectorAll(`article .orden-${change}`)].map((one) => one.textContent.trim())
  expect([said('removed'), said('added')]).toEqual([['draft'], ['ready']])
  expect(onclose).not.toHaveBeenCalled()
  await workspace.open('/a/Other.md')
  await vi.waitFor(() => expect(onclose).toHaveBeenCalled())
})
