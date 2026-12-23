import { beforeEach, describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original))
disk.folds = true
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./api')
const ROOT = '/space'
describe('a PDF’s name', () => {
  beforeEach(async () => {
    disk.reset()
    disk.files.set(`${ROOT}/Report.pages`, '{}')
    workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: ROOT }])
    workspace.activeSpaceId = 's'
    workspace.tabs = []
    await workspace.loadTree()
  })
  test('is taken where a notebook would take the PDF for its paper', () => {
    expect(workspace.freeName(ROOT, 'Report.pages.pdf')).toBe('Report.pages 2.pdf')
  })
  test('and only where that note is', () => {
    expect(workspace.freeName(ROOT, 'Lecture.pages.pdf')).toBe('Lecture.pages.pdf')
  })
})
