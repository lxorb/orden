import { beforeEach, describe, expect, test, vi } from 'vitest'
import { freshOf, withTook } from '../../../../test/look'

const files = new Map<string, string>()
vi.mock('../../platform/src/tauri', () => ({
  isNative: false,
  platform: () => 'linux',
  joinPath: (dir: string, rest: string) => `${dir}/${rest}`,
  invoke: withTook((command: string, args?: Record<string, unknown>) => {
    const path = typeof args?.path === 'string' ? args.path : ''
    if (command === 'file_stamp') return Promise.resolve(null)
    if (command === 'path_exists') return Promise.resolve(files.has(path))
    if (command === 'read_note') {
      const held = files.get(path)
      return held === undefined ? Promise.reject(new Error('no such note')) : Promise.resolve(held)
    }
    if (command === 'read_asset') return Promise.reject(new Error('no such asset'))
    const content = typeof args?.content === 'string' ? args.content : ''
    if (command === 'write_note' && freshOf(args) !== undefined) {
      const at = files.has(path) ? path.replace(/\.md$/, ' 2.md') : path
      files.set(at, content)
      return Promise.resolve(at.slice(at.lastIndexOf('/') + 1))
    }
    if (command === 'write_note') files.set(path, content)
    return Promise.resolve(undefined)
  }),
}))
const { putBack } = await import('./undoing')
const ws = {
  puttingBack: async (was: string, _kind: string, _back: string | null, run: (path: string) => Promise<unknown>) => {
    await run(was)
  },
  fileCame: () => Promise.resolve(),
}
beforeEach(() => files.clear())
describe('a delete undone in the browser after a note took its name', () => {
  test('puts the old note back beside the new one, which keeps its words', async () => {
    files.set('/s/Plan.md', '# Plan\nwritten today\n')
    const at = await putBack(ws, { kind: 'delete', path: '/s/Plan.md', content: '# Plan\nold\n' })
    expect(at).toBe('/s/Plan 2.md')
    expect(files.get('/s/Plan.md')).toBe('# Plan\nwritten today\n')
    expect(files.get('/s/Plan 2.md')).toBe('# Plan\nold\n')
  })
})
