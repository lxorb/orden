import '../../src/lib/sync-ports'
import { providePort, registerSurfaces } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Disk } from '../disk'
import { settle } from './settle'

const disk = new Disk()
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) => (await disk.invoke(command, args)) as T,
})
providePort('commands.app', {
  rows: async (view) => {
    const { appCommands } = await import('../../src/lib/commands/src/api')
    return appCommands(view as Parameters<typeof appCommands>[0])
  },
})
registerSurfaces({ 'note-head-rows': () => import('../../src/lib/note-head/src/menu-rows') })
const { acrossStarting, workspace } = await import('../../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
const { viewport } = await import('../../src/lib/ui-kit/src/viewport.svelte')
const { menu, prompt } = await import('../../src/lib/ui-kit/src/api')
const { Titlebar } = await import('../../src/lib/titlebar/src/api')
const { showNoteMore } = await (await import('../../src/lib/phone/src/api')).noteMore()
beforeEach(async () => {
  await settle()
  await workspace.writesSettled()
  disk.reset()
  await workspace.loadTree()
})
afterEach(() => {
  viewport.device = 'desktop'
  menu.open = false
  document.body.replaceChildren()
})
function bar(saved = false) {
  workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: '/spaces/Work' }])
  workspace.activeSpaceId = 'work'
  workspace.tabs = []
  if (saved) workspace.openBlank('Wren', '# Wren\n')
  workspace.openBlank('Kestrel', '# Kestrel\n\nA bird.\n')
  if (saved) workspace.active!.note.path = '/spaces/Work/Kestrel.md'
  workspace.closePanel()
  const host = document.createElement('div')
  document.body.append(host)
  const shown = mount(Titlebar, { target: host, props: { onpalette: () => undefined } })
  flushSync()
  return { host, done: () => void unmount(shown, { outro: false }) }
}
test("a phone's note bar has one More button in place of the search and the side's toggle, a tablet's beside them", () => {
  viewport.device = 'phone'
  const { host, done } = bar()
  try {
    expect(host.querySelector('header [data-phone-more]')).not.toBeNull()
    expect(host.querySelector('header .search')).toBeNull()
    expect(host.querySelector('header [data-side-toggle="right"]')).toBeNull()
  } finally {
    done()
  }
  viewport.device = 'tablet'
  const tablet = bar()
  try {
    expect(tablet.host.querySelector('header [data-phone-more]')).not.toBeNull()
    expect(tablet.host.querySelector('header .search')).not.toBeNull()
  } finally {
    tablet.done()
  }
})
test('and its menu holds the outline, the links, the history and the tab, each once', async () => {
  viewport.device = 'phone'
  const { host, done } = bar()
  try {
    await showNoteMore(host.querySelector<HTMLButtonElement>('header [data-phone-more]')!)
    expect(menu.open).toBe(true)
    const labels = menu.items.flatMap((one) => (one ? [one.label] : []))
    expect(labels.slice(0, 2)).toEqual(['Outline', 'Links'])
    expect(labels).toContain('Version history')
    expect(new Set(labels).size).toBe(labels.length)
    expect(menu.title).toBe('Kestrel')
    menu.items.find((one) => one?.label === 'Outline')?.run()
    expect(workspace.openOn('right')).toBe('outline')
  } finally {
    workspace.closeRight()
    done()
  }
})
test('a saved note on a phone has Share as its one action beside More, and the tab count goes into More', async () => {
  viewport.device = 'phone'
  const { host, done } = bar(true)
  try {
    expect(host.querySelector('header [data-phone-share]')).not.toBeNull()
    expect(host.querySelector('header [data-tabs-button]')).toBeNull()
    expect(host.querySelectorAll('header :is([data-phone-share], [data-phone-more], [data-tabs-button])')).toHaveLength(
      2,
    )
    let shown = false
    await showNoteMore(host.querySelector<HTMLButtonElement>('header [data-phone-more]')!, {
      count: 2,
      show: () => (shown = true),
    })
    const labels = menu.items.flatMap((one) => (one ? [one.label] : []))
    expect(labels[0]).toBe('Tabs')
    expect(menu.items[0]?.detail).toBe('2')
    menu.items[0]?.run()
    expect(shown).toBe(true)
    expect(labels).toContain('Set cover')
    expect(labels.filter((one) => one === 'Version history')).toHaveLength(1)
    expect(new Set(labels).size).toBe(labels.length)
  } finally {
    done()
  }
  viewport.device = 'tablet'
  const tablet = bar(true)
  try {
    expect(tablet.host.querySelector('header [data-tabs-button]')).not.toBeNull()
    expect(tablet.host.querySelector('header [data-phone-share]')).not.toBeNull()
  } finally {
    tablet.done()
  }
})
test('a phone with tabs open and none in front has the Tabs button, for there is no More to hold it (lxorb/orden-issues#2379)', () => {
  viewport.device = 'phone'
  const { host, done } = bar(true)
  try {
    workspace.deselect()
    flushSync()
    expect(host.querySelector('header [data-phone-more]')).toBeNull()
    expect(host.querySelector('header [data-tabs-button]')).not.toBeNull()
  } finally {
    done()
  }
})
test.each(['phone', 'tablet'] as const)(
  'a canvas and a notebook carry Share and More in the header bar (%s)',
  (device) => {
    viewport.device = device
    for (const kind of ['canvas', 'pages'] as const) {
      const { host, done } = bar(true)
      try {
        Object.defineProperty(workspace.active!.note, 'kind', { value: kind, configurable: true })
        flushSync()
        expect(host.querySelector('header [data-phone-share]')).not.toBeNull()
        expect(host.querySelector('header [data-phone-more]')).not.toBeNull()
      } finally {
        done()
      }
    }
  },
)
test('a tap on the name asks for a new one, a swipe across it does not', async () => {
  viewport.device = 'phone'
  const { host, done } = bar(true)
  const asked = vi.spyOn(prompt, 'ask').mockResolvedValue(null)
  const name = host.querySelector<HTMLElement>('header [data-renames]')!
  const press = (dx: number) => {
    const at = (type: string, clientX: number) =>
      name.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, clientY: 20 }))
    at('pointerdown', 100)
    at('pointerup', 100 + dx)
  }
  try {
    press(30)
    press(2)
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1))
    expect(asked.mock.calls[0]?.[0]).toMatchObject({ value: 'Kestrel' })
  } finally {
    asked.mockRestore()
    done()
  }
})
