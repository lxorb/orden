import type { PickedFile } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { folderNameFor } from './folder-name'

interface Bring {
  name: string | ((format: string) => string)
  rows?: string
  read: () => Promise<{ sources?: { path: string }[] }>
}
const started = vi.hoisted((): Bring[] => [])
vi.mock('./run.svelte', () => ({
  startImport: (bring: Bring) => {
    started.push(bring)
    return Promise.resolve(null)
  },
}))
const { importing } = await import('./importing.svelte')

const picked = (name: string, inside = ''): PickedFile => ({
  name,
  webkitRelativePath: inside,
  arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
})
describe('the folder an import makes for itself', () => {
  test('is named after the file that was picked', () => {
    expect(folderNameFor([picked('Travel.enex')], 'evernote')).toBe('Travel')
    expect(folderNameFor([picked('My notes.zip')], 'markdown')).toBe('My notes')
  })
  test('is named after the file that was picked, in whatever script its name is', () => {
    expect(folderNameFor([picked('Заметки.zip')], 'obsidian')).toBe('Заметки')
    expect(folderNameFor([picked('笔记.zip')], 'obsidian')).toBe('笔记')
    expect(folderNameFor([picked('AI.zip')], 'obsidian')).toBe('AI')
  })
  test('is named after the folder that was dropped', () => {
    expect(folderNameFor([picked('2026_01_02.md', 'My graph/journals/2026_01_02.md')], 'logseq')).toBe('My graph')
  })
  test('is the app it came out of where the file name is one an exporter made up', () => {
    expect(folderNameFor([picked('Export-9f1c2d3e.zip')], 'notion')).toBe('Notion')
    expect(folderNameFor([picked('takeout-20260102.zip')], 'keep')).toBe('Google Keep')
    expect(folderNameFor([picked('backup.zip')], 'bear')).toBe('Bear')
  })
  test('keeps a name that only starts with an exporter’s word', () => {
    expect(folderNameFor([picked('Keepsakes.zip')], 'obsidian')).toBe('Keepsakes')
    expect(folderNameFor([picked('Graphic Design.zip')], 'obsidian')).toBe('Graphic Design')
    expect(folderNameFor([picked('Archived Recipes.zip')], 'obsidian')).toBe('Archived Recipes')
    expect(folderNameFor([picked('Exports Of Thought.zip')], 'obsidian')).toBe('Exports Of Thought')
  })
  test('keeps a vault’s whole name, an exporter’s word first and all', () => {
    expect(folderNameFor([picked('Graph Theory.zip')], 'obsidian')).toBe('Graph Theory')
    expect(folderNameFor([picked('Archive.zip')], 'obsidian')).toBe('Archive')
  })
  test('is the app it came out of when several files were picked', () => {
    expect(folderNameFor([picked('Work.enex'), picked('Home.enex')], 'evernote')).toBe('Evernote')
  })
  test('is what the export called itself, all but a separator kept', () => {
    expect(folderNameFor([picked('Plans: 2026.zip')], 'markdown')).toBe('Plans: 2026')
  })
})
describe('a folder picked whole', () => {
  function inFolder(path: string, words: string): PickedFile {
    const bytes = new TextEncoder().encode(words)
    return {
      name: path.split('/').pop() ?? path,
      webkitRelativePath: path,
      arrayBuffer: () => Promise.resolve(bytes.buffer),
    }
  }
  test('closes the sheet and comes in at once under its name, not in a folder inside it as well', async () => {
    importing.open = true
    await importing.take([inFolder('Vault/Home.md', 'See [[Leaf]].\n'), inFolder('Vault/Sub/Leaf.md', '# Leaf\n')])
    await vi.waitFor(() => expect(started).toHaveLength(1))
    expect([importing.open, importing.reading]).toEqual([false, false])
    const [bring] = started
    expect(typeof bring?.name === 'function' && bring.name('markdown')).toBe('Vault')
    const read = await bring?.read()
    expect(read?.sources?.map((one) => one.path)).toEqual(['Home.md', 'Sub/Leaf.md'])
  })
  test('that is a table is asked for as a table or a note for each row, and either comes in at once', async () => {
    for (const rows of ['table', 'notes'] as const) {
      started.length = 0
      importing.open = true
      await importing.take([inFolder('Books/Books.csv', 'Name\nDune\n')])
      expect([importing.open, importing.asks, started]).toEqual([true, { of: 'table', name: 'Books' }, []])
      importing.bring(rows)
      await vi.waitFor(() => expect(started.map((one) => one.rows)).toEqual([rows]))
      expect([importing.open, importing.asks]).toEqual([false, null])
    }
  })
  test('that finishes reading after the sheet was closed brings nothing', async () => {
    started.length = 0
    importing.open = true
    let resolve: (bytes: ArrayBuffer) => void = () => undefined
    const promise = new Promise<ArrayBuffer>((done) => (resolve = done))
    const slow = importing.take([{ ...inFolder('Late/Home.zip', ''), arrayBuffer: () => promise }])
    expect(importing.reading).toBe(true)
    importing.close()
    resolve(new TextEncoder().encode('# Home').buffer)
    await slow
    expect([importing.reading, importing.error, started]).toEqual([false, null, []])
  })
})
