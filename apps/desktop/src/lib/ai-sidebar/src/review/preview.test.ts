import { describe, expect, test } from 'vitest'
import { previewOf } from './preview'

const spaces = [{ id: 's1', name: 'Work', root: '/work' }]
const words = (notes: Record<string, string>) => (path: string) => Promise.resolve(notes[path] ?? null)
describe('the change a write that asked would make', () => {
  test('is the edit worked out the way the write works it out', async () => {
    const shown = await previewOf(
      'edit_note',
      { path: 'Plan', edits: [{ at: { quote: 'two' }, replace: 'TWO' }] },
      spaces,
      's1',
      words({ '/work/Plan.md': 'one\ntwo\nthree' }),
    )
    expect(shown?.path).toBe('Plan.md')
    expect(shown?.rows.filter((row) => row.change !== 'same')).toEqual([
      expect.objectContaining({ change: 'removed', text: 'two' }),
      expect.objectContaining({ change: 'added', text: 'TWO' }),
    ])
  })
  test('is what Claude Code’s own edit takes out and puts in (lxorb/orden-issues#3366)', async () => {
    const file_path = '/work/src/app.ts'
    const changes = async (name: string, args: Record<string, string>) =>
      (await previewOf(name, { file_path, ...args }, spaces, 's1', words({})))?.rows.map((row) => row.change)
    expect(await changes('Edit', { old_string: 'two', new_string: 'TWO' })).toEqual(['removed', 'added'])
    expect(await changes('Write', { content: 'a\nb' })).toEqual(['added', 'added'])
  })
  test('is a new note’s every line, in the space it names', async () => {
    const shown = await previewOf(
      'mcp__orden__create_note',
      { path: 'New', space: 'Work', content: 'a\nb' },
      spaces,
      undefined,
      words({}),
    )
    expect(shown?.rows.map((row) => row.change)).toEqual(['added', 'added'])
  })
  test('is of the space it names, in whatever case, the way the call finds it', async () => {
    const two = [...spaces, { id: 's2', name: 'Home', root: '/home' }]
    const shown = await previewOf(
      'edit_note',
      { path: 'Plan', space: 'home', edits: [{ at: { quote: 'two' }, replace: 'TWO' }] },
      two,
      's1',
      words({ '/work/Plan.md': 'nothing here', '/home/Plan.md': 'one\ntwo' }),
    )
    expect(shown?.rows.filter((row) => row.change !== 'same')).toEqual([
      expect.objectContaining({ change: 'removed', text: 'two' }),
      expect.objectContaining({ change: 'added', text: 'TWO' }),
    ])
  })
  test('is nothing for a call it cannot work out', async () => {
    const said = words({ '/work/Plan.md': 'one' })
    expect(await previewOf('set_task', { path: 'Plan' }, spaces, 's1', said)).toBeNull()
    expect(
      await previewOf(
        'edit_note',
        { path: 'Plan', edits: [{ at: { quote: 'zzz' }, replace: 'x' }] },
        spaces,
        's1',
        said,
      ),
    ).toBeNull()
    expect(await previewOf('edit_note', { tab: 't1', path: 'x' }, spaces, 's1', said)).toBeNull()
  })
  test('is nothing for a note shut to agents, and reads none of it', async () => {
    const { protection } = await import('../../../protect/src/api')
    const read: string[] = []
    const said = (path: string) => {
      read.push(path)
      return Promise.resolve('secret')
    }
    protection.set('/work', '/work/Diary.md', 'password')
    try {
      const args = { path: 'Diary', content: 'new words' }
      expect(await previewOf('write_note', args, spaces, 's1', said)).toBeNull()
      expect(read).toEqual([])
    } finally {
      protection.set('/work', '/work/Diary.md', null)
    }
  })
})
