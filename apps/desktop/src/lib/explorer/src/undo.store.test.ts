import { beforeEach, expect, test, vi } from 'vitest'
import type { OutsideStep, OutsideTicket } from '../../file-undo/src/api'
import { memoryStorage } from '../../../../test/disk'

const files = new Map<string, string>()
const trash = new Map<string, string>()
let stuck: string | null = null
let cancelledAt: string | null = null
const asked: string[] = []
interface Pair {
  from: string
  to: string
}
function took(path: string): string {
  const words = files.get(path)
  if (words === undefined || path === stuck) throw new Error(`${path} will not go`)
  files.delete(path)
  return words
}
function put(path: string, words: string) {
  if (files.has(path)) throw new Error(`${path} is there already`)
  files.set(path, words)
}
function carried(from: string, to: string, how: unknown) {
  if (files.has(to)) throw new Error(`${to} is there already`)
  const words = took(from)
  if (how === 'copy') put(from, words)
  put(to, words)
}
function binned(path: string): OutsideTicket {
  const back = `bin ${trash.size}`
  trash.set(back, took(path))
  return { path, back, at: trash.size }
}
function unbinned({ path, back }: OutsideTicket): string[] {
  const words = trash.get(back)
  if (words === undefined || files.has(path) || path === stuck) return []
  trash.set(back, '')
  put(path, words)
  return [path]
}
const commands: Record<string, (args: Record<string, unknown>) => unknown> = {
  explorer_put: ({ pairs, how }) => {
    const done: Pair[] = []
    const failed: { path: string; why: string }[] = []
    for (const { from, to } of pairs as Pair[]) {
      if (from === cancelledAt) {
        asked.push('cancelled')
        return { done, failed, cancelled: true }
      }
      try {
        carried(from, to, how)
        done.push({ from, to })
      } catch (error) {
        failed.push({ path: from, why: String(error) })
      }
    }
    return { done, failed, cancelled: false }
  },
  explorer_trash: ({ paths }) => (paths as string[]).map(binned),
  explorer_untrash: ({ tickets }) => (tickets as OutsideTicket[]).flatMap(unbinned),
}
const invoke = (command: string, args: Record<string, unknown>) =>
  Promise.resolve().then(() => {
    if (command in commands) asked.push(command)
    return commands[command]?.(args)
  })
vi.stubGlobal('window', {
  __TAURI_INTERNALS__: { invoke },
  __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'linux' },
})
vi.stubGlobal('localStorage', memoryStorage())
await import('../../workspace-ports')
const { notices, workspace } = await import('../../workspace/src/api')
const { redoOutside } = await import('./api')
const { failed } = await notices()
const START = { '/x/m': 'new', '/y/m': 'old', '/x/c': 'copied', '/x/a': 'a', '/x/b': 'b', '/x/t': 'gone' }
const AFTER = { '/y/m': 'new', '/x/c': 'copied', '/y/c': 'copied', '/x/a': 'b', '/x/b': 'a' }
const moved = (from: string, to: string): OutsideStep => ({ op: 'moved', from, to })
const ticket = (path: string) => ({ path, back: '', at: 0 })
const GESTURE: OutsideStep[] = [
  { op: 'replaced', ticket: ticket('/y/m') },
  moved('/x/m', '/y/m'),
  { op: 'copied', from: '/x/c', to: '/y/c' },
  moved('/x/a', '/x/a 2'),
  moved('/x/b', '/x/b 2'),
  moved('/x/a 2', '/x/b'),
  moved('/x/b 2', '/x/a'),
  { op: 'trashed', ticket: ticket('/x/t') },
]
const PLACES = ['/x/m', '/y/m', '/x/c', '/y/c', '/x/a', '/x/a 2', '/x/b', '/x/b 2', '/x/t']
const now = () => Object.fromEntries(files)
const settled = () => workspace.undone.turn(() => Promise.resolve())
beforeEach(async () => {
  stuck = null
  files.clear()
  trash.clear()
  failed.dismiss()
  for (const [path, words] of Object.entries(START)) files.set(path, words)
  workspace.undone.stack = []
  workspace.undone.ahead = []
  await workspace.undone.batch(() => redoOutside(GESTURE.map((step) => ({ kind: 'outside', ...step }))))
})
async function stopped(at: string, how: string, press: () => Promise<void>) {
  if (how === 'stuck') stuck = at
  else cancelledAt = at
  asked.length = 0
  await press()
  if (asked.includes('cancelled')) expect(asked.at(-1), 'nothing goes on after Cancel').toBe('cancelled')
  const kept = [...files.values(), ...trash.values()]
  expect(kept, `nothing is lost with ${at} stuck`).toEqual(expect.arrayContaining(Object.values(START)))
  const [stood, left] = [now(), workspace.undone.last]
  if (failed.now) {
    failed.again()
    await settled()
    expect(now(), `Retry with ${at} still stuck changes nothing`).toEqual(stood)
    expect(workspace.undone.last).toEqual(left)
  }
  stuck = null
  cancelledAt = null
  if (failed.now) failed.again()
  await settled()
  expect(failed.now).toBeNull()
}
const STOPS = PLACES.flatMap((at) => ['stuck', 'cancelled'].map((how) => [at, how] as const))
test.each(STOPS)('wherever an undo or a redo stops, Retry does what is left: %s %s', async (at, how) => {
  expect(now()).toEqual(AFTER)
  await stopped(at, how, () => workspace.undoFileAction())
  expect(now()).toEqual(START)
  await stopped(at, how, () => workspace.redoFileAction())
  for (let press = 0; press < 3; press++) await workspace.redoFileAction()
  expect(now()).toEqual(AFTER)
  for (let press = 0; press < 3; press++) await workspace.undoFileAction()
  expect(now()).toEqual(START)
})
