import { mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const world = vi.hoisted(() => ({ read: [] as string[] }))
vi.mock('../../accounts/src/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/client')>()
  return {
    ...original,
    api: {
      readNote: (_token: string, id: string) => {
        world.read.push(id)
        return Promise.resolve({ content: `# ${id}\n` })
      },
    },
  }
})
const { account } = await import('../../accounts/src/api')
const { joining, sharedWithYou } = await import('../../sharing/src/api')
const { workspace } = await import('../../workspace/src/api')
const { viewport } = await import('../../ui-kit/src/api')
const { default: SharedSidebar } = await import('./SharedSidebar.svelte')
const { default: SidebarToggle } = await import('../../titlebar/src/SidebarToggle.svelte')
const { default: Tree } = await import('../../sidebar/src/Tree.svelte')
const { treeView } = await import('./tree-view.svelte')
treeView.shown = Tree
HTMLElement.prototype.scrollIntoView = () => undefined

const folder = {
  id: 'trip',
  path: 'Trip/Trip.md',
  name: 'Trip',
  role: 'read',
  updatedAt: 1,
  owner: { name: 'Emil', email: 'emil@example.com' },
  space: { id: 'space-1', name: 'Plans' },
} as const
const notes = [
  { id: 'trip', path: 'Trip/Trip.md', title: 'Trip', kind: 'note', updatedAt: 1 },
  { id: 'day-1', path: 'Trip/Day one.md', title: 'Day one', kind: 'note', updatedAt: 1 },
  { id: 'day-2', path: 'Trip/Day two.md', title: 'Day two', kind: 'note', updatedAt: 1, icon: '🚀', tint: 'red' },
  { id: 'map', path: 'Trip/Map/Map.md', title: 'Map', kind: 'note', updatedAt: 1, bare: true },
  { id: 'north', path: 'Trip/Map/North.md', title: 'North', kind: 'note', updatedAt: 1 },
  { id: 'sketch', path: 'Trip/Map/Sketch.pages', title: 'Sketch', kind: 'pages', updatedAt: 1 },
  { id: 'sketch-paper', path: 'Trip/Map/Sketch.pages.pdf', title: 'Sketch.pages', kind: 'file', updatedAt: 1 },
  { id: 'picture', path: 'Trip/assets/picture.png', title: 'picture', kind: 'file', updatedAt: 1 },
]
let target: HTMLElement
let close: (() => void) | undefined
beforeEach(() => {
  world.read = []
  localStorage.clear()
  for (const tab of [...workspace.tabs]) workspace.close(tab.id, false)
  account.token = 'guest-session'
  account.user = null
  account.guest = { id: 'g1', name: 'Windows wren' }
  account.spaces = []
  sharedWithYou.items = [{ ...folder }]
  sharedWithYou.trees = { trip: { root: { id: 'trip', path: 'Trip/Trip.md' }, notes } }
  workspace.openShared(folder, '# Trip\n')
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  close?.()
  close = undefined
  viewport.device = 'desktop'
  viewport.narrow = false
  target.remove()
  account.guest = null
  account.user = null
  account.token = null
  joining.link = null
  sharedWithYou.items = []
  sharedWithYou.trees = {}
})
async function draw() {
  const shown = mount(SharedSidebar, { target, props: { toggle: SidebarToggle } })
  close = () => void unmount(shown)
  await settle()
}
const rows = () => [...target.querySelectorAll<HTMLButtonElement>('[role=tree] .row')]
const labels = () => rows().map((one) => one.querySelector('.orden-row-label')?.textContent.trim())
const levels = () => rows().map((one) => one.style.getPropertyValue('--level'))
const on = () => target.querySelector('[role=tree] .is-on')?.textContent.trim()
const twist = (name: string) => row(name)?.querySelector<HTMLElement>('.twist')
const row = (name: string) => rows().find((one) => one.querySelector('.orden-row-label')?.textContent.trim() === name)
const opened = () => target.querySelector('.shared-sidebar')?.classList.contains('open')
const toggle = () => target.querySelector<HTMLButtonElement>('[data-side-toggle]')

