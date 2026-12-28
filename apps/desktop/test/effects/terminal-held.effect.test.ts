import { NEVER_OVER } from '@orden/contracts'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { idle, settle } from './settle'
import { tmuxAnswers, typing, written } from './terminal'

const asked: { command: string; args: Record<string, unknown> }[] = []
let stillHeld = false
let listed: unknown[] = []
let tmuxListed: unknown[] = []
vi.mock('../../src/lib/platform/src/tauri', () => ({
  isDesktop: true,
  isNative: true,
  platform: () => 'windows',
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    asked.push({ command, args })
    if (command === 'terminal_shells') return Promise.resolve([{ id: 'pwsh', name: 'PowerShell' }])
    if (command === 'remote_hosts') {
      return Promise.resolve({
        config: [{ id: 'pi', also: [], hostname: '10.0.0.5' }],
        kept: { own: [], about: { pi: { colour: '4' } }, order: [], groups: [] },
        file: null,
      })
    }
    if (command === 'remote_keep') return Promise.resolve(args.kept)
    if (command === 'pty_held') return Promise.resolve(stillHeld)
    if (command === 'terminal_sessions') return Promise.resolve(listed)
    if (command === 'terminal_tmux') return Promise.resolve(tmuxListed)
    if (command === 'pty_spawn') return Promise.resolve({ pid: 1, fresh: !stillHeld })
    if (command === 'terminal_history_read') {
      return Promise.resolve({ cols: 80, rows: 24, at: 1, text: 'saved-before' })
    }
    return Promise.resolve(null)
  },
}))
const plainHosts = new Set<string>()
vi.mock('../../src/lib/terminal/src/remote/plain', () => ({
  isPlain: (host: string) => plainHosts.has(host),
  markPlain: (host: string) => void plainHosts.add(host),
}))
const channels: { onmessage: ((message: unknown) => void) | null }[] = []
vi.mock('../../src/lib/crate/src/native', () => ({
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null
    constructor() {
      channels.push(this)
    }
  },
  invoke: () => Promise.resolve(null),
}))
const { workspace } = await import('../../src/lib/workspace/src/api')
const { writeSpec } = await import('../../src/lib/terminal/src/spec')
const { sessionOf } = await import('../../src/lib/terminal/src/sessions.svelte')
const { openRemote } = await import('../../src/lib/terminal/src/remote/open')
const { mayEnd } = await import('../../src/lib/terminal/src/api')
const { prompt } = await import('../../src/lib/ui-kit/src/api')
const { shells } = await import('../../src/lib/terminal/src/shells.svelte')
const { held } = await import('../../src/lib/terminal/src/remote/held.svelte')
const { renameTerminal } = await import('../../src/lib/terminal/src/rename')
const { terminalTabs } = await import('../../src/lib/terminal/src/agent/verbs')
const { heldCall } = await import('../../src/lib/terminal/src/agent/held')
const TerminalTab = (await import('../../src/lib/terminal/src/TerminalTab.svelte')).default
const SessionsCard = (await import('../../src/lib/terminal/src/remote/SessionsCard.svelte')).default
const { mount, unmount } = await import('svelte')
const calls = (command: string) => asked.filter((one) => one.command === command)
const spawns = () => calls('pty_spawn')
const said = (message: unknown) => channels.at(-1)?.onmessage?.(message)
let place: HTMLElement
beforeEach(() => {
  asked.length = 0
  written.length = 0
  stillHeld = false
  listed = []
  tmuxListed = []
  plainHosts.clear()
  shells.setRestoring(true)
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: 'C:\\work' }])
  workspace.activeSpaceId = 's'
  place = document.createElement('div')
  document.body.append(place)
})
afterEach(async () => {
  vi.restoreAllMocks()
  workspace.tabs = []
  flushSync()
  place.remove()
  await idle(20)
})
function reopened(shell: string, key: string) {
  workspace.openUnsaved('terminal', writeSpec({ shell, folder: null, key, name: null }), 'Shell')
  const tab = workspace.tabs.at(-1)
  if (!tab) throw new Error('no tab')
  return tab
}
async function closed(tab: ReturnType<typeof reopened>) {
  flushSync()
  const ended = await mayEnd([tab])
  if (ended) workspace.close(tab.id)
  ended?.()
  flushSync()
}
async function connected() {
  await openRemote('pi')
  const tab = workspace.tabs.at(-1)
  if (!tab) throw new Error('no tab')
  await sessionOf(tab).attach(place, false)
  await vi.waitFor(() => expect(spawns()).toHaveLength(1))
  return tab
}
test('a shell still running after a restart is attached to, not replaced by its saved screen', async () => {
  stillHeld = true
  const tab = reopened('pwsh', 'k-held')
  await sessionOf(tab).attach(place, false)
  await vi.waitFor(() => expect(spawns()).toHaveLength(1))
  expect(spawns()[0]?.args.key).toBe('k-held')
  expect(calls('terminal_history_read')).toHaveLength(0)
  expect(written.join('')).not.toContain('saved-before')
  said({ screen: 'vim on its own screen', cols: 100, rows: 30 })
  await vi.waitFor(() => expect(written).toContain('\x1bcvim on its own screen'))
})
test('a shell whose session is gone comes back from its saved screen and starts again', async () => {
  const tab = reopened('pwsh', 'k-gone')
  await sessionOf(tab).attach(place, false)
  await vi.waitFor(() => expect(spawns()).toHaveLength(1))
  expect(written.join('')).toContain('saved-before')
  expect(spawns()[0]?.args.key).toBe('k-gone')
})
test('a remote tab whose session still runs attaches at once, with no Reconnect to press', async () => {
  stillHeld = true
  const tab = reopened('ssh:pi', 'r-held')
  await sessionOf(tab).attach(place, false)
  await vi.waitFor(() => expect(spawns()).toHaveLength(1))
  expect(sessionOf(tab).offline).toBe(false)
  expect(spawns()[0]?.args).toMatchObject({ shell: 'ssh:pi', key: 'r-held' })
})
test('a connection that drops after it was up comes back by itself, to the same session', async () => {
  const tab = await connected()
  const key = spawns()[0]?.args.key
  await tmuxAnswers()
  said({ exit: 255 })
  flushSync()
  expect(sessionOf(tab).offline).toBe(true)
  await vi.waitFor(() => expect(written.join('')).toContain('Disconnected from pi, reconnecting'))
  await vi.waitFor(() => expect(spawns()).toHaveLength(2), { timeout: 3000 })
  expect(spawns()[1]?.args).toMatchObject({ shell: 'ssh:pi', key, far: 'attach' })
  expect(sessionOf(tab).offline).toBe(false)
})
test('a shell its host has lost has ended, and Restart alone makes another', async () => {
  const tab = await connected()
  await tmuxAnswers()
  said({ exit: 255 })
  await vi.waitFor(() => expect(spawns()).toHaveLength(2), { timeout: 3000 })
  said({ exit: 1 })
  await vi.waitFor(() => expect(sessionOf(tab).status).toEqual({ press: 'Restart' }))
  expect(written.join('')).toContain('Exited with code 1')
  await idle(1200)
  sessionOf(tab).retry()
  await vi.waitFor(() => expect(spawns()).toHaveLength(3))
  expect(spawns().map((one) => one.args.far)).toEqual(['make', 'attach', 'make'])
  expect(new Set(spawns().map((one) => one.args.key)).size).toBe(1)
  await tmuxAnswers()
  said({ exit: 255 })
  await vi.waitFor(() => expect(spawns().at(3)?.args.far).toBe('attach'), { timeout: 3000 })
})
async function putBack(doc: string) {
  workspace.tabs = []
  flushSync()
  asked.length = 0
  workspace.openUnsaved('terminal', doc, 'pi')
  const tab = workspace.tabs.at(-1)
  if (!tab) throw new Error('no tab')
  await sessionOf(tab).attach(place, false)
  if (!stillHeld) {
    await vi.waitFor(() => expect(sessionOf(tab).status).toEqual({ press: 'Reconnect' }))
    sessionOf(tab).retry()
  }
  await vi.waitFor(() => expect(spawns()).toHaveLength(1))
  return tab
}
test('a tab put back whose shell its host has lost ends with it, and closes unasked', async () => {
  const before = await connected()
  await tmuxAnswers()
  const tab = await putBack(before.doc)
  said({ exit: 1 })
  await vi.waitFor(() => expect(sessionOf(tab).status).toEqual({ press: 'Restart' }))
  expect(spawns().map((one) => one.args.far)).toEqual(['attach'])
  const sure = vi.spyOn(prompt, 'confirm').mockResolvedValue(false)
  await closed(tab)
  expect(sure).not.toHaveBeenCalled()
  expect(workspace.tabs).not.toContain(tab)
  expect(calls('remote_end')).toHaveLength(0)
})
test('a host reached by a typed ssh never had a session, so the first press after a restart makes one', async () => {
  const typed = writeSpec({ shell: 'ssh:pi', folder: null, key: 'k-typed', name: null, via: 'pwsh' })
  stillHeld = true
  const { doc } = await putBack(typed)
  stillHeld = false
  for (const words of [typed, doc]) {
    await putBack(words)
    expect(spawns()[0]?.args.far).toBe('make')
  }
})
test('a connection that keeps failing, also right after it was up, goes on trying, slower each time', async () => {
  await connected()
  await tmuxAnswers()
  said({ exit: 255 })
  await vi.waitFor(() => expect(spawns()).toHaveLength(2), { timeout: 3000 })
  await tmuxAnswers()
  said({ exit: 255 })
  await idle(1200)
  expect(spawns()).toHaveLength(2)
  await vi.waitFor(() => expect(spawns()).toHaveLength(3), { timeout: 3000 })
})
test.each([
  ['nobody has looked at since a restart', 'r-unshown', false],
  ['that waits for Reconnect', 'r-down', true],
])('a remote tab %s asks before the session its host may keep is ended', async (_what, key, shown) => {
  const tab = reopened('ssh:pi', key)
  if (shown) {
    await sessionOf(tab).attach(place, false)
    await vi.waitFor(() => expect(sessionOf(tab).offline).toBe(true))
  }
  const sure = vi.spyOn(prompt, 'confirm').mockResolvedValue(false)
  await closed(tab)
  expect(sure).toHaveBeenCalledOnce()
  expect(workspace.tabs).toContain(tab)
  sure.mockResolvedValue(true)
  await closed(tab)
  await vi.waitFor(() => expect(calls('remote_end').map((one) => one.args)).toEqual([{ host: 'pi', key }]))
})
test('a remote tab whose host was never reached closes without a question', async () => {
  const tab = await connected()
  said({ exit: 255 })
  await vi.waitFor(() => expect(sessionOf(tab).offline).toBe(true))
  const sure = vi.spyOn(prompt, 'confirm').mockResolvedValue(false)
  await closed(tab)
  expect(sure).not.toHaveBeenCalled()
  expect(workspace.tabs).not.toContain(tab)
})
test('a session a tab names again before its end is sent goes on running', async () => {
  const tab = reopened('ssh:pi', 'r-again')
  vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
  await closed(tab)
  reopened('ssh:pi', 'r-again')
  await idle(80)
  expect(calls('remote_end')).toHaveLength(0)
})
test('a host without tmux is connected to plainly and said to be not persistent', async () => {
  const tab = await connected()
  said({ exit: 127 })
  await vi.waitFor(() => expect(spawns()).toHaveLength(2))
  expect(spawns()[1]?.args).toMatchObject({ shell: 'ssh:pi', far: 'plain' })
  expect(written.join('')).toContain('pi has no tmux, so this session is not persistent')
  expect(sessionOf(tab).offline).toBe(false)
})
test.each([
  ['before it was in', -1],
  ['by Ctrl+C on Windows', 0xc000013a],
])('a host whose ssh was stopped %s is not taken for one without tmux', async (_what, exit) => {
  const tab = await connected()
  said({ exit })
  await idle(50)
  expect(spawns()).toHaveLength(1)
  expect(sessionOf(tab).offline).toBe(true)
  expect(plainHosts.size).toBe(0)
})
test('a tab another window took over only watches, until Take over gives it the keys back', async () => {
  const tab = reopened('pwsh', 'k-shared')
  const surface = mount(TerminalTab, { target: place, props: { tab, focused: false } })
  const session = sessionOf(tab)
  await vi.waitFor(() => expect(spawns()).toHaveLength(1))
  said({ writer: false })
  flushSync()
  expect(session.writer).toBe(false)
  const bar = () => [...place.querySelectorAll<HTMLButtonElement>('.bar button')]
  expect(place.querySelector('.bar')?.textContent).toContain('Typing in another window')
  typing('ls\r')
  await idle(50)
  expect(calls('pty_write')).toHaveLength(0)
  bar()
    .find((one) => one.textContent === 'Take over')
    ?.click()
  await settle()
  expect(calls('pty_take')).toEqual([{ command: 'pty_take', args: { id: spawns()[0]?.args.id } }])
  said({ writer: true })
  flushSync()
  typing('ls\r')
  await vi.waitFor(() => expect(calls('pty_write')).toHaveLength(1))
  void unmount(surface, { outro: false })
})
test('a name given to a terminal goes to its session, so the list shows it once it is let go', async () => {
  const tab = reopened('pwsh', 'k-named')
  await sessionOf(tab).attach(place, false)
  await vi.waitFor(() => expect(spawns()).toHaveLength(1))
  await renameTerminal(tab, 'Build')
  await vi.waitFor(() => expect(calls('pty_name').at(-1)?.args).toEqual({ key: 'k-named', name: 'Build' }))
  expect(spawns()[0]?.args.name ?? null).toBeNull()
})
test('a name given to a terminal before its session starts is the name it starts with', async () => {
  const tab = reopened('pwsh', 'k-named-first')
  await renameTerminal(tab, 'Build')
  await sessionOf(tab).attach(place, false)
  await vi.waitFor(() => expect(spawns()).toHaveLength(1))
  expect(spawns()[0]?.args.name).toBe('Build')
})
const one = (key: string, more: Record<string, unknown> = {}) => ({
  key,
  label: { shell: 'pwsh', name: 'Build', folder: 'C:\\work' },
  shell: 10,
  started: 1,
  last: 5,
  clients: 0,
  exit: null,
  program: 'node',
  open: false,
  ...more,
})
test('the session list opens a detached session in a tab of its own, and ends one', async () => {
  listed = [one('d1'), one('d2', { last: 9, label: { shell: 'ssh:pi' } })]
  await held.refresh()
  expect(held.list.map((row) => [row.key, row.host, row.name])).toEqual([
    ['d2', 'pi', null],
    ['d1', null, 'Build'],
  ])
  const id = held.open(held.list[1] as never)
  const tab = workspace.tabs.find((it) => it.id === id)
  expect(JSON.parse(tab?.doc ?? '{}')).toMatchObject({ shell: 'pwsh', key: 'd1', name: 'Build' })
  expect(held.open(held.list[1] as never)).toBe(id)
  const twin = reopened('pwsh', 'd1')
  for (const at of [0, 1]) await held.end(held.list[at] as never, { by: 'person' })
  flushSync()
  expect(workspace.tabs.filter((it) => it.id === id || it === twin)).toEqual([])
  expect(calls('pty_end').map((call) => call.args.key)).toEqual(['d2', 'd1'])
})
test('sessions let go of and left alone for a week are offered for ending, and only they end', async () => {
  const now = Date.now()
  const week = 7 * 24 * 60 * 60 * 1000
  listed = [
    one('old', { last: now - week - 1 }),
    one('fresh', { last: now - 1000 }),
    one('watched', { last: now - week - 1, clients: 1 }),
  ]
  await held.refresh()
  expect(held.idle(now).map((row) => row.key)).toEqual(['old'])
  await held.endIdle({ by: 'person' })
  expect(calls('pty_end').map((call) => call.args.key)).toEqual(['old'])
})
test('the Remote settings list every session here with where it runs and what to do with it', async () => {
  const week = 7 * 24 * 60 * 60 * 1000
  listed = [
    one('l1', { last: Date.now() - week - 1 }),
    one('r1', { label: { shell: 'ssh:pi', name: 'Deploy' }, program: null, clients: 1 }),
  ]
  tmuxListed = [{ name: 'mine', attached: true, last: 3, program: 'vim', folder: '/srv' }]
  await held.refresh()
  const card = mount(SessionsCard, { target: place })
  await vi.waitFor(() => expect(place.querySelectorAll('.session')).toHaveLength(3))
  const rows = [...place.querySelectorAll('.session')].map((row) => ({
    name: row.querySelector('.name')?.childNodes[0]?.textContent?.trim(),
    facts: [...row.querySelectorAll('.fact')].map((fact) => fact.textContent),
    chips: [...row.querySelectorAll('button')].map((button) => button.textContent),
  }))
  expect(rows[0]).toMatchObject({ name: 'Build', chips: ['Open', 'Rename', 'End'] })
  expect(rows[0]?.facts.slice(0, 4)).toEqual(['This computer', 'node', 'C:\\work', 'Detached'])
  expect(rows[1]).toMatchObject({ name: 'Deploy', chips: ['Open', 'Rename', 'End'] })
  expect(rows[1]?.facts.slice(0, 2)).toEqual(['pi', 'Open elsewhere'])
  expect(rows[2]).toMatchObject({ name: 'mine', chips: ['Open'] })
  expect(rows[2]?.facts.slice(0, 3)).toEqual(['vim', '/srv', 'Attached'])
  expect(place.querySelector('.idle')?.textContent).toContain('A session has been idle for a week')
  void unmount(card, { outro: false })
})
test('a tmux session of this computer is opened in a tab that attaches to it', async () => {
  tmuxListed = [{ name: 'mine', attached: false, last: 3, program: 'vim', folder: '/srv' }]
  await held.refresh()
  const id = held.adopt(held.tmux[0] as never)
  const tab = workspace.tabs.find((it) => it.id === id)
  expect(JSON.parse(tab?.doc ?? '{}')).toMatchObject({ shell: 'tmux:mine', name: 'mine' })
})
test('an agent lists detached sessions and names one as a tab, which opens it behind the reader', async () => {
  listed = [one('d3')]
  const caller = { agent: null } as never
  const answer = await terminalTabs.list?.({ op: 'list', kind: 'terminal' }, caller, NEVER_OVER)
  expect(answer).toMatchObject({
    ok: true,
    result: {
      sessions: [{ session: 'd3', name: 'Build', detached: true, running: true, tab: 'session:d3' }],
    },
  })
  const active = workspace.activeTabId
  const call = await heldCall({ verb: 'read_terminal', args: { tab: 'session:d3' }, caller, over: NEVER_OVER })
  const tab = workspace.tabs.find((it) => it.id === call.args.tab)
  expect(JSON.parse(tab?.doc ?? '{}')).toMatchObject({ key: 'd3' })
  expect(workspace.activeTabId).toBe(active)
  const again = await heldCall({ verb: 'read_terminal', args: { tab: 'session:d3' }, caller, over: NEVER_OVER })
  expect(again.args.tab).toBe(call.args.tab)
  await expect(
    heldCall({ verb: 'read_terminal', args: { tab: 'session:gone' }, caller, over: NEVER_OVER }),
  ).rejects.toThrow('there is no session gone')
})
