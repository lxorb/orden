import { mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { serveSyncStore } from '../../../../test/sync-store'

interface World {
  remote: string | null
  ready: boolean
  answer: unknown
  asked: string[]
}
const world = vi.hoisted((): World => ({ remote: 'uni', ready: true, answer: null, asked: [] }))
vi.mock('../../accounts/src/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/client')>()
  return {
    ...original,
    api: {
      sharing: (_token: string, id: string, item = '') => {
        world.asked.push(`read ${id} about ${item}`)
        return Promise.resolve(
          world.answer ?? {
            owner: { email: 'emil@example.com', name: 'Emil' },
            item: { id: item, path: 'Analysis II/Analysis II.md' },
            members: [{ email: 'ada@example.com', guest: null, name: 'Ada', role: 'write', pending: false }],
            requests: [],
            link: null,
            seats: null,
            subnotes: 3,
            inherited: [],
          },
        )
      },
      notePublished: () => Promise.resolve({ published: null }),
      setShareLink: (_token: string, id: string, role: string, mode: string, item = '') => {
        world.asked.push(`link ${role} ${mode} in ${id} about ${item}`)
        return Promise.resolve({
          owner: { email: 'emil@example.com', name: 'Emil' },
          members: [],
          requests: [],
          link: { url: 'https://orden.test/s/1', role, mode },
          inherited: [],
        })
      },
    },
  }
})
const { account } = await import('../../accounts/src/api')
const { workspace } = await import('../../workspace/src/api')
const { default: NoteHead } = await import('./NoteHead.svelte')

const ROOT = '/spaces/Uni'
const FOLDER_NOTE = `${ROOT}/Analysis II/Analysis II.md`
let stop: () => void = () => undefined
let target: HTMLElement
let close: (() => void) | undefined
function owner(role: 'owner' | 'write' = 'owner') {
  account.spaces = [{ id: 'uni', name: 'Uni', role, shared: role !== 'owner', sharedItems: [] } as never]
}
function serve() {
  stop()
  stop = serveSyncStore({
    engineReady: world.ready,
    remoteIdFor: (root) => (root === ROOT ? world.remote : null),
    idOf: (path) => (path === FOLDER_NOTE && world.remote ? 'analysis' : null),
  })
}
beforeEach(() => {
  world.remote = 'uni'
  world.ready = true
  world.answer = null
  world.asked = []
  serve()
  workspace.changeSpaces(() => [{ id: 'uni', name: 'Uni', root: ROOT }])
  account.token = 'session'
  account.user = { id: 'u1', email: 'emil@example.com', name: 'Emil' }
  owner()
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  close?.()
  close = undefined
  target.remove()
  stop()
  account.spaces = []
})
async function draw(path = FOLDER_NOTE) {
  const shown = mount(NoteHead, { target, props: { paneId: 'pane', path, kind: 'note' } })
  close = () => void unmount(shown)
  await settle()
}
function shareButton(): HTMLButtonElement {
  const found = [...target.querySelectorAll<HTMLButtonElement>('.row button')].find((one) =>
    one.textContent.includes('Share'),
  )
  if (!found) throw new Error('no Share button')
  return found
}
const popover = () => target.querySelector<HTMLElement>('[role="dialog"][aria-label="Share"]')
async function press() {
  shareButton().click()
  await settle()
}

describe('the room the note head takes at the top of its pane', () => {
  test('is told to the pane while the head stands there, and given back when it goes', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(96)
    await draw()
    width.mockRestore()
    expect(target.style.getPropertyValue('--head-room')).toContain('96px')
    close?.()
    close = undefined
    await settle()
    expect(target.style.getPropertyValue('--head-room')).toBe('')
  })
})
describe('the Share popover of a folder note in a synced space', () => {
  test('opens, asks the server once and shows who has access, with the note area left standing', async () => {
    await draw()
    await press()
    await vi.waitFor(() => expect(popover()?.textContent).toContain('Ada'))
    expect(world.asked).toEqual(['read uni about analysis'])
    expect(popover()?.textContent).toContain('Includes 3 subnotes')
    expect(shareButton().getAttribute('aria-expanded')).toBe('true')
  })
  test('opens every time it is pressed, and closes in between', async () => {
    await draw()
    for (let round = 1; round <= 4; round++) {
      await press()
      await vi.waitFor(() => expect(popover()?.textContent).toContain('Ada'))
      expect(world.asked).toHaveLength(round)
      await press()
      expect(popover()).toBeNull()
    }
  })
  test('that becomes shareable while open, as the space list arrives, reads once and shows the sheet', async () => {
    account.spaces = []
    await draw()
    await press()
    expect(popover()?.textContent).toContain('Only the owner and admins can share')
    expect(world.asked).toEqual([])
    owner()
    await settle()
    await vi.waitFor(() => expect(popover()?.textContent).toContain('Ada'))
    expect(world.asked).toEqual(['read uni about analysis'])
  })
  test('keeps an answer it cannot draw inside the popover, and the header still opens again', async () => {
    world.answer = {
      owner: { email: 'emil@example.com', name: 'Emil' },
      members: [],
      requests: [],
      link: null,
      inherited: [{ via: null, members: [], link: null }],
    }
    await draw()
    await press()
    await vi.waitFor(() => expect(popover()?.textContent).toContain('This could not be shown'))
    expect(popover()?.querySelector('[role="tab"]')).not.toBeNull()
    world.answer = null
    await press()
    expect(popover()).toBeNull()
    await press()
    await vi.waitFor(() => expect(popover()?.textContent).toContain('Ada'))
  })
})

