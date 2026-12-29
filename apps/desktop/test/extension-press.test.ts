import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createContext, runInContext } from 'node:vm'
import { expect, test, vi } from 'vitest'

const folder = join(import.meta.dirname, '../src-tauri/crates/extensions/src/extensions')
const read = (name: string) => readFileSync(join(folder, name), 'utf8')
type Tab = Record<string, unknown> & { id: number }
type Listener = (...args: unknown[]) => unknown
interface Tabs {
  query: (info: Record<string, unknown>) => Promise<Tab[]>
  sendMessage: (id: number, message: unknown) => Promise<unknown>
}
const elsewhere: Tab = { id: 9, url: 'https://other.example/' }
function worker(setup: { window?: number; real?: Tab; permissions?: string[]; listener?: Listener; command?: string }) {
  const says = vi.fn<(raw: string) => void>()
  const send = vi.fn(() => Promise.resolve('sent by the engine'))
  const tabs: Tabs = {
    query: (info) => Promise.resolve('windowId' in info ? (setup.real ? [setup.real] : []) : [elsewhere]),
    sendMessage: send,
  }
  const heard = { hasListeners: () => !!setup.listener, dispatch: (...said: unknown[]) => setup.listener?.(...said) }
  const unheard = { hasListeners: () => false }
  const chrome = {
    action: { onClicked: setup.command === undefined ? heard : unheard },
    commands: { onCommand: setup.command === undefined ? unheard : heard },
    permissions: { contains: () => Promise.resolve(false) },
    runtime: { getManifest: () => ({ permissions: setup.permissions ?? [] }) },
    tabs,
  }
  const world: Record<string, unknown> = { chrome, says }
  const source = read('press_worker.js')
    .replaceAll('ORDEN_SAYS', '"says"')
    .replaceAll('ORDEN_HELD', '"held"')
    .replaceAll('ORDEN_WINDOW', JSON.stringify(setup.window ?? null))
    .replaceAll('ORDEN_TAB', '77')
    .replaceAll('ORDEN_COMMAND', JSON.stringify(setup.command ?? null))
    .replaceAll('ORDEN_ADDRESS', '"https://a.example/"')
  createContext(world)
  return { says, send, tabs, pressed: () => runInContext(source, world) as Promise<boolean>, world }
}
test('an extension that listens for no press is told of none', async () => {
  const one = worker({})
  expect(await one.pressed()).toBe(false)
  expect(await one.tabs.query({ active: true })).toEqual([elsewhere])
})
test('a press names the tab it was made over, its address only to an extension that may see it', async () => {
  const listener = vi.fn<Listener>()
  await worker({ listener }).pressed()
  await worker({ listener, permissions: ['activeTab'] }).pressed()
  const [hidden, shown] = listener.mock.calls.map(([tab]) => tab as Tab)
  expect(hidden).toMatchObject({ id: 77, active: true })
  expect(hidden).not.toHaveProperty('url')
  expect(shown).toMatchObject({ id: 77, url: 'https://a.example/' })
})
test('a shortcut is told as its command, over the same tab as a press', async () => {
  const listener = vi.fn<Listener>()
  expect(await worker({ listener, command: 'fill' }).pressed()).toBe(true)
  expect(listener).toHaveBeenCalledExactlyOnceWith('fill', expect.objectContaining({ id: 77, active: true }))
})
test('a message to that tab goes to Orden and its answer comes back, any other goes to the engine', async () => {
  const one = worker({ listener: () => undefined })
  await one.pressed()
  await one.pressed()
  expect(await one.tabs.query({ active: true, currentWindow: true })).toMatchObject([{ id: 77 }])
  expect(await one.tabs.query({})).toEqual([elsewhere])
  const answered = one.tabs.sendMessage(77, { subject: 'toggle' })
  const { ask, message } = JSON.parse(one.says.mock.lastCall?.[0] ?? '') as { ask: number; message: unknown }
  expect(message).toEqual({ subject: 'toggle' })
  const held = one.world.held as { waiting: Map<number, { resolve: (value: unknown) => void }> }
  held.waiting.get(ask)?.resolve('heard')
  expect(await answered).toBe('heard')
  expect(await one.tabs.sendMessage(9, 'm')).toBe('sent by the engine')
  expect(one.says).toHaveBeenCalledOnce()
})
test('where the engine has the tab, the press names it and messages go the engine’s way', async () => {
  const listener = vi.fn<Listener>()
  const real: Tab = { id: 5, windowId: 3 }
  const one = worker({ listener, window: 3, real })
  await one.pressed()
  expect(listener).toHaveBeenCalledWith(real)
  expect(await one.tabs.sendMessage(5, 'm')).toBe('sent by the engine')
  expect(one.says).not.toHaveBeenCalled()
})
test.each<[string, (respond: Listener) => unknown, unknown]>([
  ['at once', (respond) => respond('now'), 'now'],
  ['later', (respond) => (void Promise.resolve().then(() => respond('later')), true), 'later'],
  ['with a promise', () => Promise.resolve('promised'), 'promised'],
  ['not at all', () => undefined, null],
])('a page that answers %s is heard', async (_, listener, answer) => {
  const dispatch = (message: unknown, sender: unknown, respond: Listener) => {
    expect([message, sender]).toEqual([{ subject: 'm' }, { id: 'x' }])
    const said = listener(respond)
    return { results: said === undefined ? [] : [said] }
  }
  const world = createContext({ chrome: { runtime: { id: 'x', onMessage: { dispatch } } } })
  expect(await runInContext(read('press_page.js').replace('ORDEN_MESSAGE', '{"subject":"m"}'), world)).toBe(answer)
})
