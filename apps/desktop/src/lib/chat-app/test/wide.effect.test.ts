import { type Component, flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { account } from '../../accounts/src/api'
import { viewport } from '../../ui-kit/src/api'
import { ChatNav } from '../src/api'
import ChatApp from '../src/ChatApp.svelte'
import { listWidth, WIDE } from '../src/nav.svelte'
import Part from './Part.svelte'

const CHAT = `c_${'a'.repeat(32)}`
const part = Part as Component
let app: ReturnType<typeof mount> | undefined
let nav: ChatNav
const at = (selector: string) => document.querySelector<HTMLElement>(selector)
function draw(width: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  nav = new ChatNav()
  const quiet = { previews: true, sound: true, setPreviews: () => undefined, setSound: () => undefined }
  const parts = { Blocked: part, ChatsPanel: part, ChatTab: part, Kept: part, SignIn: part }
  app = mount(ChatApp, { target: document.body, props: { nav, quiet, parts }, intro: false })
  flushSync()
}
function backPressed(): Promise<void> {
  const heard = new Promise<void>((done) => window.addEventListener('popstate', () => done(), { once: true }))
  history.back()
  return heard
}
beforeEach(() => {
  Element.prototype.animate = () => ({ finished: Promise.resolve(), cancel: () => undefined }) as unknown as Animation
  account.token = 'session'
  account.guest = null
  account.user = { id: 'u1', email: 'wren@example.org', name: 'Wren' }
  account.spaces = [{ id: 'home', name: 'Home', shared: false, role: 'owner' }] as unknown as typeof account.spaces
})
afterEach(async () => {
  if (app) await unmount(app)
  app = undefined
  viewport.device = 'desktop'
  account.token = null
  account.user = null
  account.spaces = []
  await settle()
  document.body.replaceChildren()
})
describe('the list beside the chat', () => {
  test('grows with the screen and always leaves the chat room to read', () => {
    expect([600, 900, 1280, 1400].map(listWidth)).toEqual([280, 324, 400, 400])
    for (let width = WIDE; width <= 1400; width += 10) expect(width - listWidth(width)).toBeGreaterThanOrEqual(320)
  })
  test('on a wide screen the list sits beside an empty chat pane, and a chat opens in its place', () => {
    draw(1280)
    expect(at('[data-chat-pane=list]')?.style.flexBasis).toBe('400px')
    expect(at('[data-chat-pane=none] [data-phone-empty]')?.textContent).toContain('No chat open')
    nav.open(CHAT, 'home')
    flushSync()
    expect(at('[data-chat-pane=chat] [data-part]')?.dataset.part).toBe(CHAT)
    expect(at('[data-chat-pane=none]')).toBeNull()
    expect(at('[data-pushed=chat]')).toBeNull()
  })
  test('Settings pushes over the list alone, so the chat stays open beside it', () => {
    draw(900)
    nav.open(CHAT, 'home')
    flushSync()
    at('[data-phone-you]')?.click()
    flushSync()
    expect(at('[data-chat-pane=list] [data-pushed=you] [data-chat-settings]')).not.toBeNull()
    expect(at('[data-chat-pane=chat] [data-part]')?.dataset.part).toBe(CHAT)
  })
  test('on a phone the list fills the screen and the chat is pushed over it', () => {
    draw(390)
    expect(at('[data-chat-pane=list]')?.style.flexBasis).toBe('')
    expect(at('[data-chat-pane=none]')).toBeNull()
    nav.open(CHAT, 'home')
    flushSync()
    expect(at('[data-pushed=chat] [data-chat-pane=chat] [data-part]')?.dataset.part).toBe(CHAT)
  })
  test('on a phone a chat opened while Settings is open is pushed over Settings, not under it', () => {
    draw(390)
    at('[data-phone-you]')?.click()
    flushSync()
    nav.open(CHAT, 'home')
    flushSync()
    expect(at('[data-pushed=chat] [data-chat-pane=chat] [data-part]')?.dataset.part).toBe(CHAT)
    expect(at('[data-push-stack=chat] > .under [data-chat-settings]')?.closest('[aria-hidden=true]')).not.toBeNull()
  })
  test("the system's Back closes Settings first, then the chat beside the list", async () => {
    viewport.device = 'tablet'
    draw(1280)
    nav.open(CHAT, 'home')
    flushSync()
    at('[data-phone-you]')?.click()
    flushSync()
    await backPressed()
    flushSync()
    expect([at('[data-push-stack=you] > .under')?.hasAttribute('aria-hidden'), nav.chat]).toEqual([false, CHAT])
    await backPressed()
    flushSync()
    expect(nav.chat).toBeNull()
    expect(at('[data-chat-pane=none] [data-phone-empty]')).not.toBeNull()
  })
})
