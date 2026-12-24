import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const server = vi.hoisted(() => ({ removed: 0, ended: 0, away: false, changed: [] as unknown[] }))
vi.mock('../../profiles/src/api', async (original) => ({
  ...(await original<object>()),
  changeProfile: (change: unknown) => {
    server.changed.push(change)
    return Promise.resolve()
  },
  removeFace: () => {
    server.removed++
    return Promise.resolve()
  },
}))
vi.mock('../../accounts/src/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/api')>()
  const answer = <T>(said: T) => (server.away ? Promise.reject(new TypeError('offline')) : Promise.resolve(said))
  return {
    ...original,
    api: {
      ...original.api,
      sessions: () =>
        answer({
          sessions: [
            { id: 's1', name: 'This laptop', createdAt: 0, lastUsedAt: null, current: true },
            { id: 's2', name: 'Old phone', createdAt: 0, lastUsedAt: null, current: false },
            { id: 's3', name: 'Old tablet', createdAt: 0, lastUsedAt: null, current: false },
          ],
        }),
      endSession: () => answer({ ok: true }),
      endOtherSessions: () => {
        server.ended++
        return answer({ ended: 2 })
      },
    },
  }
})
const { account } = await import('../../accounts/src/api')
const { menu } = await import('../../ui-kit/src/api')
const ProfileRows = (await import('./ProfileRows.svelte')).default
const Security = (await import('./Security.svelte')).default
const { NameRow } = await import('./api')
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
  server.away = false
  server.changed = []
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
test('a status put right clears when it was to clear before', async () => {
  const until = Date.now() + 3 * 24 * 60 * 60_000
  signedIn(null)
  account.user = { ...account.user!, status: { emoji: '', text: 'In Rmoe', until, quiet: false } }
  profile()
  target.querySelector<HTMLButtonElement>('button[aria-label="Edit status message"]')?.click()
  await vi.waitFor(() => expect(document.querySelector('form.fields input')).not.toBeNull())
  const field = document.querySelector<HTMLInputElement>('form.fields input')!
  field.value = 'In Rome'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  document.querySelector<HTMLFormElement>('form.fields')?.requestSubmit()
  await settle()
  expect(server.changed).toEqual([{ status: { emoji: '', text: 'In Rome', until } }])
})
test('a name that could not be saved stays in its sheet with the reason, and no answer reaches the next opening', async () => {
  signedIn(null)
  let refuse: (why: Error) => void = () => undefined
  let accept: () => void = () => undefined
  const rename = vi.spyOn(account, 'rename')
  rename.mockImplementation(
    () =>
      new Promise((yes, no) => {
        accept = yes
        refuse = no
      }),
  )
  draw(mount(NameRow, { target, intro: false }))
  const field = () => document.querySelector<HTMLInputElement>('form.fields input')
  const press = (words: string) =>
    [...document.querySelectorAll('button')].find((one) => one.textContent.trim() === words)?.click()
  const edit = async () => {
    target.querySelector<HTMLButtonElement>('button[aria-label="Edit display name"]')?.click()
    await vi.waitFor(() => expect(field()).not.toBeNull())
  }
  const type = (words: string) => {
    field()!.value = words
    field()!.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  await edit()
  type('Ada L')
  press('Save')
  press('Save')
  refuse(new Error('that name is taken'))
  await settle()
  expect(rename).toHaveBeenCalledOnce()
  expect(field()?.value).toBe('Ada L')
  expect(document.querySelector('form.fields [role="alert"]')?.textContent).toBe('that name is taken')
  press('Cancel')
  await vi.waitFor(() => expect(field()).toBeNull())
  await edit()
  expect(document.querySelector('form.fields [role="alert"]')).toBeNull()
  type('Ada L')
  press('Save')
  press('Cancel')
  await vi.waitFor(() => expect(field()).toBeNull())
  await edit()
  type('Ada Lovelace')
  accept()
  await settle()
  expect(field()?.value).toBe('Ada Lovelace')
  press('Save')
  accept()
  await vi.waitFor(() => expect(field()).toBeNull())
  rename.mockRestore()
})
describe('the actions at the foot of Settings › Account (lxorb/orden-issues#1911)', () => {
  let failed: unknown[]
  async function sessions() {
    failed = []
    signedIn(null)
    const tried = (run: () => Promise<unknown>) => run().then(ignored, (error: unknown) => void failed.push(error))
    draw(mount(Security, { target, intro: false, props: { tried } }))
    await settle()
  }
  const ignored = () => undefined
  const button = (words: string) =>
    [...target.querySelectorAll('button')].find((one) => one.textContent.trim() === words)
  const shown = () => [...target.querySelectorAll('.name')].map((one) => one.firstChild?.textContent?.trim() ?? '')
  test('End every other session is a row inside the sessions card, with an icon, and still ends them', async () => {
    await sessions()
    const row = button('End every other session')
    expect(row?.classList.contains('is-danger')).toBe(true)
    expect(row?.querySelector('svg')).not.toBeNull()
    row?.click()
    await settle()
    expect(server.ended).toBe(1)
    expect(shown()).toEqual(['This laptop'])
    expect(failed).toEqual([])
  })
  test('a session leaves the list once the account ended it, and an answer that did not come is handed on (lxorb/orden-issues#2604)', async () => {
    await sessions()
    button('End')?.click()
    await settle()
    expect(shown()).toEqual(['This laptop', 'Old tablet'])
    server.away = true
    button('End')?.click()
    await settle()
    button('End every other session')?.click()
    await settle()
    expect(failed).toEqual([new TypeError('offline'), new TypeError('offline')])
    expect(shown()).toEqual(['This laptop', 'Old tablet'])
  })
  test('sessions that could not be read say Offline, and are read once the network is back (lxorb/orden-issues#2604)', async () => {
    server.away = true
    await sessions()
    expect(target.querySelector('[role="status"]')?.textContent).toBe('Offline')
    server.away = false
    window.dispatchEvent(new Event('online'))
    await settle()
    expect(target.querySelector('[role="status"]')).toBeNull()
    expect(shown()).toEqual(['This laptop', 'Old phone', 'Old tablet'])
  })
})
