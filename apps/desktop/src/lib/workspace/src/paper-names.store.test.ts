import { beforeEach, describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original))
disk.folds = true
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./api')
const ROOT = '/space'
describe('a notebook’s name', () => {
  beforeEach(async () => {
    disk.reset()
    disk.files.set(`${ROOT}/Report.pages.pdf`, '%PDF-1.7\n')
    workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: ROOT }])
    workspace.activeSpaceId = 's'
    workspace.tabs = []
    await workspace.loadTree()
  })
  test('is taken where its paper would land on a PDF already there', () => {
    expect(workspace.freeName(ROOT, 'Report.pages')).toBe('Report 2.pages')
  })
  test('and only a notebook’s is', () => {
    expect(workspace.freeName(ROOT, 'Report.md')).toBe('Report.md')
  })
})
