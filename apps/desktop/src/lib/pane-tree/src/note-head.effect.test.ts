import { flushSync } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import type { EditorView } from '@orden/editor'
import { NoteDoc, type Tab } from '../../documents/src/api'
import { mountHead } from './note-head'

let host: HTMLElement
let shut: (() => void) | null = null
afterEach(() => {
  shut?.()
  shut = null
  host.remove()
})
function headOf(
  reads: boolean,
  view: EditorView | null = {} as EditorView,
): { note: NoteDoc; title: () => HTMLElement } {
  const note = new NoteDoc({ kind: 'note', path: null, name: 'Plan', text: '# Plan\n', dirty: false }, () => undefined)
  note.reads = reads
  host = document.createElement('div')
  document.body.append(host)
  shut = mountHead(host, view, { note } as unknown as Tab)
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
    const { title } = headOf(true)
    expect(title().textContent).toBe('Plan')
    expect(title().getAttribute('role')).toBe('heading')
    expect(title().hasAttribute('contenteditable')).toBe(false)
    expect(title().hasAttribute('tabindex')).toBe(false)
    title().focus()
    expect(document.activeElement).not.toBe(title())
  })
  test('becomes editable once the note may be written, and stops being so when it may not', () => {
    const { note, title } = headOf(false)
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
    const { title } = headOf(false, null)
    expect(title().textContent).toBe('Plan')
    expect(title().getAttribute('role')).toBe('heading')
    expect(title().hasAttribute('contenteditable')).toBe(false)
  })
})
