import { beforeEach, expect, test, vi } from 'vitest'
import { idle } from './settle'
import { typing } from './terminal'
import { answering, asked, calls, place, prints, spawns } from './terminal-machine'

const machine = { busy: false, here: '/home/me' as string | null }
const outside = () => {
  throw new Error('outside the spaces')
}
answering(
  {
    terminal_shells: () => [{ id: 'bash', name: 'Bash' }],
    remote_hosts: () => ({ config: [{ id: 'pi', also: [], hostname: '10.0.0.5' }], kept: {}, file: null }),
    pty_spawn: () => ({ pid: 1, fresh: true }),
    pty_busy: () => machine.busy,
    pty_folder: () => machine.here,
    read_tree: outside,
    file_stamp: outside,
  },
  'linux',
)
const { workspace } = await import('../../src/lib/workspace/src/api')
const { writeSpec } = await import('../../src/lib/terminal/src/spec')
const { sessionOf, goTo } = await import('../../src/lib/terminal/src/sessions.svelte')
const { shells } = await import('../../src/lib/terminal/src/shells.svelte')
const typed = () => calls('pty_write').map((one) => String(one.args.data))
beforeEach(() => {
  Object.assign(machine, { busy: false, here: '/home/me' })
  shells.setRestoring(true)
})
async function prompted() {
  prints('\x1b]133;A\x1b\\$ ')
  await idle(20)
}
async function shell(spec: string, key: string, spawned = true, prompt = true) {
  workspace.openUnsaved('terminal', writeSpec({ shell: spec, folder: null, key, name: null }), 'Shell')
  const tab = workspace.tabs.at(-1)
  if (!tab) throw new Error('no tab')
  await sessionOf(tab).attach(place, false)
  if (spawned) await vi.waitFor(() => expect(spawns()).not.toHaveLength(0))
  await idle(20)
  if (spawned && prompt) await prompted()
  asked.length = 0
  return tab
}
test('a shell resting at its prompt goes to the folder the explorer shows, quoted for it (#2274)', async () => {
  const tab = await shell('bash', 'k-go')
  expect(await goTo(tab.id, "/work/Plans B/it's")).toBe(true)
  await vi.waitFor(() => expect(typed()).toEqual(["cd '/work/Plans B/it'\\''s'\r"]))
})
test('a folder outside every space gets the cd too, though the app reads no file there (#2274)', async () => {
  const tab = await shell('bash', 'k-out')
  expect(await goTo(tab.id, '/etc/ssl')).toBe(true)
  await vi.waitFor(() => expect(typed()).toEqual(['cd /etc/ssl\r']))
})
test('after a program ends and its prompt comes back, the shell is sent again (#2274)', async () => {
  const tab = await shell('bash', 'k-after')
  typing('make\r')
  expect(await goTo(tab.id, '/work')).toBe(false)
  await prompted()
  expect(await goTo(tab.id, '/work')).toBe(true)
  expect(await goTo(tab.id, '/srv')).toBe(false)
  await prompted()
  expect(await goTo(tab.id, '/srv')).toBe(true)
  await idle(20)
  expect(typed()).toEqual(['make\r', 'cd /work\r', 'cd /srv\r'])
})
test('nothing is typed while a builtin or cmdlet runs inside the shell itself, with no program under it (#2274)', async () => {
  const bash = await shell('bash', 'k-read')
  typing('read name\r')
  expect(await goTo(bash.id, '/work')).toBe(false)
  typing('while true; do :; done\r')
  expect(await goTo(bash.id, '/work')).toBe(false)
  const pwsh = await shell('pwsh', 'k-sleep')
  typing('Start-Sleep 15\r')
  expect(await goTo(pwsh.id, '/work')).toBe(false)
  await prompted()
  expect(await goTo(pwsh.id, '/work')).toBe(true)
  await idle(20)
  expect(typed().at(-1)).toBe('Set-Location -LiteralPath /work\r')
})
test('a shell that has never shown a prompt mark is never typed into, whatever runs under it (#2274)', async () => {
  const tab = await shell('bash', 'k-none', true, false)
  expect(await goTo(tab.id, '/work')).toBe(false)
  await idle(20)
  expect(typed()).toEqual([])
})
test('zsh and fish, marked like the others now, get nothing while a builtin waits and the cd at their prompt (#2274)', async () => {
  for (const [spec, key] of [
    ['/bin/zsh', 'k-zsh'],
    ['/usr/bin/fish', 'k-fish'],
  ] as const) {
    const tab = await shell(spec, key)
    typing('read name\r')
    expect(await goTo(tab.id, '/work')).toBe(false)
    await prompted()
    expect(await goTo(tab.id, '/work')).toBe(true)
    await idle(20)
    expect(typed()).toEqual(['read name\r', 'cd /work\r'])
  }
})
test('nothing is typed into a shell already there, running a program or holding a half-typed line (#2274)', async () => {
  const tab = await shell('bash', 'k-stay')
  expect(await goTo(tab.id, '/home/me')).toBe(false)
  machine.busy = true
  expect(await goTo(tab.id, '/work')).toBe(false)
  machine.busy = false
  typing('git sta')
  expect(await goTo(tab.id, '/work')).toBe(false)
  typing('\x15')
  await idle(20)
  expect(typed()).toEqual(['git sta', '\x15'])
  expect(await goTo(tab.id, '/work')).toBe(true)
})
test('a remote shell is never sent anywhere, nor a tab with no shell (#2274)', async () => {
  const tab = await shell('ssh:pi', 'r-go', false)
  expect(await goTo(tab.id, '/work')).toBe(false)
  expect(await goTo('no-such-tab', '/work')).toBe(false)
  await idle(20)
  expect(typed()).toEqual([])
})
