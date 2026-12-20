import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'

const asked: { command: string; args: Record<string, unknown> }[] = []
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    if (command !== 'take_keyboard') asked.push({ command, args })
    return Promise.resolve(undefined)
  },
}))
const { asked: asks, readMenu } = await import('./asked.svelte')
const { pages } = await import('./pages.svelte')
const { menu } = await import('../../ui-kit/src/api')
const { settle } = await import('../../../../test/effects/settle')
Object.assign(Element.prototype, {
  animate() {
    const one = {
      onfinish: null as (() => void) | null,
      oncancel: null,
      currentTime: 0,
      playState: 'running',
      cancel: () => undefined,
      finish: () => one.onfinish?.(),
      play: () => undefined,
      pause: () => undefined,
      effect: null,
      finished: Promise.resolve(),
    }
    setTimeout(() => one.onfinish?.(), 0)
    return one
  },
})
test('a row of the page’s menu, or of its submenu, answers the page with its command, and the menu lights its first row only when keys opened it (#2481)', async () => {
  Object.assign(pages.of('t'), {
    sent: { pane: { x: 0, y: 40, width: 800, height: 560 }, visible: true, frame: null, cut: null },
  })
  const ContextMenu = (await import('../../context-menu/src/ContextMenu.svelte')).default
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(ContextMenu, { target })
  const items = [
    { command: 113, label: 'Copy image', kind: 'command', enabled: true, checked: false },
    {
      command: 200,
      label: 'Writing direction',
      kind: 'submenu',
      enabled: true,
      checked: false,
      items: [{ command: 201, label: 'Left to right', kind: 'radio', enabled: true, checked: false }],
    },
  ]
  const open = async (id: number, keys: boolean) => {
    const said = readMenu({
      tab: 't',
      id,
      x: 30,
      y: 120,
      zoom: 1,
      link: null,
      image: 'https://a.example/a.png',
      keys,
      items,
    })
    if (!said) throw new Error('no menu')
    await asks.showMenu(said)
    flushSync()
    await settle()
  }
  const row = (label: string) =>
    [...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((one) => one.textContent.includes(label))
  const picks = () => asked.filter((one) => one.command === 'web_menu_pick').map((one) => one.args)
  asked.length = 0
  await open(5, false)
  expect(document.activeElement).toBe(target.querySelector('[role="menu"]'))
  row('Copy image')?.click()
  flushSync()
  await settle()
  expect(picks()).toEqual([{ tab: 't', id: 5, command: 113 }])
  asked.length = 0
  await open(6, true)
  expect(document.activeElement).toBe(row('Copy image'))
  row('Writing direction')?.querySelector<HTMLElement>('[data-more]')?.click()
  await settle()
  flushSync()
  await settle()
  expect(picks()).toEqual([])
  row('Left to right')?.click()
  flushSync()
  await settle()
  expect(picks()).toEqual([{ tab: 't', id: 6, command: 201 }])
  expect(menu.open).toBe(false)
  void unmount(shown)
  target.remove()
})
