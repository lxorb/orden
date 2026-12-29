import { SpaceRoles } from '../../../../test/roles'
import { beforeEach, describe, expect, test, vi } from 'vitest'
const readOnly = new SpaceRoles()

const THEIRS = { id: 'theirs', name: 'Theirs', root: '/theirs' }
const MINE = { id: 'mine', name: 'Mine', root: '/mine' }
const NOTES = { id: 'notes', name: 'Notes', root: '/notes' }
const held = vi.hoisted((): { spaces: { id: string; name: string; root: string }[] } => ({ spaces: [] }))
const opened = vi.hoisted((): [string, string, string | null][] => [])
const storedFor = vi.hoisted((): string[] => [])
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    get spaces() {
      return held.spaces
    },
    get activeSpace() {
      return held.spaces[0] ?? null
    },
    adoptSpace: () => {
      held.spaces.push(NOTES)
      return Promise.resolve(NOTES.root)
    },
    loadTree: () => Promise.resolve(),
    openWords: (name: string, doc: string, home: string | null) => void opened.push([name, doc, home]),
  },
  storeBeside: (_: ArrayBuffer, notePath: string, name: string) => {
    storedFor.push(notePath)
    return Promise.resolve(`assets/${name}`)
  },
}))
vi.mock('./document', () => ({
  importDocument: () =>
    Promise.resolve({
      name: 'Report.md',
      markdown: '![a dot](media/rId20.png)\n',
      pictures: [{ link: 'media/rId20.png', data: 'AQID' }],
    }),
}))
const { importing } = await import('./importing.svelte')
beforeEach(() => {
  readOnly.clear()
  readOnly.add(THEIRS.root)
  opened.length = 0
  storedFor.length = 0
})
describe('a document read by pandoc', () => {
  test.each([
    ["while a space shared to be read is open, in the reader's own", [THEIRS, MINE], MINE],
    ['with no space yet, in the one made for it', [], NOTES],
  ])('keeps its pictures with the note: %s', async (_, spaces, home) => {
    held.spaces = [...spaces]
    await importing.readWithPandoc()
    expect(storedFor).toEqual([`${home.root}/Report.md`])
    expect(opened).toEqual([
      ['Report.md', expect.stringMatching(/^!\[a dot\]\(assets\/[0-9a-f]{16}\.png\)\n$/), home.id],
    ])
  })
})
