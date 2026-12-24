import { describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../../workspace/src/api')
await (await (await import('../../workspace/src/api')).acrossStarting()).startAcross()
const docs = await import('./index')
const { forReader } = await import('../../platform/src/api')
async function fresh(files: Record<string, string>) {
  await workspace.writesSettled()
  disk.reset()
  disk.folders.add('/s')
  for (const [path, words] of Object.entries(files)) disk.files.set(path, words)
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 'S', name: 's', root: '/s' }])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
}
test('a note is read only by the path the gate answered, and not at all where it answered none', async () => {
  await fresh({ '/s/n.md': 'words\n' })
  await expect(docs.notes.readNote({ path: 'n.md' }, null)).rejects.toMatchObject({ code: 'no_such_note' })
  expect(await docs.notes.readNote({ path: 'n.md' }, forReader('/s/n.md'), ['text'])).toMatchObject({ text: 'words\n' })
})
describe('a draft an agent wrote in, given its place', () => {
  test('its edits go on under the file, and can be taken back', async () => {
    await fresh({})
    workspace.openBlank()
    const tab = workspace.tabs.at(-1)
    if (!tab) throw new Error('no tab')
    const agent = { id: 'orden-draft', name: 'X' }
    const at = { path: '', tab: tab.id }
    const { rev } = await docs.notes.readNote(at, null)
    await docs.notes.writeNote(agent, at, '# hello\n\nAGENT WORDS\n', rev)
    expect([...docs.tracksOf(agent.id).keys()]).toEqual([`unsaved:${tab.note.key}`])
    await workspace.save(tab, '/s', 'Kept.md')
    await workspace.writesSettled()
    expect([...docs.tracksOf(agent.id).keys()]).toEqual(['/s/Kept.md'])
    expect(await docs.undoSomeIn(agent, '/s/Kept.md', null)).toHaveLength(1)
    expect(tab.note.text).not.toContain('AGENT WORDS')
  })
})
describe('a note deleted and another made at its name', () => {
  test('the new note has a track of its own, and the old has its own back', async () => {
    await fresh({ '/s/n.md': '# n\n\nold words\n' })
    const agent = { id: 'orden-remade', name: 'X' }
    await docs.notes.editNote(agent, { path: 'n.md' }, [{ at: { quote: 'old' }, replace: 'OLD' }])
    const oldId = docs.tracksOf(agent.id).get('/s/n.md')?.ids[0]
    if (!oldId) throw new Error('no edit')
    const before = disk.files.get('/s/n.md')
    await workspace.remove('/s/n.md', false)
    expect(docs.tracksOf(agent.id).size).toBe(0)
    expect(docs.tracksAside(agent.id).map(([path]) => path)).toEqual(['/s/n.md'])
    disk.files.set('/s/n.md', '# new\n\nfresh words\n')
    await workspace.fileCame('/s/n.md', 'file', null)
    await workspace.loadTree()
    expect(docs.tracksOf(agent.id).size).toBe(0)
    await docs.notes.editNote(agent, { path: 'n.md' }, [{ at: { quote: 'fresh' }, replace: 'FRESH' }])
    const track = docs.tracksOf(agent.id).get('/s/n.md')
    const newId = track?.ids[0]
    if (!newId) throw new Error('no edit')
    expect(track.ids).toEqual([newId])
    await docs.undoSomeIn(agent, '/s/n.md', new Set([newId]))
    expect(disk.files.get('/s/n.md')).toBe('# new\n\nfresh words\n')
    await workspace.remove('/s/n.md', false)
    disk.files.set('/s/n.md', before ?? '')
    await workspace.fileCame('/s/n.md', 'file', null)
    expect(docs.tracksOf(agent.id).get('/s/n.md')?.ids).toEqual([oldId])
    await docs.undoSomeIn(agent, '/s/n.md', new Set([oldId]))
    expect(disk.files.get('/s/n.md')).toBe('# n\n\nold words\n')
  })
})
