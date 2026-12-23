import { providePort } from '@orden/contracts'
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { idle } from './settle'

interface World {
  config: unknown[]
  kept: Record<string, unknown>
  sure: boolean
}
const world = vi.hoisted((): World => ({ config: [], kept: {}, sure: true }))
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args: unknown) => {
    if (command === 'remote_hosts') return Promise.resolve({ config: world.config, kept: world.kept, file: null })
    if (command !== 'remote_keep') return Promise.resolve(null)
    world.kept = (args as World).kept
    return Promise.resolve(world.kept)
  },
}))
vi.mock('../../src/lib/ui-kit/src/prompt.svelte', () => ({ prompt: { confirm: () => Promise.resolve(world.sure) } }))
const { default: HostPicker } = await import('../../src/lib/terminal/src/remote/HostPicker.svelte')
const { hostPicker } = await import('../../src/lib/terminal/src/remote/picker.svelte')
const { remote } = await import('../../src/lib/terminal/src/remote/hosts.svelte')
const { readSpec } = await import('../../src/lib/terminal/src/spec')
const { settings } = await import('../../src/lib/settings/src/api')
const { workspace } = await import('../../src/lib/workspace/src/api')
providePort('settings.window', settings)
let shown: ReturnType<typeof mount>
beforeEach(() => {
  world.config = [
    { id: 'pi', also: ['raspberry'], hostname: '10.0.0.5', user: 'me', group: 'Home' },
    { id: 'nas', also: [], group: 'Home' },
    { id: 'office', also: [], group: 'Work' },
  ]
  world.kept = { own: [], about: { office: { pinned: true } }, order: [], groups: [] }
  workspace.panes.collapse()
  workspace.tabs = []
  shown = mount(HostPicker, { target: document.body })
})
afterEach(async () => {
  hostPicker.dismiss()
  await unmount(shown)
  document.body.replaceChildren()
  workspace.tabs = []
})
const dialog = () => document.querySelector<HTMLElement>('[role="menu"]')!
const shells = () => workspace.tabs.map((tab) => readSpec(tab.doc)?.shell)
async function drawn() {
  flushSync()
  await tick()
  flushSync()
}
async function opened() {
  hostPicker.show()
  await remote.refresh()
  await drawn()
}
async function press(key: string, code = '') {
  const at = dialog().contains(document.activeElement) ? document.activeElement : dialog()
  at?.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }))
  await drawn()
}
test('a digit connects to the host it stands for, the pinned one first', async () => {
  await opened()
  await press('1', 'Digit1')
  await vi.waitFor(() => expect(shells()).toEqual(['ssh:office']))
  expect(hostPicker.open).toBe(false)
})
test('a host is found by another name of it, and waits for Enter', async () => {
  await opened()
  for (const letter of 'rasp') await press(letter)
  expect(workspace.tabs).toHaveLength(0)
  await press('Enter')
  await vi.waitFor(() => expect(shells()).toEqual(['ssh:pi']))
})
test('an address nobody keeps is kept once it is chosen', async () => {
  await opened()
  for (const letter of 'me@box:2222') await press(letter)
  await press('Enter')
  await vi.waitFor(() => expect(workspace.tabs).toHaveLength(1))
  const [own] = world.kept.own as { id: string }[]
  expect(own).toMatchObject({ hostname: 'box', user: 'me', port: 2222 })
  expect(shells()).toEqual([`ssh:${own!.id}`])
})
test('a whole group opens at once, and one of ten or more only once the reader says so', async () => {
  const all = async () => {
    await opened()
    dialog().querySelector<HTMLButtonElement>('.head .all')?.click()
  }
  await all()
  await vi.waitFor(() => expect(shells()).toEqual(['ssh:pi', 'ssh:nas']))
  workspace.tabs = []
  world.config = Array.from({ length: 10 }, (_, at) => ({ id: `lab${at}`, also: [], group: 'Lab' }))
  world.sure = false
  await all()
  await idle(20)
  expect(workspace.tabs).toHaveLength(0)
  world.sure = true
  await all()
  await vi.waitFor(() => expect(workspace.tabs).toHaveLength(10))
})
