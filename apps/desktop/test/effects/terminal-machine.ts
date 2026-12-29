import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { idle } from './settle'
import { written } from './terminal'

type Answers = Record<string, (args: Record<string, unknown>) => unknown>
let on: 'windows' | 'linux' = 'windows'
export const asked: { command: string; args: Record<string, unknown> }[] = []
const answers: Answers = {
  terminal_shells: () => [{ id: 'pwsh', name: 'PowerShell' }],
  remote_hosts: () => ({
    config: [{ id: 'pi', also: [], hostname: '10.0.0.5' }],
    kept: { own: [], about: { pi: { colour: '4' } }, order: [], groups: [] },
    file: null,
  }),
  remote_keep: ({ kept }) => kept,
  pty_spawn: () => ({ pid: 1 }),
}
export function answering(more: Answers, platform = on): void {
  Object.assign(answers, more)
  on = platform
}
vi.mock('../../src/lib/platform/src/tauri', () => ({
  isDesktop: true,
  isNative: true,
  platform: () => on,
  invoke: async (command: string, args: Record<string, unknown> = {}) => {
    asked.push({ command, args })
    return (await answers[command]?.(args)) ?? null
  },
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
export const place = document.createElement('div')
export const calls = (command: string) => asked.filter((one) => one.command === command)
export const spawns = () => calls('pty_spawn')
export const said = (message: unknown) => channels.at(-1)?.onmessage?.(message)
export const prints = (text: string) => said(Uint8Array.from(new TextEncoder().encode(text)).buffer)
export async function connected() {
  const { workspace } = await import('../../src/lib/workspace/src/api')
  const { sessionOf } = await import('../../src/lib/terminal/src/sessions.svelte')
  const { openRemote } = await import('../../src/lib/terminal/src/remote/open')
  await openRemote('pi')
  const tab = workspace.tabs.at(-1)
  if (!tab) throw new Error('no tab')
  await sessionOf(tab).attach(place, false)
  await vi.waitFor(() => expect(spawns()).toHaveLength(1))
  return tab
}
beforeEach(async () => {
  const { workspace } = await import('../../src/lib/workspace/src/api')
  asked.length = 0
  written.length = 0
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: on === 'linux' ? '/work' : 'C:\\work' }])
  workspace.activeSpaceId = 's'
  document.body.append(place)
})
afterEach(async () => {
  const { workspace } = await import('../../src/lib/workspace/src/api')
  vi.restoreAllMocks()
  workspace.tabs = []
  flushSync()
  place.remove()
  place.replaceChildren()
  await idle(20)
})
