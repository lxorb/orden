import { editorState, HeldState } from '@orden/editor'
import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { withLook } from '../../../../test/look'

const disk = vi.hoisted(() => ({ written: [] as string[], kept: new Map<string, string>() }))
const chosen = vi.hoisted((): { choose: ((files: File[]) => void) | null } => ({ choose: null }))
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
vi.mock('../../ui-controls/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../ui-controls/src/api')>()),
  chooseFiles: () => new Promise((resolve) => (chosen.choose = resolve)),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { insertPicture } = await import('./insert-picture')
const { workspace } = await import('../../workspace/src/api')
await (await (await import('../../workspace/src/api')).acrossStarting()).startAcross()
test('a picture put in a new note saves the note first, then shows in it, though another tab is in front by then', async () => {
  workspace.changeSpaces(() => [{ id: 'local', name: 'space', root: '/space' }])
  workspace.activeSpaceId = 'local'
  workspace.openBlank()
  const tab = workspace.active!
  const view = HeldState.waiting(tab.note.live, editorState({ shared: tab.note.live }))
  const putting = insertPicture(Object.assign(view, { focus: () => undefined }) as never)
  workspace.openBlank()
  const other = workspace.active!
  chosen.choose?.([new File([new Uint8Array([1])], 'shot.png', { type: 'image/png' })])
  await putting
  expect(tab.path).toBe('/space/Untitled.md')
  expect(disk.written).toContain('/space/Untitled.md')
  expect(other.id).not.toBe(tab.id)
  expect(tab.note.live.text.toString()).toMatch(/^!\[shot\]\(assets\/[0-9a-f]{16}\.png\)$/)
  expect(other.note.live.text.toString()).toBe('')
})