describe('a dropdown opened inside the Share popover', () => {
  test('lets one choose an option drawn outside the popover, and the popover stays open', async () => {
    await draw()
    await press()
    await vi.waitFor(() => expect(popover()?.textContent).toContain('Ada'))
    popover()?.querySelector<HTMLButtonElement>('[role="combobox"][aria-label="General access"]')?.click()
    await settle()
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (one) => one.textContent.trim() === 'Anyone with the link',
    )
    if (!option) throw new Error('no Anyone with the link option')
    expect(popover()?.contains(option)).toBe(false)
    option.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    option.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()
    expect(popover()).not.toBeNull()
    await vi.waitFor(() => expect(world.asked).toContain('link read open in uni about analysis'))
    expect(popover()?.textContent).toContain('Copy link')
  })
})

describe('the Share popover says plainly what is possible', () => {
  test('in a space that is not synced, and stays open', async () => {
    world.remote = null
    await draw()
    await press()
    expect(popover()?.textContent).toContain('Turn on sync to share')
    await settle()
    expect(popover()?.textContent).toContain('Turn on sync to share')
    expect(world.asked).toEqual([])
  })
  test('while sync is still starting, instead of asking to turn it on', async () => {
    world.ready = false
    serve()
    await draw()
    await press()
    expect(popover()?.textContent).toContain('Checking sync')
    expect(popover()?.textContent).not.toContain('Turn on sync')
  })
  test('for a note that has not synced yet', async () => {
    await draw(`${ROOT}/Fresh.md`)
    await press()
    expect(popover()?.textContent).toContain('This note has not synced yet')
    expect(world.asked).toEqual([])
  })
  test('to a member who cannot share, without asking the server', async () => {
    owner('write')
    await draw()
    await press()
    expect(popover()?.textContent).toContain('Only the owner and admins can share')
    await settle()
    expect(world.asked).toEqual([])
  })
})

describe('the header buttons look pressed while what they opened is open', () => {
  test('Share and More carry the shared pressed mark only while open', async () => {
    await draw()
    const more = target.querySelector<HTMLButtonElement>('button[aria-label="More"]')
    if (!more) throw new Error('no More button')
    expect(shareButton().hasAttribute('data-opened')).toBe(false)
    await press()
    expect(shareButton().hasAttribute('data-opened')).toBe(true)
    expect(more.hasAttribute('data-opened')).toBe(false)
    await press()
    expect(shareButton().hasAttribute('data-opened')).toBe(false)
    more.click()
    await settle()
    expect(more.hasAttribute('data-opened')).toBe(true)
    expect(more.getAttribute('aria-expanded')).toBe('true')
    expect(shareButton().hasAttribute('data-opened')).toBe(false)
    more.click()
    await settle()
    expect(more.hasAttribute('data-opened')).toBe(false)
  })
})
describe('the Export tab of the Share popover', () => {
  test('closes the popover once an export starts, so what the export opens is not drawn under it', async () => {
    await draw()
    await press()
    target.querySelector<HTMLButtonElement>('[data-share-tab=export]')?.click()
    await settle()
    const copy = [...target.querySelectorAll<HTMLButtonElement>('button')].find((one) =>
      one.textContent.includes('Copy as Markdown'),
    )
    if (!copy) throw new Error('no Copy as Markdown')
    copy.click()
    await settle()
    expect(popover()).toBeNull()
    expect(shareButton().getAttribute('aria-expanded')).toBe('false')
  })
})
