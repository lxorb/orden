import { afterEach, beforeEach, expect, test } from 'vitest'
import { closeOnBack } from '../../src/lib/ui-kit/src/backstack.svelte'
import { viewport } from '../../src/lib/ui-kit/src/viewport.svelte'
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
