import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { Screens } from '../../src/lib/ui-kit/src/back-screens.svelte'
import { closeOnBack } from '../../src/lib/ui-kit/src/backstack.svelte'
import { viewport } from '../../src/lib/ui-kit/src/viewport.svelte'
import { computed, reactive, root, watch } from './runes.svelte'
import { settle } from './settle'

interface Shown {
  tabs: { id: string; at: number }[]
  active: string | null
  panel: boolean
}
const depth = () => (history.state as { ordenDepth?: number } | null)?.ordenDepth ?? 0
function app(): { shown: Shown; stop: () => void } {
  const shown = reactive<Shown>({ tabs: [{ id: 'a', at: 0 }], active: 'a', panel: false })
  const screens = new Screens()
  let wasListed = false
  const stop = root(() => {
    const onPhone = computed(() => viewport.device === 'phone')
    const active = computed(() => shown.tabs.find((one) => one.id === shown.active) ?? null)
    watch(() => {
      if (!onPhone()) return
      const tab = active()
      const listed = shown.panel
      screens.seen(tab ? { tab: tab.id, at: tab.at } : null)
      if (listed || wasListed) screens.clear()
      wasListed = listed
    })
    watch(() => {
      if (onPhone()) screens.keep(shown.tabs.map((one) => one.id))
    })
    watch(() =>
      closeOnBack(
        onPhone() && !shown.panel && screens.depth >= 0,
        () => {
          const to = screens.back()
          if (!to) {
            shown.panel = true
            return
          }
          const tab = shown.tabs.find((one) => one.id === to.tab)
          if (to.tab === shown.active && tab) tab.at = to.at
          else shown.active = to.tab
        },
        true,
      ),
    )
  })
  return { shown, stop }
}
function opened(shown: Shown, id: string) {
  shown.tabs.push({ id, at: 0 })
  shown.active = id
  flushSync()
}
async function back() {
  history.back()
  await settle()
  flushSync()
}
beforeEach(async () => {
  viewport.device = 'phone'
  await settle()
})
afterEach(() => {
  viewport.device = 'desktop'
})
test('on a phone Back from a note shows the list, and from the list there is nothing left to take', async () => {
  const { shown, stop } = app()
  flushSync()
  expect(depth()).toBe(1)
  await back()
  expect([shown.panel, shown.active]).toEqual([true, 'a'])
  await settle()
  expect(depth()).toBe(0)
  stop()
})
test('notes followed one from another are gone back through, then the list', async () => {
  const { shown, stop } = app()
  flushSync()
  opened(shown, 'b')
  const tab = shown.tabs.find((one) => one.id === 'b')
  if (tab) tab.at = 1
  flushSync()
  await settle()
  expect(depth()).toBe(1)
  await back()
  expect([shown.active, tab?.at]).toEqual(['b', 0])
  await back()
  expect([shown.active, shown.panel]).toEqual(['a', false])
  await back()
  expect(shown.panel).toBe(true)
  stop()
})
test('a note opened from the list starts anew: one Back and the list is there again', async () => {
  const { shown, stop } = app()
  flushSync()
  opened(shown, 'b')
  shown.panel = true
  flushSync()
  shown.tabs.push({ id: 'c', at: 0 })
  shown.active = 'c'
  shown.panel = false
  flushSync()
  await settle()
  await back()
  expect([shown.active, shown.panel]).toEqual(['c', true])
  stop()
})
test('a note closed on the way is passed over', async () => {
  const { shown, stop } = app()
  flushSync()
  opened(shown, 'b')
  opened(shown, 'c')
  shown.tabs = shown.tabs.filter((one) => one.id !== 'b')
  flushSync()
  await settle()
  await back()
  expect([shown.active, shown.panel]).toEqual(['a', false])
  stop()
})
test('on a desktop nothing of this enters the history', async () => {
  viewport.device = 'desktop'
  await settle()
  const before = history.length
  const { shown, stop } = app()
  flushSync()
  opened(shown, 'b')
  opened(shown, 'c')
  await settle()
  expect([history.length, depth()]).toEqual([before, 0])
  stop()
})
test('the window registers exactly this, on a phone only, under whatever covers the note', () => {
  const window = readFileSync(join(import.meta.dirname, '..', '..', 'src', 'App.svelte'), 'utf8')
  expect(window).toContain("const onPhone = $derived(viewport.device === 'phone')")
  expect(window).toContain('closeOnBack(listBehind && screens.depth >= 0, backAScreen, true)')
  expect(window).toContain('if (event.button === 3) workspace.goBack()')
})
