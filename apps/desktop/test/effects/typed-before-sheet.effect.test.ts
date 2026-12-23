import { type Component, flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import {
  hostPickerDialog,
  promptSheet,
  quickAddSheet,
  quickSheet,
  undoToastNotice,
} from '../../src/lib/surfaces/src/api'
import { keyboardDoors, latched, prompt } from '../../src/lib/ui-kit/src/api'
import Latch from './Latch.svelte'
import { settle } from './settle'

const PromptSheet = await promptSheet.ask(true)
Element.prototype.animate = () => {
  const one = { cancel: () => undefined, currentTime: 0, onfinish: () => undefined }
  void Promise.resolve().then(() => one.onfinish())
  return one as unknown as Animation
}
let stop: () => unknown
let arrive: () => void
let note: HTMLTextAreaElement
let answer: Promise<string | null>
function press(key: string) {
  const at = document.activeElement ?? document.body
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  if (!at.dispatchEvent(event) || key.length > 1) return
  if (!(at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement)) return
  at.setRangeText(key, at.selectionStart ?? 0, at.selectionEnd ?? 0, 'end')
  at.dispatchEvent(new Event('input', { bubbles: true }))
}
const type = (text: string) => Array.from(text).forEach(press)
beforeEach(() => {
  const loading = new Promise<{ default: Component }>((resolve) => {
    arrive = () => resolve({ default: PromptSheet })
  })
  const sheet = latched(() => loading)
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(Latch, { target, props: { sheet } })
  stop = () => {
    target.remove()
    return unmount(app)
  }
  note = target.querySelector('textarea')!
  note.focus()
  answer = prompt.ask({ title: 'Name', value: 'Untitled' })
  void sheet.ask()
  flushSync()
})
afterEach(() => {
  prompt.dismiss()
  return stop()
})
test('a sheet that takes the keyboard is among those fetched ahead, and a notice is not', () => {
  expect(keyboardDoors).toEqual(expect.arrayContaining([promptSheet, quickSheet, quickAddSheet, hostPickerDialog]))
  expect(keyboardDoors).not.toContain(undoToastNotice)
})
describe('what is typed after a sheet is asked for and before it is there', () => {
  test('goes into the sheet, never into the note', async () => {
    type('Pl')
    arrive()
    await settle()
    type('an')
    expect(prompt.value).toBe('Plan')
    prompt.submit()
    await expect(answer).resolves.toBe('Plan')
    expect(note.value).toBe('Words')
  })
  test('is given up with Escape, and so is the sheet', async () => {
    type('Pl')
    press('Escape')
    expect(document.activeElement).toBe(note)
    arrive()
    await expect(answer).resolves.toBeNull()
    await settle()
    expect(note.value).toBe('Words')
    expect(document.activeElement).toBe(note)
  })
})
