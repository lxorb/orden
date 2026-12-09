import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'

vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  invoke: () => Promise.resolve(undefined),
}))
const AddressField = (await import('../../src/lib/web-tab/src/AddressField.svelte')).default
const { overlays } = await import('../../src/lib/ui-kit/src/api')
const target = document.createElement('div')
document.body.append(target)
const app = mount(AddressField, {
  target,
  props: { resting: 'New tab', address: '', book: 'tests', onenter: () => undefined, ontyping: () => undefined },
})
flushSync()
const field = target.querySelector('input')!
const menu = document.createElement('button')
document.body.append(menu)
afterEach(() => {
  menu.focus()
})
async function pressed(during: () => void) {
  window.dispatchEvent(new PointerEvent('pointerdown'))
  ;(app as { take(): void }).take()
  during()
  window.dispatchEvent(new PointerEvent('pointerup'))
  await new Promise((done) => setTimeout(done, 0))
}
test('a new tab takes the keyboard to its address after the press that showed it', async () => {
  menu.focus()
  await pressed(() => undefined)
  expect(document.activeElement).toBe(field)
})
test('a menu that press opened keeps the keyboard, so Escape shuts it', async () => {
  menu.focus()
  let shut = overlays.show(() => undefined)
  await pressed(() => menu.focus())
  expect(document.activeElement).toBe(menu)
  shut()
  shut = overlays.show(() => undefined)
  ;(app as { take(): void }).take()
  expect(document.activeElement).toBe(menu)
  shut()
  void unmount(app)
})
