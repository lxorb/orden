import { flushSync } from 'svelte'
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import type { EditorView } from '@orden/editor'
import { settle } from '../../../../test/effects/settle'
import { NoteDoc, Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import { mountHead } from './note-head'

let host: HTMLElement
let shut: (() => void) | null = null
afterEach(() => {
  shut?.()
  shut = null
  host.remove()
})
function headOf(reads: boolean, view?: EditorView): { note: NoteDoc; title: () => HTMLElement } {
  const note = new NoteDoc({ kind: 'note', path: null, name: 'Plan', text: '# Plan\n', dirty: false }, () => undefined)
  note.reads = reads
  host = document.createElement('div')
  document.body.append(host)
  shut = mountHead(host, { note } as unknown as Tab, view)
  flushSync()
  const title = () => {
    const found = host.querySelector<HTMLElement>('[data-title]')
    if (!found) throw new Error('no title shown')
    return found
  }
  return { note, title }
}
describe('the title of a note this account may only read (lxorb/orden-issues#1893)', () => {
  test('takes no caret: it is a heading, not editable, and no key or click can focus it', () => {
    const { title } = headOf(true, {} as EditorView)
    expect(title().textContent).toBe('Plan')
    expect(title().getAttribute('role')).toBe('heading')
    expect(title().hasAttribute('contenteditable')).toBe(false)
    expect(title().hasAttribute('tabindex')).toBe(false)
    title().focus()
    expect(document.activeElement).not.toBe(title())
  })
  test('becomes editable once the note may be written, and stops being so when it may not', () => {
    const { note, title } = headOf(false, {} as EditorView)
    expect(title().getAttribute('contenteditable')).toBe('plaintext-only')
    note.reads = true
    flushSync()
    expect(title().hasAttribute('contenteditable')).toBe(false)
    expect(title().textContent).toBe('Plan')
    note.reads = false
    flushSync()
    expect(title().getAttribute('contenteditable')).toBe('plaintext-only')
    expect(title().textContent).toBe('Plan')
  })
})
describe('the title in the reading view, which has no editor (lxorb/orden-issues#1897)', () => {
  test('is the same title, drawn as a heading that takes no caret, though the note may be written', () => {
    const { title } = headOf(false)
    expect(title().textContent).toBe('Plan')
    expect(title().getAttribute('role')).toBe('heading')
    expect(title().hasAttribute('contenteditable')).toBe(false)
  })
})
describe('a name typed while the one before is still being given', () => {
  const noteAt = (path: string) =>
    new NoteDoc({ kind: 'note', path, name: path, text: '', dirty: false }, () => undefined)
  function naming() {
    const named: [string, string][] = []
    const ends: ((refused: string | null) => void)[] = []
    vi.spyOn(workspace, 'retitle').mockImplementation((path, words) => {
      named.push([path, words])
      return new Promise((resolve) => ends.push(resolve))
    })
    const tab = new Tab(noteAt('/n/Plan.md'), 'pane')
    host = document.createElement('div')
    document.body.append(host)
    shut = mountHead(host, tab, {} as EditorView)
    flushSync()
    const title = host.querySelector<HTMLElement>('[data-title]')!
    const type = (words: string) => {
      title.focus()
      title.textContent = words
      title.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const given = (refused: string | null = null) => {
      ends.shift()!(refused)
      return settle()
    }
    type('Two')
    title.blur()
    type('Three')
    return { named, tab, title, type, given }
  }
  test('stays, and is given once the title is left', async () => {
    const { named, title, type, given } = naming()
    await given()
    expect(title.textContent).toBe('Three')
    expect(named).toEqual([['/n/Plan.md', 'Two']])
    title.blur()
    type('Four')
    title.blur()
    await given()
    expect(named.map(([, words]) => words)).toEqual(['Two', 'Three', 'Four'])
  })
  test.each(['the title left', 'the title never left'])(
    'is for its own note, though the tab shows another by then, %s',
    async (how) => {
      const { named, tab, title, given } = naming()
      if (how === 'the title left') title.blur()
      tab.note = noteAt('/n/Other.md')
      flushSync()
      expect(title.textContent).toBe('Other')
      await given()
      await given()
      expect(title.textContent).toBe('Other')
      expect(named).toEqual([
        ['/n/Plan.md', 'Two'],
        ['/n/Plan.md', 'Three'],
      ])
    },
  )
  test('keeps its note open until it is given', async () => {
    const { tab, given } = naming()
    const plan = tab.note
    workspace.opened.put(tab)
    onTestFinished(() => workspace.opened.unhold(() => true))
    await given()
    tab.note = noteAt('/n/Other.md')
    flushSync()
    expect(workspace.isShown(plan)).toBe(true)
    await given()
    expect(workspace.isShown(plan)).toBe(false)
  })
  test('says why it was refused, and the title is the old name again', async () => {
    const { title, given } = naming()
    title.blur()
    await given()
    await given('There is a Three here already')
    expect(host.querySelector('[role=status]')?.textContent).toBe('There is a Three here already')
    expect(title.textContent).toBe('Plan')
  })
  test('is for its own note, though the head has gone by then', async () => {
    const { named, given } = naming()
    shut?.()
    shut = null
    await given()
    expect(named).toEqual([
      ['/n/Plan.md', 'Two'],
      ['/n/Plan.md', 'Three'],
    ])
  })
})
