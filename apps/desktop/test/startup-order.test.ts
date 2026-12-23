import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { memoryStorage } from './disk'
import { withLook } from './look'

let frames = 0
vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
  setTimeout(() => {
    frames += 1
    run()
  }, 0)
  return 0
})
vi.stubGlobal('requestIdleCallback', (run: () => void) => {
  setTimeout(run, 0)
  return 0
})
const NOTES = Array.from({ length: 40 }, (_, at) => `note-${at}.md`)
const row = (path: string, children?: unknown[]) => ({
  name: path.split('/').at(-1),
  path,
  is_dir: !!children,
  modified: 0,
  created: 0,
  children: children ?? [],
})
const sent: { command: string; listed: boolean; frames: number }[] = []
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isNative: true,
  invoke: withLook(async (command: string, args?: Record<string, unknown>) => {
    const { workspace } = await import('../src/lib/workspace/src/api')
    if (command !== 'write_log') sent.push({ command, listed: !!workspace.tree, frames })
    const root = typeof args?.root === 'string' ? args.root : '/space'
    if (command === 'list_spaces') return ['space', 'other'].map((name) => ({ name, path: `/${name}` }))
    if (command === 'read_tree')
      return row(
        root,
        NOTES.map((name) => row(`${root}/${name}`)),
      )
    if (command === 'read_note') return '# a note\n'
    return command === 'scan_links' ? { notes: [], files: [] } : undefined
  }),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../src/lib/workspace/src/api')
const { links } = await import('../src/lib/link-index/src/api')
const { startup } = await import('../src/lib/launch/src/api')
async function settle() {
  for (let round = 0; round < 12; round++) await new Promise((done) => setTimeout(done, 0))
}
const first = (command: string) => sent.find((one) => one.command === command)
const order = (...commands: string[]) => commands.map((one) => sent.findIndex(({ command }) => command === one))

test('a launch paints the list before it reads one note, and scans the space for links after that', async () => {
  await workspace.restore()
  await settle()
  expect(sent.filter((one) => one.frames === 0).map((one) => one.command)).toEqual(['list_spaces', 'read_tree'])
  expect(first('read_note')).toMatchObject({ listed: true, frames: 2 })
  expect(sent.filter((one) => one.command === 'read_note')).toHaveLength(1)
  expect(first('scan_links')?.listed).toBe(true)
  const at = order('read_tree', 'read_note', 'scan_links')
  expect(at).toEqual([...at].sort((a, b) => a - b))
  expect([links.rootOf(), startup.reached('rooms'), workspace.tree?.children.length]).toEqual(['/space', true, 40])
  sent.length = 0
  await workspace.selectSpace(workspace.spaces.find((one) => one.root === '/other')?.id ?? '')
  await settle()
  expect(first('scan_links')?.frames).toBeGreaterThan(first('read_tree')?.frames ?? Infinity)
  expect(links.rootOf()).toBe('/other')
})
