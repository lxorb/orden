import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { SOURCE, svelte, walk } from './files'

const TREE = 'lib/sidebar/src/Tree.svelte'
const OLDER = ['lib/archive/src/Archive.svelte', 'lib/sidebar/src/Bookmarks.svelte']
const SHARED = [
  'lib/spaces/src/SharedSidebar.svelte',
  'lib/spaces/src/SharedFolder.svelte',
  'lib/spaces/src/SharedSection.svelte',
]
const components = walk(SOURCE, svelte).map((path) => ({
  name: path.slice(SOURCE.length).replace(/\\/g, '/'),
  text: readFileSync(path, 'utf8'),
}))
const NESTS =
  /(?:--(?:level|depth)\b[^;\n]*\*\s*var\(--row-indent\)|\{\s*(?:level|depth)\s*\}\s*\*\s*var\(--row-indent\)|var\(--row-indent\)\s*\*)/
const drawsNoteTree = (text: string) => text.includes('<FileMark') && NESTS.test(text)

describe('the rows of a tree of notes (lxorb/orden-issues#1955)', () => {
  test('the scan finds the sidebar tree', () => {
    expect(components.find((one) => one.name === TREE && drawsNoteTree(one.text))).toBeTruthy()
  })
  test('are drawn by the sidebar tree, and by no new copy of it', () => {
    const drawing = components.filter((one) => drawsNoteTree(one.text)).map((one) => one.name)
    expect(drawing.filter((one) => one !== TREE && !OLDER.includes(one))).toEqual([])
  })
  test('the older lists only ever go away', () => {
    for (const name of OLDER) {
      const one = components.find((component) => component.name === name)
      if (one) expect(drawsNoteTree(one.text)).toBe(true)
    }
  })
  test('a shared tree is the sidebar tree, fed what was shared', () => {
    for (const name of SHARED) {
      const text = components.find((one) => one.name === name)?.text ?? ''
      expect(text, name).toContain('treeView.shown')
      expect(text, name).toMatch(/<Tree tree=\{[^}]+\} \{host\} \/>/)
      expect(text, name).not.toContain('<FileMark')
    }
  })
})
