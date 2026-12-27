import { type Component, flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  hostPickerDialog,
  promptSheet,
  quickAddSheet,
  quickSheet,
  undoToastNotice,
} from '../../src/lib/surfaces/src/api'
import { keyboardDoors, latched, prompt, surfaceLoaded } from '../../src/lib/ui-kit/src/api'
import Latch from './Latch.svelte'
import { elapse, settle } from './settle'

const PromptSheet = await promptSheet.warm()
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
describe('what is pressed after a list is asked for whose state is still on its way', () => {
  let here: () => void
  let heard: string[]
  let list: HTMLElement
  const ask = () =>
    void surfaceLoaded(() => new Promise<void>((resolve) => (here = resolve))).then(() => {
      document.body.append(list)
      list.focus()
    })
  beforeEach(async () => {
    arrive()
    prompt.dismiss()
    await settle()
    note.focus()
    heard = []
    list = document.createElement('div')
    list.tabIndex = -1
    list.addEventListener('keydown', ({ key }) => heard.push(key))
  })
  afterEach(() => list.remove())
  test('reaches the list in order, and nothing of it the note', async () => {
    ask()
    ;['ArrowDown', 'r', 'Enter'].forEach(press)
    here()
    await settle()
    expect(heard).toEqual(['ArrowDown', 'r', 'Enter'])
    expect(note.value).toBe('Words')
  })
  test('is given up with Escape, and so is the list', async () => {
    ask()
    press('ArrowDown')
    press('Escape')
    expect(document.activeElement).toBe(note)
    here()
    await settle()
    expect(list.isConnected).toBe(false)
    expect(document.activeElement).toBe(note)
  })
  test('is forgotten when the list comes only at a second try', async () => {
    vi.useFakeTimers()
    let tries = 0
    const missed = new TypeError('Failed to fetch dynamically imported module')
    const asked = surfaceLoaded(() => (tries++ ? Promise.resolve() : Promise.reject(missed))).then(() => {
      document.body.append(list)
      list.focus()
    })
    press('Enter')
    await elapse(0)
    expect(document.activeElement).toBe(note)
    await elapse(800)
    vi.useRealTimers()
    await asked
    await settle()
    expect(document.activeElement).toBe(list)
    expect(heard).toEqual([])
  })
  test('is the note’s again when the list does not arrive', async () => {
    const asked = surfaceLoaded(() => Promise.reject(new Error('gone')))
    expect(document.activeElement).not.toBe(note)
    await expect(asked).rejects.toThrow('gone')
    expect(document.activeElement).toBe(note)
  })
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
