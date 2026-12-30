import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { DetailHead } from '../../src/lib/ui-controls/src/api'
import { closeOnBack } from '../../src/lib/ui-kit/src/backstack.svelte'
import { BackLayer, layer as shown, overlays, prompt } from '../../src/lib/ui-kit/src/api'
import PromptSheet from '../../src/lib/surfaces/src/PromptSheet.svelte'
import { viewport } from '../../src/lib/ui-kit/src/viewport.svelte'
import Fading from './Fading.svelte'
import FadingPage from './FadingPage.svelte'
import TitleBack from './TitleBack.svelte'
import { reactive } from './runes.svelte'
import { settle } from './settle'

const layer = (shut: string[], name: string) => {
  const done = closeOnBack(true, () => shut.push(name))
  if (!done) throw new Error('no layer')
  return done
}
history.replaceState({ base: 'below' }, '')
history.pushState({ base: 'page' }, '')
beforeEach(async () => {
  viewport.device = 'phone'
  await settle()
})
afterEach(() => {
  viewport.device = 'desktop'
})
test('a Back under way while the layers close, or pressed after them, never leaves the page', async () => {
  const shut: string[] = []
  const left = layer(shut, 'left')
  const right = layer(shut, 'right')
  await settle()
  left()
  right()
  const settings = layer(shut, 'settings')
  const store = layer(shut, 'store')
  await settle()
  history.back()
  store()
  settings()
  await settle()
  history.back()
  await settle()
  expect(history.state).toEqual({ base: 'page' })
  expect(shut).toEqual([])
})
test('after that, Back closes only the layer on top, and the next Back the one under it', async () => {
  const shut: string[] = []
  const left = layer(shut, 'left')
  const right = layer(shut, 'right')
  await settle()
  left()
  right()
  layer(shut, 'settings')
  layer(shut, 'store')
  await settle()
  history.back()
  await settle()
  expect(shut).toEqual(['store'])
  history.back()
  await settle()
  expect(shut).toEqual(['store', 'settings'])
})
test('a layer closed under another keeps one entry for the one still up', async () => {
  const shut: string[] = []
  const under = layer(shut, 'under')
  layer(shut, 'over')
  await settle()
  under()
  await settle()
  history.back()
  await settle()
  expect(shut).toEqual(['over'])
})
test('a layer kept under the others stays under them when a menu over it comes and goes', async () => {
  const shut: string[] = []
  const screens = () => closeOnBack(true, () => shut.push('screen'), true)
  let screen = screens()
  layer(shut, 'login')
  await settle()
  screen?.()
  const menu = layer(shut, 'menu')
  await settle()
  menu()
  screen = screens()
  await settle()
  history.back()
  await settle()
  expect(shut).toEqual(['login'])
  history.back()
  await settle()
  expect(shut).toEqual(['login', 'screen'])
  screen?.()
})
test('the back arrow of the title bar closes what the Back of the phone would', async () => {
  const shut: string[] = []
  const title = mount(TitleBack, { target: document.body, props: { onback: () => shut.push('screen') } })
  const press = async () => {
    document.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click()
    await settle()
  }
  await settle()
  layer(shut, 'item')
  await settle()
  await press()
  expect(shut).toEqual(['item'])
  await press()
  expect(shut).toEqual(['item', 'screen'])
  await unmount(title)
  await settle()
})
test.each([
  ['Escape', () => void overlays.escape()],
  ['Back', () => history.back()],
])('a layer that only fades out takes no %s, and takes the next when it is asked for meanwhile', async (_, leave) => {
  Element.prototype.animate = () => ({ cancel: () => undefined }) as unknown as Animation
  const asked = reactive({ open: false })
  const shut: string[] = []
  const under = shown('app', true, () => shut.push('under'))
  const fading = mount(Fading, { target: document.body, props: { asked } })
  const ask = async (open: boolean) => {
    asked.open = open
    flushSync()
    await settle()
  }
  await ask(true)
  await ask(false)
  expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  leave()
  await settle()
  expect(shut).toEqual(['under'])
  for (let again = 0; again < 2; again++) {
    await ask(true)
    leave()
    await settle()
    expect(asked.open).toBe(false)
  }
  void unmount(fading, { outro: false })
  under()
})
test('a page that only fades out takes no Back, and the page under it takes the next', async () => {
  Element.prototype.animate = () => ({ cancel: () => undefined }) as unknown as Animation
  const asked = reactive({ open: true })
  const shut: string[] = []
  const pages = mount(FadingPage, { target: document.body, props: { asked, shut: (name) => shut.push(name) } })
  await settle()
  for (const closed of [['over'], ['over', 'under'], ['over', 'under', 'under']]) {
    history.back()
    await settle()
    expect(shut).toEqual(closed)
    expect(document.querySelector('[data-page]')).not.toBeNull()
  }
  void unmount(pages, { outro: false })
})
test('a detail page is closed by Back as by its own arrow', async () => {
  let left = 0
  const head = mount(DetailHead, { target: document.body, props: { title: 'Wren', onback: () => (left += 1) } })
  await settle()
  history.back()
  await settle()
  expect(left).toBe(1)
  document.querySelector<HTMLElement>('[aria-label=Back]')?.click()
  expect(left).toBe(2)
  await unmount(head)
})
test.each([
  ['at once', (asked: number) => asked],
  ['after a question', (asked: number) => Promise.resolve(asked)],
])('a Back that was refused %s asks again at the next Back', async (_, answer) => {
  let asked = 0
  const refuse = () => answer((asked += 1))
  const page = mount(BackLayer, { target: document.body, props: { onback: refuse } })
  await settle()
  for (const count of [1, 2]) {
    history.back()
    await settle()
    expect(asked).toBe(count)
  }
  await unmount(page)
})
test('Back asks, the next Back takes the question away, and the one after asks again', async () => {
  const onback = () => prompt.confirm('app', { title: 'Discard your changes?' })
  const page = mount(BackLayer, { target: document.body, props: { onback } })
  const sheet = mount(PromptSheet, { target: document.body })
  await settle()
  for (const open of [true, false, true, false]) {
    history.back()
    await settle()
    expect(prompt.open).toBe(open)
  }
  await unmount(page)
  await unmount(sheet)
})
