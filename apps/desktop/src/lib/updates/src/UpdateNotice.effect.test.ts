import { type ComponentProps, flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'

const system = vi.hoisted(() => ({
  asked: [] as unknown[][],
  answer: null as string | null,
  heard: (): void => undefined,
}))
vi.mock('./system-update', () => ({
  updateBySystem: (...args: unknown[]) => {
    system.asked.push(args)
    system.heard()
    return Promise.resolve(system.answer)
  },
}))
const UpdateNotice = (await import('./UpdateNotice.svelte')).default
type Card = ComponentProps<typeof UpdateNotice>['card']
let target: HTMLElement
let app: ReturnType<typeof mount> | null = null
let dismissed = 0
function show(card: Card) {
  app = mount(UpdateNotice, { target, props: { card, channel: 'unstable', ondismiss: () => dismissed++ } })
  flushSync()
}
const buttons = () => [...target.querySelectorAll('button')]
const askedBy = (press: () => void) =>
  new Promise<void>((resolve) => {
    system.heard = resolve
    press()
  })
const words = () => target.querySelector('p')?.textContent
beforeEach(() => {
  vi.useFakeTimers()
  dismissed = 0
  system.asked = []
  system.answer = null
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  if (app) void unmount(app)
  app = null
  target.remove()
  vi.useRealTimers()
})
describe('where a package manager keeps the install', () => {
  test('says the version is out, with nothing to press but the cross', () => {
    show({ kind: 'news', version: '1.4.0' })
    expect(words()).toBe('Orden 1.4.0 is available.')
    expect(buttons().map((button) => button.getAttribute('aria-label'))).toEqual(['Dismiss'])
  })
  test('goes when the cross is pressed', () => {
    show({ kind: 'news', version: '1.4.0' })
    buttons()[0]?.click()
    expect(dismissed).toBe(1)
  })
  test('goes on its own after a few seconds', () => {
    show({ kind: 'news', version: '1.4.0' })
    vi.advanceTimersByTime(5999)
    expect(dismissed).toBe(0)
    vi.advanceTimersByTime(1)
    expect(dismissed).toBe(1)
  })
  test('stays while the pointer is on it', () => {
    show({ kind: 'news', version: '1.4.0' })
    const card = target.querySelector('.notice')
    card?.dispatchEvent(new PointerEvent('pointerenter'))
    flushSync()
    vi.advanceTimersByTime(20_000)
    expect(dismissed).toBe(0)
    card?.dispatchEvent(new PointerEvent('pointerleave'))
    flushSync()
    vi.advanceTimersByTime(6000)
    expect(dismissed).toBe(1)
  })
})
describe('where the app updates itself', () => {
  test('says what it found while it downloads, with nothing to install yet', () => {
    show({ kind: 'loading', version: '1.4.0' })
    expect(words()).toBe('Orden 1.4.0 is available.')
    expect(buttons().map((button) => [button.textContent, button.disabled])).toEqual([
      ['Later', false],
      ['Downloading', true],
    ])
  })
  test('too old for that, it says so and waits, with the way to the newest one', async () => {
    show({ kind: 'old', version: '1.6.0' })
    expect(words()).toBe('This version is too old to update itself. Download the newest one from orden.so.')
    expect(buttons().map((button) => button.textContent)).toEqual(['Later', 'Download'])
    await elapse(60_000)
    expect(dismissed).toBe(0)
  })
  test.each([
    [{ kind: 'latest' }, 'Orden is up to date.'],
    [{ kind: 'unasked' }, 'Could not look for a new version.'],
    [{ kind: 'unloaded', version: '1.4.0' }, 'Could not load Orden 1.4.0.'],
  ] as [Card, string][])('says %o and goes on its own', async (card, said) => {
    show(card)
    expect(words()).toBe(said)
    await elapse(6000)
    expect(dismissed).toBe(1)
  })
  test('offers the restart, and waits for an answer', () => {
    show({ kind: 'ready', version: '1.4.0' })
    expect(words()).toBe('Orden 1.4.0 is ready to install.')
    expect(buttons().map((button) => button.textContent)).toEqual(['Later', 'Restart now'])
    vi.advanceTimersByTime(60_000)
    expect(dismissed).toBe(0)
  })
})
describe('where the system updates the install', () => {
  test('offers the update, and waits for an answer', () => {
    show({ kind: 'system', version: '1.4.0' })
    expect(words()).toBe('Orden 1.4.0 is available.')
    expect(buttons().map((button) => button.textContent)).toEqual(['Later', 'Update'])
    vi.advanceTimersByTime(60_000)
    expect(dismissed).toBe(0)
  })
  test('updates the version on the channel followed', async () => {
    show({ kind: 'system', version: '1.4.0' })
    await askedBy(() => buttons()[1]?.click())
    expect(system.asked).toEqual([['1.4.0', 'unstable']])
  })
  test('says the command where it could not', async () => {
    system.answer = 'sudo dnf upgrade --refresh orden'
    show({ kind: 'system', version: '1.4.0' })
    await askedBy(() => buttons()[1]?.click())
    await elapse(0)
    expect(words()).toBe('To update, run this in a terminal:')
    expect(target.querySelector('code')?.textContent).toBe('sudo dnf upgrade --refresh orden')
    expect(buttons().map((button) => button.title || button.textContent.trim())).toEqual(['Copy', 'Later'])
  })
})
