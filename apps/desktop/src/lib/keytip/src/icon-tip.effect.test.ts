import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
const { shortcuts } = await import('../../shortcuts/src/shortcuts.svelte')
const { tip } = await import('./tips.svelte')
const made: HTMLElement[] = []
const under = new Set<Element>()
const matches: (this: Element, selector: string) => boolean = Reflect.get(Element.prototype, 'matches')
function iconButton(label: string, words = ''): HTMLButtonElement {
  const one = document.createElement('button')
  one.setAttribute('aria-label', label)
  one.innerHTML = `<svg viewBox="0 0 24 24"><path d="M4 4h16"/></svg>${words}`
  document.body.append(one)
  made.push(one)
  return one
}
async function hover(one: Element, inner: Element = one) {
  under.add(one)
  inner.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }))
  one.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
  await vi.dynamicImportSettled()
  vi.advanceTimersByTime(500)
  flushSync()
}
const shown = () => document.querySelector('[role="tooltip"] .label')?.textContent.trim() ?? null
beforeEach(() => {
  vi.useFakeTimers()
  under.clear()
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
    return selector === ':hover' ? under.has(this) : matches.call(this, selector)
  })
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
})
afterEach(() => {
  for (const one of made.splice(0)) {
    one.dispatchEvent(new PointerEvent('pointerleave'))
    one.remove()
  }
  flushSync()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
describe('a button that is only an icon (lxorb/orden-issues#1904)', () => {
  test('says its name in a tooltip, though nothing asked for one', async () => {
    const forward = iconButton('Forward')
    await hover(forward, forward.querySelector('svg') ?? forward)
    expect(shown()).toBe('Forward')
    forward.dispatchEvent(new PointerEvent('pointerleave'))
    expect(tip.shown).toBeNull()
    await hover(forward)
    expect(shown()).toBe('Forward')
  })
  test('shows the tooltip it asked for, and only that one', async () => {
    const more = iconButton('More')
    const off = shortcuts.tip('More actions')(more)
    await hover(more)
    expect(shown()).toBe('More actions')
    off()
  })
  test('with words of its own, or a title, needs none', async () => {
    await hover(iconButton('Send', 'Send'))
    expect(tip.shown).toBeNull()
    const titled = iconButton('Close')
    titled.title = 'Close'
    await hover(titled)
    expect(tip.shown).toBeNull()
  })
  test('that is a hint shows its own sentence, and no tooltip over it', async () => {
    const hint = iconButton('Only the standard rules.')
    const holder = document.createElement('span')
    holder.className = 'orden-hint'
    hint.replaceWith(holder)
    holder.append(hint)
    made.push(holder)
    await hover(hint, hint.querySelector('svg') ?? hint)
    expect(tip.shown).toBeNull()
  })
  test('shows nothing to a finger', async () => {
    const forward = iconButton('Forward')
    under.add(forward)
    forward.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' }))
    forward.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch' }))
    await vi.dynamicImportSettled()
    vi.advanceTimersByTime(500)
    expect(tip.shown).toBeNull()
  })
})
