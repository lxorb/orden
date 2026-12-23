import { beforeEach, describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

const { files } = disk
vi.mock('../../platform/src/tauri', (original) => machine(original, { isDesktop: false, isNative: false }))
const { putBack } = await import('./undoing')
const ws = {
  puttingBack: (_path: string, _kind: string, run: () => Promise<void>) => run(),
  fileCame: () => Promise.resolve(),
}
beforeEach(() => disk.reset())
describe('a delete undone in the browser after a note took its name', () => {
  test('puts the old note back beside the new one, which keeps its words', async () => {
    files.set('/s/Plan.md', '# Plan\nwritten today\n')
    const at = await putBack(ws, { kind: 'delete', path: '/s/Plan.md', content: '# Plan\nold\n' })
    expect(at).toBe('/s/Plan 2.md')
    expect(files.get('/s/Plan.md')).toBe('# Plan\nwritten today\n')
    expect(files.get('/s/Plan 2.md')).toBe('# Plan\nold\n')
  })
})
