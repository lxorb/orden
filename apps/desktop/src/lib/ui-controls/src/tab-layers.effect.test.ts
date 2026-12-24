import { mount, unmount } from 'svelte'
import { afterEach, expect, test } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { mountInTab, tabRoom } from '../../platform/src/api'
import { tabLayers } from '../test/tab-layers.svelte'
import TabLayer from '../test/TabLayer.svelte'
import TabLayers from '../test/TabLayers.svelte'
import { viewport } from '../../ui-kit/src/api'

let view: object | null = null
afterEach(async () => {
  if (view) await unmount(view)
  view = null
  viewport.device = 'desktop'
  await settle()
})
const WAYS = {
  Escape: () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  Back: () => history.back(),
}
test.each([
  ['desktop', 'Escape'],
  ['phone', 'Back'],
] as const)('on a %s, %s passes over what is open in a hidden tab', async (device, way) => {
  viewport.device = device
  tabLayers.open = []
  tabLayers.shown = true
  view = mount(TabLayers, { target: document.body })
  for (const name of ['bubble', 'list', 'sheet']) {
    tabLayers.open = [...tabLayers.open, name]
    await settle()
  }
  const left: (readonly string[])[] = []
  const press = async () => {
    WAYS[way]()
    await settle()
    left.push(tabLayers.open)
  }
  tabLayers.shown = false
  await settle()
  await press()
  if (way === 'Escape') await press()
  tabLayers.shown = true
  await settle()
  await press()
  await press()
  const passed = [['bubble', 'list'], ...(way === 'Escape' ? [['bubble', 'list']] : [])]
  expect(left).toEqual([...passed, ['bubble'], []])
})
test('Escape passes over what is open in a part mounted into a hidden tab, taken off the page or not', async () => {
  tabLayers.open = ['list']
  tabLayers.shown = true
  const room = document.createElement('div')
  const place = document.createElement('div')
  tabRoom(room, () => tabLayers.shown)
  room.append(place)
  document.body.append(room)
  const stop = mountInTab(TabLayer, place, { name: 'list' })
  await settle()
  tabLayers.shown = false
  room.remove()
  await settle()
  WAYS.Escape()
  expect(tabLayers.open).toEqual(['list'])
  tabLayers.shown = true
  await settle()
  WAYS.Escape()
  expect(tabLayers.open).toEqual([])
  stop()
})
