import { expect, test, vi } from 'vitest'

import { memoryStorage } from '../../../../test/storage'
const disk = vi.hoisted(() => {
  vi.stubGlobal('__TAURI_INTERNALS__', {})
  return {
    current: null as import('../../../../test/disk').Disk | null,
    lands: null as null | (() => void),
  }
})
vi.mock('@tauri-apps/api/core', async (original) => ({
  ...(await original<object>()),
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (command === 'fresh_folder' || command === 'write_note') {
      disk.lands?.()
      disk.lands = null
    }
    return disk.current?.invoke(command, args)
  },
}))
const { Disk } = await import('../../../../test/disk')
const hard = new Disk()
disk.current = hard
const store = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(store))
const { hiddenKinds, KINDS_KEY, BASES_WORD, EXPERIMENTAL_WORD } = await import('../../gates/src/api')
const { workspace } = await import('../../workspace/src/api')
const { createDatabase } = await import('../src/api')
const ROOT = '/space'
test('a new database never writes over a folder of its name that lands after the name was picked', async () => {
  store.set(KINDS_KEY, JSON.stringify([EXPERIMENTAL_WORD, BASES_WORD]))
  hiddenKinds.restore()
  hard.folders.add(ROOT)
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: ROOT }])
  workspace.activeSpaceId = 's'
  await workspace.loadTree()
  disk.lands = () => {
    hard.folders.add(`${ROOT}/Board`)
    hard.files.set(`${ROOT}/Board/Board.md`, 'theirs')
  }
  await createDatabase(ROOT, 'Board')
  expect(hard.files.get(`${ROOT}/Board/Board.md`)).toBe('theirs')
  expect(hard.files.get(`${ROOT}/Board 2/Board 2.md`)).toContain('```base')
})
