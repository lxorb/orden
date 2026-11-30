import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const server = vi.hoisted(() => ({ removed: 0, ended: 0 }))
vi.mock('../../accounts/src/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/api')>()
  return {
    ...original,
    removeFace: () => {
      server.removed++
      return Promise.resolve()
    },
    api: {
      ...original.api,
      second: () => Promise.resolve({ possible: true, on: false, codesLeft: 0 }),
      sessions: () =>
        Promise.resolve({
          sessions: [
            { id: 's1', name: 'This laptop', createdAt: 0, lastUsedAt: null, current: true },
            { id: 's2', name: 'Old phone', createdAt: 0, lastUsedAt: null, current: false },
          ],
        }),
      endOtherSessions: () => {
        server.ended++
        return Promise.resolve({ ok: true })
      },
    },
  }
})
const { account } = await import('../../accounts/src/api')
const { menu } = await import('../../ui-kit/src/api')
const ProfileRows = (await import('./ProfileRows.svelte')).default
const Security = (await import('./Security.svelte')).default
let target: HTMLElement
let close: (() => void) | undefined
function signedIn(avatar: { s: string; l: string } | null) {
  account.token = 'ada'
  account.user = { id: 'ada', email: 'ada@example.org', name: 'Ada', avatar }
  flushSync()
}
function draw(shown: Record<string, unknown>) {
  close = () => void unmount(shown)
  flushSync()
}
const profile = () => draw(mount(ProfileRows, { target, intro: false }))
const picture = () => target.querySelector<HTMLButtonElement>('.picture button[aria-label="Change picture"]')
const offered = () => menu.items.flatMap((one) => (one ? [one.label] : []))
beforeEach(() => {
  server.removed = 0
  server.ended = 0
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  close?.()
  close = undefined
  menu.hide()
  target.remove()
})
describe('the picture in Settings › Account (lxorb/orden-issues#1910)', () => {
  test('is changed on the picture itself, with no Change picture or Remove buttons beside it', () => {
    signedIn(null)
    profile()
    const words = [...target.querySelectorAll('button')].map((one) => one.textContent.trim())
    expect(words).not.toContain('Change picture')
    expect(words).not.toContain('Remove')
    expect(picture()?.getAttribute('aria-haspopup')).toBe('menu')
    expect(target.querySelector('.picture .edit svg')).not.toBeNull()
  })
  test('takes focus and opens a small menu: Upload picture, and Remove picture only once there is one', () => {
    signedIn(null)
    profile()
    picture()?.focus()
    expect(document.activeElement).toBe(picture())
    picture()?.click()
    flushSync()
    expect(menu.open).toBe(true)
    expect(offered()).toContain('Upload picture')
    expect(offered()).not.toContain('Remove picture')
    menu.hide()
    signedIn({ s: 'a.webp', l: 'a-large.webp' })
    picture()?.click()
    flushSync()
    const remove = menu.items.find((one) => one?.label === 'Remove picture')
    expect(remove?.danger).toBe(true)
    remove?.run()
    expect(server.removed).toBe(1)
  })
  test('takes an image file dropped on it into the crop step, and ignores other files', async () => {
    signedIn(null)
    profile()
    const spot = target.querySelector<HTMLElement>('.picture')
    const drop = (file: File) => {
      const event = new Event('drop', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'dataTransfer', { value: { files: [file], types: ['Files'] } })
      spot?.dispatchEvent(event)
      flushSync()
    }
    drop(new File(['words'], 'notes.txt', { type: 'text/plain' }))
    await settle()
    expect(document.body.textContent).not.toContain('Profile picture')
    drop(new File([new Uint8Array([137, 80, 78, 71])], 'me.png', { type: 'image/png' }))
    await settle()
    expect(document.body.textContent).toContain('Profile picture')
  })
})
describe('the actions at the foot of Settings › Account (lxorb/orden-issues#1911)', () => {
  test('End every other session is a row inside the sessions card, with an icon, and still ends them', async () => {
    signedIn(null)
    draw(mount(Security, { target, intro: false }))
    await settle()
    const row = [...target.querySelectorAll<HTMLButtonElement>('.card .orden-action')].find((one) =>
      one.textContent.includes('End every other session'),
    )
    expect(row?.classList.contains('is-danger')).toBe(true)
    expect(row?.querySelector('svg')).not.toBeNull()
    row?.click()
    await settle()
    expect(server.ended).toBe(1)
  })
})
