import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

const { prompt } = await import('../../ui-kit/src/api')
const PromptSheet = (await import('./PromptSheet.svelte')).default
let target: HTMLElement
let close: (() => void) | undefined
beforeEach(() => {
  target = document.createElement('div')
  document.body.append(target)
  close = (() => {
    const shown = mount(PromptSheet, { target, intro: false })
    return () => void unmount(shown)
  })()
})
afterEach(() => {
  prompt.dismiss()
  close?.()
  target.remove()
})
const MANY = Array.from({ length: 300 }, (_, at) => ({
  id: `app-${String(at)}`,
  label: `Application ${String(at).padStart(3, '0')}`,
}))
function field(): HTMLInputElement {
  const found = target.querySelector('input')
  if (!found) throw new Error('no field')
  return found
}
function press(key: string, times = 1) {
  for (let at = 0; at < times; at++) {
    field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    flushSync()
  }
}
describe('a find with many answers', () => {
  test('reaches every one of them, with only a window of rows in the page', async () => {
    const picked = prompt.find('app', { title: 'What does it run?', options: MANY })
    flushSync()
    const drawn = () => target.querySelectorAll('li[data-row]').length
    expect(drawn()).toBeGreaterThan(0)
    expect(drawn()).toBeLessThan(40)
    press('PageDown', 50)
    press('ArrowUp')
    const at = target.querySelector('.found-row.at')
    expect(at?.textContent.trim()).toBe('Application 298')
    expect(drawn()).toBeLessThan(40)
    target.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
    expect(await picked).toBe('app-298')
  })
  test('narrows as it is typed into, and the cursor starts at the top again', async () => {
    const picked = prompt.find('app', { title: 'What does it run?', options: MANY })
    flushSync()
    press('ArrowDown', 5)
    field().value = '250'
    field().dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(target.querySelector('.found-row.at')?.textContent.trim()).toBe('Application 250')
    target.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
    expect(await picked).toBe('app-250')
  })
})
describe('a confirm that can be told not to ask again', () => {
  const buttons = () => [...target.querySelectorAll<HTMLButtonElement>('.row button')]
  test('has its tick, Cancel and a red confirm button the keyboard starts on', async () => {
    const answer = prompt.confirmTicking('app', {
      title: 'Delete 5 files?',
      confirmLabel: 'Delete',
      danger: true,
      lands: true,
      tick: "Don't ask again",
    })
    flushSync()
    expect(buttons().map((one) => one.textContent.trim())).toEqual(['Cancel', 'Delete'])
    expect(buttons()[1]?.classList.contains('is-danger')).toBe(true)
    expect(document.activeElement).toBe(buttons()[1])
    target.querySelector<HTMLInputElement>('.row input[type=checkbox]')?.click()
    buttons()[1]?.click()
    expect(await answer).toEqual({ ticked: true })
  })
  test('a plain confirm has no tick', () => {
    void prompt.confirm('app', { title: 'Sure?' })
    flushSync()
    expect(target.querySelector('.row input')).toBeNull()
  })
})
