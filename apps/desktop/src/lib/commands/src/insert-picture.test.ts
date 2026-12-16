import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { withLook } from '../../../../test/look'

const disk = vi.hoisted(() => ({ written: [] as string[], kept: new Map<string, string>() }))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  invoke: withLook((command: string, args?: { path?: string; name?: string; content?: string }) => {
    if (command === 'write_note') disk.written.push(args?.path ?? '')
    if (command === 'write_note') disk.kept.set(args?.path ?? '', args?.content ?? '')
    if (command === 'read_note') return Promise.resolve(disk.kept.get(args?.path ?? '') ?? '')
    if (command === 'save_asset') return Promise.resolve(`assets/${args?.name ?? ''}`)
    if (command === 'path_exists') return Promise.resolve(false)
    return Promise.resolve(undefined)
  }),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { putPicture } = await import('./insert-picture')
const { workspace } = await import('../../workspace/src/api')
await (await (await import('../../workspace/src/api')).acrossStarting()).startAcross()
test('a picture put in a new note saves the note first, then shows in it', async () => {
  workspace.spaces = [{ id: 'local', name: 'space', root: '/space' }]
  workspace.activeSpaceId = 'local'
  workspace.openBlank()
  const tab = workspace.active!
  const typed: string[] = []
  const view = {
    state: { selection: { main: { from: 0, to: 0 } } },
    dispatch: (spec: { changes: { insert: string } }) => typed.push(spec.changes.insert),
    focus: () => undefined,
  }
  await putPicture(view as never, new File([new Uint8Array([1])], 'shot.png', { type: 'image/png' }))
  expect(tab.path).toBe('/space/Untitled.md')
  expect(disk.written).toContain('/space/Untitled.md')
  expect(typed).toEqual([expect.stringMatching(/^!\[shot\]\(assets\/[0-9a-f]{16}\.png\)$/)])
})