describe('the sidebar beside a shared folder note (lxorb/orden-issues#1892)', () => {
  test('is the sidebar tree itself: the folder note heads its folder, nested, and nothing else', async () => {
    await draw()
    expect(labels()).toEqual(['Trip', 'Map', 'Day one', 'Day two'])
    expect(levels()).toEqual(['0', '1', '1', '1'])
    expect(row('Map')?.getAttribute('aria-expanded')).toBe('false')
    expect(row('Map')?.lastElementChild).toBe(twist('Map'))
    twist('Map')?.click()
    await vi.waitFor(() => expect(labels()).toEqual(['Trip', 'Map', 'North', 'Sketch', 'Day one', 'Day two']))
    expect(levels()).toEqual(['0', '1', '2', '2', '1', '1'])
    expect(on()).toBe('Trip')
    expect(target.querySelector('[role=tablist], [data-region=space], [data-spaces-open]')).toBeNull()
    expect([...target.querySelectorAll('button')].filter((one) => !one.matches('[role=tree] .row'))).toEqual([toggle()])
  })
  test('wears the icons the owner sees: a chosen icon, and a folder for a folder note with no words', async () => {
    await draw()
    const mark = (name: string) => row(name)?.querySelector('.mark')?.innerHTML
    expect(mark('Day two')).not.toBe(mark('Day one'))
    expect(mark('Map')).not.toBe(mark('Trip'))
    expect(mark('Map')).not.toBe(mark('Day one'))
  })
  test('lets nothing be dragged, renamed or dropped on', async () => {
    await draw()
    expect(rows().some((one) => one.draggable)).toBe(false)
    rows()[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }))
    await settle()
    expect(target.querySelector('input')).toBeNull()
  })
  test('opens a note inside when it is chosen, and marks it as the one open', async () => {
    await draw()
    twist('Map')?.click()
    await vi.waitFor(() => expect(row('North')).toBeDefined())
    row('North')?.click()
    await vi.waitFor(() => expect(workspace.active?.note.shared).toBe('north'))
    await settle()
    expect(world.read).toEqual(['north'])
    expect(on()).toBe('North')
    row('Trip')?.click()
    await vi.waitFor(() => expect(workspace.active?.note.shared).toBe('trip'))
    await settle()
    expect(on()).toBe('Trip')
  })
  test('folds away with its one button, and comes back with it', async () => {
    await draw()
    expect(toggle()?.getAttribute('aria-label')).toBe('Hide left sidebar')
    toggle()?.click()
    await settle()
    expect(opened()).toBe(false)
    expect(toggle()?.getAttribute('aria-label')).toBe('Show left sidebar')
    toggle()?.click()
    await settle()
    expect(opened()).toBe(true)
    expect(toggle()?.getAttribute('aria-label')).toBe('Hide left sidebar')
  })
  test('follows the reader in the address bar, inside the link it came by', async () => {
    const token = 'a'.repeat(32)
    history.replaceState(null, '', `/join/${token}`)
    joining.link = { token, root: 'trip' }
    await draw()
    row('Day one')?.click()
    await vi.waitFor(() => expect(location.pathname).toBe(`/join/${token}/day-1`))
    row('Trip')?.click()
    await vi.waitFor(() => expect(location.pathname).toBe(`/join/${token}`))
    joining.link = { token, root: 'another' }
    twist('Map')?.click()
    await vi.waitFor(() => expect(row('North')).toBeDefined())
    row('North')?.click()
    await vi.waitFor(() => expect(workspace.active?.note.shared).toBe('north'))
    await settle()
    expect(location.pathname).toBe(`/join/${token}`)
    history.replaceState(null, '', '/')
  })
})
describe('the sidebar of a shared link with notes inside, at first (lxorb/orden-issues#1966)', () => {
  const again = async () => {
    close?.()
    await draw()
  }
  test('is open beside the note on a wide window', async () => {
    await draw()
    expect(opened()).toBe(true)
    expect(target.querySelector('aside')?.inert).toBe(false)
  })
  test('keeps the reader folding it away for that link, and opening it again', async () => {
    await draw()
    toggle()?.click()
    await settle()
    await again()
    expect(opened()).toBe(false)
    toggle()?.click()
    await settle()
    await again()
    expect(opened()).toBe(true)
  })
  test('is open for another link, whatever was chosen for this one', async () => {
    await draw()
    toggle()?.click()
    await settle()
    const other = { ...folder, id: 'other', path: 'Other/Other.md', name: 'Other' }
    sharedWithYou.items = [{ ...folder }, other]
    sharedWithYou.trees = {
      ...sharedWithYou.trees,
      other: {
        root: { id: 'other', path: 'Other/Other.md' },
        notes: [
          { id: 'other', path: 'Other/Other.md', title: 'Other', kind: 'note', updatedAt: 1 },
          { id: 'inner', path: 'Other/Inner.md', title: 'Inner', kind: 'note', updatedAt: 1 },
        ],
      },
    }
    workspace.openShared(other, '# Other\n')
    await settle()
    expect(labels()).toEqual(['Other', 'Inner'])
    expect(opened()).toBe(true)
  })
  test('opens at once when the tree comes after the note, never shown folded first', async () => {
    const trees = sharedWithYou.trees
    sharedWithYou.trees = {}
    const seen: boolean[] = []
    const watch = new MutationObserver(() => {
      const side = target.querySelector('.shared-sidebar')
      if (side) seen.push(side.classList.contains('open'))
    })
    watch.observe(target, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
    await draw()
    expect(target.querySelector('[data-shared-sidebar]')).toBeNull()
    sharedWithYou.trees = trees
    await settle()
    watch.disconnect()
    expect(opened()).toBe(true)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every(Boolean)).toBe(true)
  })
  test('stays shut on a phone, where it would cover the note, and its opening there is not kept', async () => {
    viewport.device = 'phone'
    await draw()
    expect(opened()).toBe(false)
    toggle()?.click()
    await settle()
    expect(opened()).toBe(true)
    await again()
    expect(opened()).toBe(false)
    viewport.device = 'desktop'
    await settle()
    expect(opened()).toBe(true)
  })
  test('stays shut in a window as narrow as a phone', async () => {
    viewport.narrow = true
    await draw()
    expect(opened()).toBe(false)
  })
})
describe('a shared note with nothing inside (lxorb/orden-issues#1892)', () => {
  test('has no sidebar at all', async () => {
    sharedWithYou.trees = { trip: { root: { id: 'trip', path: 'Trip/Trip.md' }, notes: notes.slice(0, 1) } }
    await draw()
    expect(target.querySelector('[data-shared-sidebar]')).toBeNull()
    expect(target.querySelector('button')).toBeNull()
  })
})
describe('the way back for an account that came by the link (lxorb/orden-issues#1892)', () => {
  const back = () => [...target.querySelectorAll('button')].find((one) => one.textContent.trim() === 'Back to my space')
  beforeEach(() => {
    account.guest = null
    account.user = { id: 'u1', email: 'ada@example.com', name: 'Ada' }
  })
  test('sits beside the fold button, and takes the account back with the link put away', async () => {
    const token = 'b'.repeat(32)
    history.replaceState(null, '', `/join/${token}/day-1`)
    joining.link = { token, root: 'trip' }
    await draw()
    expect(target.querySelector('.head')?.contains(back() ?? null)).toBe(true)
    row('Day one')?.click()
    await vi.waitFor(() => expect(workspace.active?.note.shared).toBe('day-1'))
    back()?.click()
    await settle()
    expect(workspace.tabs.filter((one) => one.note.shared)).toEqual([])
    expect(joining.link).toBeNull()
    expect(location.pathname).toBe('/')
  })
  test('stays beside the fold button while the sidebar is folded', async () => {
    await draw()
    toggle()?.click()
    await settle()
    expect(target.querySelector('.corner')?.contains(back() ?? null)).toBe(true)
  })
  test('is there on its own beside a note with nothing inside', async () => {
    sharedWithYou.trees = { trip: { root: { id: 'trip', path: 'Trip/Trip.md' }, notes: notes.slice(0, 1) } }
    await draw()
    expect(target.querySelector('[data-shared-sidebar]')).toBeNull()
    expect([...target.querySelectorAll('button')]).toEqual([back()])
  })
})
describe('an anonymous guest (lxorb/orden-issues#1892)', () => {
  test('has no way back to a space it does not have', async () => {
    await draw()
    expect(target.textContent).not.toContain('Back to my space')
    sharedWithYou.trees = { trip: { root: { id: 'trip', path: 'Trip/Trip.md' }, notes: notes.slice(0, 1) } }
    await settle()
    expect(target.querySelector('button')).toBeNull()
  })
})
