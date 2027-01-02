import { onceLoaded, pressLoaded, registerCommand, runCommand } from '@orden/contracts'
import { type Component, flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  hostPickerDialog,
  promptSheet,
  quickAddSheet,
  quickSheet,
  undoToastNotice,
} from '../../src/lib/surfaces/src/api'
import { keyboardDoors, latched, prompt } from '../../src/lib/ui-kit/src/api'
import Latch from './Latch.svelte'
import Part from './Part.svelte'
import { after, elapse } from './settle'

const PromptSheet = await promptSheet.warm()
Element.prototype.animate = () => {
  const one = { cancel: () => undefined, currentTime: 0, onfinish: () => undefined }
  void Promise.resolve().then(() => one.onfinish())
  return one as unknown as Animation
}
const FETCH = 50
const fetched = <T>(one: T) => new Promise<T>((come) => void after(FETCH, () => come(one)))
let stop: () => unknown
let note: HTMLTextAreaElement
let list: HTMLElement
let heard: string[]
function press(key: string) {
  const at = document.activeElement ?? document.body
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  if (!at.dispatchEvent(event) || key.length > 1) return
  if (!(at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement)) return
  at.setRangeText(key, at.selectionStart ?? 0, at.selectionEnd ?? 0, 'end')
  at.dispatchEvent(new Event('input', { bubbles: true }))
}
function showList() {
  document.body.append(list)
  list.focus()
}
beforeEach(() => {
  vi.useFakeTimers()
  heard = []
  list = document.createElement('div')
  list.tabIndex = -1
  list.addEventListener('keydown', ({ key }) => heard.push(key))
})
afterEach(async () => {
  prompt.dismiss()
  await elapse(FETCH)
  list.remove()
  await stop()
  vi.useRealTimers()
})
function page(Sheet = PromptSheet as Component, typed = true) {
  const sheet = latched<Component>(() => fetched({ default: Sheet }), false, true, typed)
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(Latch, { target, props: { sheet } })
  stop = () => {
    target.remove()
    return unmount(app)
  }
  note = target.querySelector('textarea')!
  note.focus()
  return {
    sheet,
    ask: () => {
      const answer = prompt.ask('app', { title: 'Name', value: 'Untitled', confirmLabel: 'Save' })
      void sheet.ask(() => prompt.dismiss())
      flushSync()
      return answer
    },
  }
}
test('a sheet that takes the keyboard is among those fetched ahead, and a notice is not', () => {
  page()
  expect(keyboardDoors).toEqual(expect.arrayContaining([promptSheet, quickSheet, quickAddSheet, hostPickerDialog]))
  expect(keyboardDoors).not.toContain(undoToastNotice)
})
describe('the key that follows a press whose code is here', () => {
  test.each(['press', 'command'])('reaches the list the %s shows, not the note', async (by) => {
    page()
    const code = onceLoaded(() => fetched(showList))
    const forget = registerCommand('list.show', code)
    void code()
    await elapse(FETCH)
    after(0, () => press('r'))
    void (by === 'press' ? pressLoaded(code).then((show) => show()) : runCommand('list.show'))
    await elapse(0)
    expect([heard, note.value]).toEqual([['r'], 'Words'])
    forget()
  })
  test('reaches the sheet the press shows, not the note', async () => {
    const { ask, sheet } = page()
    void sheet.warm()
    await elapse(FETCH)
    after(0, () => press('P'))
    const answer = ask()
    await elapse(0)
    expect([prompt.value, note.value]).toEqual(['P', 'Words'])
    prompt.submit()
    await expect(answer).resolves.toBe('P')
  })
})
describe('what is typed while the code of a press is still on its way', () => {
  async function types(words: string) {
    for (const one of words) {
      await elapse(0)
      press(one)
    }
  }
  test('is in the field of the sheet, in place of what was picked there', async () => {
    const { ask } = page()
    const answer = ask()
    await types('Pla')
    await elapse(FETCH)
    await types('n')
    expect([prompt.value, note.value]).toEqual(['Plan', 'Words'])
    prompt.submit()
    await expect(answer).resolves.toBe('Plan')
  })
  test('is there as well when the press first loads the code that asks for the sheet', async () => {
    const { ask } = page()
    let front: Element | null = null
    const code = () =>
      fetched(() => {
        front = document.activeElement
        void ask()
      })
    const forget = registerCommand('sheet.show', code, 'typed')
    void runCommand('sheet.show')
    await types('Pl')
    await elapse(FETCH)
    await types('an')
    await elapse(FETCH)
    expect([front, prompt.value, note.value]).toEqual([note, 'Plan', 'Words'])
    forget()
  })
  test('goes where the person went since, and what was typed before is not put there', async () => {
    void page().ask()
    await types('P')
    note.focus()
    await types('!')
    await elapse(FETCH)
    expect([note.value, prompt.value]).toEqual(['!Words', 'Untitled'])
  })
  test('waits for the last of two presses', async () => {
    const { ask } = page()
    const forget = registerCommand('nothing.show', () => fetched(() => undefined), 'typed')
    void runCommand('nothing.show')
    await elapse(FETCH / 2)
    void ask()
    await elapse(FETCH / 2)
    await types('P')
    await elapse(FETCH)
    expect([prompt.value, note.value]).toEqual(['P', 'Words'])
    forget()
  })
  test.each([
    ['is not put back into the field it was asked from', true, 'Words'],
    ['stays in the field it was asked from when the layer takes no words', false, 'WordsP'],
  ])('%s', async (_, typed, kept) => {
    const { sheet } = page(Part, typed)
    note.setSelectionRange(5, 5)
    void sheet.ask()
    await types('P')
    expect(document.activeElement === note).toBe(!typed)
    await elapse(FETCH)
    expect([document.activeElement, note.value]).toEqual([note, kept])
  })
  test('is forgotten when no field comes, and the keyboard is back', async () => {
    page()
    const forget = registerCommand('nothing.show', () => fetched(() => undefined), 'typed')
    void runCommand('nothing.show')
    await types('P')
    await elapse(FETCH)
    expect([document.activeElement, note.value, document.querySelector('body > .orden-said')]).toEqual([
      note,
      'Words',
      null,
    ])
    forget()
  })
})
describe('Escape while the code of a press is still on its way', () => {
  test('gives up the list', async () => {
    page()
    const asked = pressLoaded(onceLoaded(() => fetched(showList))).then((show) => show())
    press('Escape')
    await expect(asked).rejects.toThrow('pressed')
    await elapse(FETCH)
    expect([list.isConnected, document.activeElement]).toEqual([false, note])
  })
  test('gives up the sheet', async () => {
    const { ask } = page()
    const answer = ask()
    press('Escape')
    await expect(answer).resolves.toBeNull()
    await elapse(FETCH)
    expect([note.value, document.querySelector('[role="dialog"]')]).toEqual(['Words', null])
  })
  test('gives up the sheet, and the keyboard stays where the person went since', async () => {
    void page().ask()
    press('Escape')
    showList()
    await elapse(FETCH)
    expect(document.activeElement).toBe(list)
  })
  test('is undone by a second press', async () => {
    const { ask } = page()
    void ask()
    press('Escape')
    void ask()
    await elapse(FETCH)
    press('P')
    expect(prompt.value).toBe('P')
  })
})
