import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { computed } from '../../../../test/effects/runes.svelte'
import { elapse } from '../../../../test/effects/settle'

vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
const held = vi.hoisted(() => ({ front: null as Promise<boolean> | null }))
vi.mock('../../platform/src/api', () => ({ windowInFront: () => held.front ?? Promise.resolve(document.hasFocus()) }))
const { shortcuts } = await import('../../shortcuts/src/shortcuts.svelte')
const { pointerToPage, POINTING, viewport } = await import('../../ui-kit/src/api')
const { tip } = await import('./tips.svelte')
const under = new Set<Element>()
const matches: (this: Element, selector: string) => boolean = Reflect.get(Element.prototype, 'matches')
const offs: (() => void)[] = []
function button(label: string, id: string | null) {
  const one = document.createElement('button')
  document.body.append(one)
  offs.push(shortcuts.tip(label, id)(one))
  return one
}
function icon(label: string, words = '') {
  const one = document.createElement('button')
  one.setAttribute('aria-label', label)
  one.innerHTML = `<svg viewBox="0 0 24 24"><path d="M4 4h16"/></svg>${words}`
  document.body.append(one)
  return one
}
async function hover(one: Element, pointerType = 'mouse', rest = 500) {
  under.add(one)
  const inner = one.querySelector('svg') ?? one
  inner.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType }))
  one.dispatchEvent(new PointerEvent('pointerenter', { pointerType }))
  await elapse(rest)
}
const leave = (one: Element) => one.dispatchEvent(new PointerEvent('pointerleave'))
const shown = () => {
  const drawn = document.querySelector('[role="tooltip"]')
  return (
    tip.shown &&
    [drawn?.querySelector('.label'), ...(drawn?.querySelectorAll('kbd') ?? [])].map((one) => one?.textContent)
  )
}
beforeEach(() => {
  vi.useFakeTimers()
  under.clear()
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
    return selector === ':hover' ? under.has(this) : matches.call(this, selector)
  })
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
})
afterEach(() => {
  for (const off of offs.splice(0)) off()
  for (const one of document.querySelectorAll('button, .orden-hint')) {
    leave(one)
    one.remove()
  }
  flushSync()
  vi.useRealTimers()
  vi.restoreAllMocks()
  shortcuts.choose({ id: 'default', keys: {} })
})
describe('a tooltip with a shortcut', () => {
  test('shows the name and one cap a key after a short rest, and goes when the pointer leaves', async () => {
    const back = button('Back', 'app.back')
    await hover(back, 'mouse', 100)
    expect(shown()).toBeNull()
    await elapse(400)
    expect(shown()).toEqual(['Back', 'Alt', '←'])
    leave(back)
    expect(shown()).toBeNull()
  })
  test('says the key the reader chose, and only the name where nothing holds a key', async () => {
    shortcuts.set('app.back', 'Mod-Shift-b')
    const back = button('Back', 'app.back')
    await hover(back)
    expect(shown()).toEqual(['Back', 'Ctrl', 'Shift', 'B'])
    leave(back)
    shortcuts.set('app.back', null)
    await hover(back)
    expect(shown()).toEqual(['Back'])
  })
  test('names its keys to a screen reader the way ARIA writes them', () => {
    const aria = (id: string | null) => button('Any', id).getAttribute('aria-keyshortcuts')
    expect([aria('app.back'), aria('app.settings'), aria(null)]).toEqual(['Alt+ArrowLeft', 'Control+,', null])
  })
  test('never shows on a touch screen', async () => {
    vi.spyOn(viewport, 'touch', 'get').mockReturnValue(true)
    await hover(button('Back', 'app.back'))
    expect(shown()).toBeNull()
  })
  test('shows for the keyboard, but not where a menu closed by the mouse gave the keyboard back', async () => {
    const back = button('Back', 'app.back')
    document.documentElement.setAttribute(POINTING, '')
    back.focus()
    await vi.dynamicImportSettled()
    expect(shown()).toBeNull()
    back.blur()
    document.documentElement.removeAttribute(POINTING)
    back.focus()
    flushSync()
    expect(shown()?.[0]).toBe('Back')
  })
  test('leaves no listener behind once its button goes', async () => {
    const back = button('Back', 'app.back')
    offs.pop()?.()
    await hover(back)
    expect(shown()).toBeNull()
  })
  test('stays while the pointer stays, and a move inside it does not end it', async () => {
    const back = button('Back', 'app.back')
    await hover(back)
    document.dispatchEvent(new MouseEvent('mouseout', { relatedTarget: back }))
    await elapse(1000)
    expect(shown()?.[0]).toBe('Back')
  })
  test('never shows when the pointer was gone before the rest was over, with no leave heard', async () => {
    const back = button('Back', 'app.back')
    await hover(back, 'mouse', 0)
    under.delete(back)
    await elapse(500)
    expect(shown()).toBeNull()
  })
  test.each<[string, (over: HTMLElement) => void]>([
    ['the pointer leaves the window', () => document.dispatchEvent(new MouseEvent('mouseout'))],
    ['the window loses focus', () => window.dispatchEvent(new Event('blur'))],
    ['something scrolls', () => document.body.dispatchEvent(new Event('scroll'))],
    ['the wheel turns', () => document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))],
    [
      'the window is hidden',
      () => {
        vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
        document.dispatchEvent(new Event('visibilitychange'))
      },
    ],
    [
      'focus leaves a button Svelte takes away, with no state write inside a drawing',
      (over) => computed(() => over.dispatchEvent(new FocusEvent('focusout')))(),
    ],
  ])('goes at once when %s', async (_what, happen) => {
    const back = button('Back', 'app.back')
    await hover(back)
    expect(shown()?.[0]).toBe('Back')
    happen(back)
    expect(shown()).toBeNull()
  })
  test.each<[string, (over: Element) => void]>([
    ['the pointer moves onto a page or terminal that swallows its events', (over) => void under.delete(over)],
    ['the window loses focus without telling', () => vi.spyOn(document, 'hasFocus').mockReturnValue(false)],
    ['its button is taken away', (over) => over.remove()],
  ])('goes soon when %s', async (_what, happen) => {
    const back = button('Back', 'app.back')
    await hover(back)
    happen(back)
    await elapse(250)
    expect(shown()).toBeNull()
  })
})
describe('a button that is only an icon (lxorb/orden-issues#1904)', () => {
  test('says its name in a tooltip, though nothing asked for one', async () => {
    const forward = icon('Forward')
    await hover(forward)
    expect(shown()).toEqual(['Forward'])
    leave(forward)
    expect(shown()).toBeNull()
    await hover(forward)
    expect(shown()).toEqual(['Forward'])
  })
  test('shows the tooltip it asked for, and only that one', async () => {
    const more = icon('More')
    offs.push(shortcuts.tip('More actions')(more))
    await hover(more)
    expect(shown()).toEqual(['More actions'])
  })
  test('needs none with words of its own, or a title, or as a hint that shows its own sentence', async () => {
    await hover(icon('Send', 'Send'))
    const titled = icon('Close')
    titled.title = 'Close'
    await hover(titled)
    const hint = icon('Only the standard rules.')
    const holder = document.createElement('span')
    holder.className = 'orden-hint'
    hint.replaceWith(holder)
    holder.append(hint)
    await hover(hint)
    expect(shown()).toBeNull()
  })
  test('shows nothing to a finger', async () => {
    await hover(icon('Forward'), 'touch')
    expect(shown()).toBeNull()
  })
})
test('shows while a web page has the keyboard, as long as the window is in front', async () => {
  onTestFinished(() => {
    held.front = null
  })
  vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  held.front = Promise.resolve(true)
  const reload = button('Reload', 'web.reload')
  await hover(reload)
  await elapse(250)
  expect(shown()?.[0]).toBe('Reload')
  held.front = Promise.resolve(false)
  await elapse(250)
  expect(shown()).toBeNull()
  await hover(reload)
  await elapse(250)
  expect(shown()).toBeNull()
})
test('stays away when its button is pressed before the window has said it is in front', async () => {
  onTestFinished(() => {
    held.front = null
  })
  let say: (front: boolean) => void = () => undefined
  held.front = new Promise((done) => (say = done))
  const reload = button('Reload', 'web.reload')
  await hover(reload)
  reload.dispatchEvent(new PointerEvent('pointerdown'))
  say(true)
  await elapse(0)
  expect(shown()).toBeNull()
})
test('a button the pointer was over before it went onto a page says nothing, though the app hears of it after', async () => {
  const back = button('Back', 'app.back')
  expect(pointerToPage(performance.now() + 1)).toBe(false)
  await hover(back)
  expect(shown()?.[0]).toBe('Back')
  expect(pointerToPage(0)).toBe(true)
  await elapse(250)
  expect(shown()).toBeNull()
  await hover(back)
  expect(shown()).toBeNull()
})
test('makes way for what its button opened', async () => {
  const add = button('Add', null)
  await hover(add)
  expect(shown()?.[0]).toBe('Add')
  add.setAttribute('data-opened', '')
  await elapse(250)
  expect(shown()).toBeNull()
})
