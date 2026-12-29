import { blank } from '@orden/pass/envelope'
import type { Content } from '@orden/pass/types'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { forgetLocal } from '../../pass-sync/src/local'
import { asked } from '../../pass-sync/src/api'
import { prompt, reloading, viewport } from '../../ui-kit/src/api'
import { button, closed, showing, target, typed, until } from '../test/drawn'
import { opened, PASSWORD, pass } from '../test/opened'

const PassTab = (await import('./PassTab.svelte')).default
const SECRET = 'Tr0ub4dor&3-hidden'
function submitted(form: HTMLFormElement | null) {
  form?.dispatchEvent(new Event('submit', { cancelable: true }))
  flushSync()
}
function login(title: string, more: Partial<Content> = {}): Content {
  return { ...blank('login'), title, ...more } as Content
}
beforeEach(async () => {
  pass.lock()
  await forgetLocal()
  showing(PassTab, { tab: null, focused: true })
  await until(() => pass.state === 'new', 'a fresh Pass')
})
afterEach(closed)
async function setUp(): Promise<string> {
  await opened()
  await until(() => target.querySelector('.list') !== null, 'the list')
  return pass.vaults[0]?.id ?? ''
}
describe('the Pass tab', () => {
  test('sets up with a password, shows the recovery key once, then the three columns', async () => {
    await until(() => pass.state === 'new', 'the setup screen')
    const fields = target.querySelectorAll<HTMLInputElement>('input[type=password]')
    typed(fields[0] ?? null, PASSWORD)
    typed(fields[1] ?? null, PASSWORD)
    submitted(target.querySelector('form'))
    await until(() => target.querySelector('.code') !== null, 'the recovery key')
    const code = target.querySelector('.code')?.textContent ?? ''
    expect(code.replace(/\W/g, '').length).toBeGreaterThan(20)
    expect(pass.state).toBe('open')
    pass.lock()
    await until(() => target.textContent.includes('Pass is locked'), 'the lock over the key')
    expect(target.querySelector('.code')).toBeNull()
    expect(await pass.unlock({ password: PASSWORD })).toBe(true)
    await until(() => target.querySelector('.list') !== null, 'the list')
    expect(target.querySelector('.code')).toBeNull()
    expect(target.querySelector('section[aria-label="All items"]')).not.toBeNull()
    expect(pass.vaults.map((one) => one.name)).toEqual(['Personal'])
  })
  test('filters by kind and by what is typed', async () => {
    const vault = await setUp()
    await pass.create(vault, login('Bank', { username: 'ada' }))
    await pass.create(vault, login('Mail', { username: 'lovelace' }))
    await pass.create(vault, { ...blank('note'), title: 'Diary', note: 'first line' })
    await until(() => target.querySelectorAll('[data-item]').length === 3, 'three rows')
    const search = target.querySelector<HTMLInputElement>('input[type=search]')
    typed(search, 'love')
    await until(() => target.querySelectorAll('[data-item]').length === 1, 'one row found')
    expect(target.querySelector('[data-item]')?.textContent).toContain('Mail')
    typed(search, '')
    const { menu } = await import('../../ui-kit/src/api')
    const chosen = (label: string) => {
      target.querySelector<HTMLButtonElement>('.bar .orden-chip')?.click()
      flushSync()
      const row = menu.items.find((one) => one !== null && one.label === label)
      if (!row) throw new Error(`no ${label} in the menu`)
      row.run()
      menu.hide()
    }
    chosen('Notes')
    await until(() => target.querySelectorAll('[data-item]').length === 1, 'only the note')
    expect(target.querySelector('[data-item]')?.textContent).toContain('Diary')
    chosen('All')
    await until(() => target.querySelectorAll('[data-item]').length === 3, 'all rows again')
  })
  test('an item being typed has the keyboard, and is there again after a lock that hid it', async () => {
    await setUp()
    const title = () => target.querySelector<HTMLInputElement>('input.is-big')
    for (const [open, was, now] of [
      ['New login', '', 'Bank'],
      ['Edit', 'Bank', SECRET],
    ] as const) {
      button(open).focus()
      button(open).click()
      await until(() => title() !== null, 'the item to edit')
      expect(document.activeElement).toBe(title())
      expect(title()?.value).toBe(was)
      typed(title(), now)
      pass.lock()
      await until(() => target.textContent.includes('Pass is locked'), 'the lock')
      await pass.unlock({ password: PASSWORD })
      await until(() => title() !== null, 'the item again')
      expect(title()?.value).toBe(now)
      submitted(target.querySelector('form.edit'))
      await until(() => title() === null, 'the item to be saved')
    }
    expect(pass.items.map((one) => one.content.title)).toEqual([SECRET])
  })
  test('a vault being named is hidden by a lock, and is there with its name after it', async () => {
    await setUp()
    const name = () => document.querySelector<HTMLInputElement>('[role=dialog] input[aria-label=Name]')
    const seen = () => name()?.closest<HTMLElement>('[role=dialog]')?.style.display
    button('Vaults').click()
    flushSync()
    button('New vault').click()
    await until(() => name() !== null, 'the vault to name')
    typed(name(), 'Work')
    pass.lock()
    await until(() => target.textContent.includes('Pass is locked'), 'the lock')
    expect(seen()).toBe('none')
    await pass.unlock({ password: PASSWORD })
    await until(() => seen() === '', 'the vault again')
    expect(name()?.value).toBe('Work')
  })
  test('an item put away by a lock holds a reload, and is asked about before another takes its place', async () => {
    closed()
    const holds = vi.spyOn(reloading, 'holds')
    showing(PassTab, { tab: null, focused: true })
    await setUp()
    const title = () => target.querySelector<HTMLInputElement>('input.is-big')?.value
    button('New login').click()
    await until(() => title() !== undefined, 'the item to edit')
    typed(target.querySelector('input.is-big'), 'Bank')
    pass.lock()
    await until(() => target.textContent.includes('Pass is locked'), 'the lock')
    expect(holds.mock.calls.at(-1)?.[0]()).toBe(true)
    asked.intent = 'new-login'
    await pass.unlock({ password: PASSWORD })
    await until(() => prompt.open, 'the question')
    expect(prompt.title).toBe('Discard your changes?')
    prompt.dismiss()
    await until(() => title() === 'Bank', 'the item again')
  })
  test('an item being typed, with its files, outlives its tab and a lock', async () => {
    await setUp()
    const title = () => target.querySelector<HTMLInputElement>('input.is-big')
    button('New login').click()
    await until(() => title() !== null, 'the item to edit')
    typed(title(), 'Bank')
    const file = new File(['scan'], 'scan.txt', { type: 'text/plain' })
    const dropped = Object.assign(new Event('drop', { cancelable: true }), { dataTransfer: { files: [file] } })
    target.querySelector('.files')?.dispatchEvent(dropped)
    await until(() => target.textContent.includes('scan.txt'), 'the file')
    closed()
    showing(PassTab, { tab: null, focused: true })
    await until(() => title()?.value === 'Bank', 'the item in the tab opened next')
    pass.lock()
    await until(() => target.textContent.includes('Pass is locked'), 'the lock')
    await pass.unlock({ password: PASSWORD })
    await until(() => title()?.value === 'Bank', 'the item again')
    submitted(target.querySelector('form.edit'))
    await until(() => title() === null, 'the item to be saved')
    const [made] = pass.items
    const kept = await pass.fileBytes(made?.id ?? '', made?.attachments[0]?.id ?? '')
    expect(new TextDecoder().decode(kept)).toBe('scan')
  })
  test('an item saved again in the next tab, while its own tab still saves it, stays one item with one file', async () => {
    await setUp()
    const title = () => target.querySelector<HTMLInputElement>('input.is-big')
    let answered: () => void = () => undefined
    const answer = new Promise<void>((done) => (answered = done))
    const create = pass.create.bind(pass)
    const slow = vi.spyOn(pass, 'create').mockImplementationOnce(async (...given) => {
      await answer
      return await create(...given)
    })
    button('New login').click()
    await until(() => title() !== null, 'the item to edit')
    typed(title(), 'Bank')
    const file = new File(['scan'], 'scan.txt', { type: 'text/plain' })
    const dropped = Object.assign(new Event('drop', { cancelable: true }), { dataTransfer: { files: [file] } })
    target.querySelector('.files')?.dispatchEvent(dropped)
    await until(() => target.textContent.includes('scan.txt'), 'the file')
    submitted(target.querySelector('form.edit'))
    closed()
    showing(PassTab, { tab: null, focused: true })
    await until(() => title()?.value === 'Bank', 'the item in the next tab, which waits for nothing')
    typed(title(), 'Bank account')
    submitted(target.querySelector('form.edit'))
    await until(() => title() === null, 'the item to be saved')
    const attach = vi.spyOn(pass, 'attach')
    answered()
    await until(() => attach.mock.settledResults[0]?.type === 'fulfilled', 'the save that was on the way')
    slow.mockRestore()
    attach.mockRestore()
    expect(pass.items.map((one) => one.attachments.map(({ name }) => name))).toEqual([['scan.txt']])
  })
  test('a vault changed elsewhere while its sheet is open keeps what was typed and what changed', async () => {
    const vault = await setUp()
    await pass.updateVault(vault, { mark: 'rocket' })
    const { menu } = await import('../../ui-kit/src/api')
    button('Vaults').click()
    flushSync()
    button('Vault options').click()
    menu.items.find((one) => one !== null && one.label === 'Edit vault')?.run()
    menu.hide()
    flushSync()
    const name = document.querySelector<HTMLInputElement>('form [aria-label="Name"]')
    typed(name, 'Family')
    await pass.updateVault(vault, { description: 'Ours', mark: undefined })
    submitted(name?.closest('form') ?? null)
    await vi.waitFor(() => expect(pass.vaults[0]).toMatchObject({ name: 'Family', description: 'Ours' }))
    expect(pass.vaults[0]?.mark).toBeUndefined()
  })
  test('shows an item with its password hidden, and copies through Pass', async () => {
    const vault = await setUp()
    const made = await pass.create(vault, login('Shop', { username: 'grace', password: SECRET }))
    const copied = vi.spyOn(pass, 'copy').mockResolvedValue(true)
    await until(() => target.querySelector(`[data-item="${made.id}"]`) !== null, 'the row')
    target.querySelector<HTMLButtonElement>(`[data-item="${made.id}"]`)?.click()
    await until(() => target.querySelector('[data-field="Password"]') !== null, 'the item')
    const field = target.querySelector('[data-field="Password"]')
    expect(target.textContent).not.toContain(SECRET)
    field?.querySelector<HTMLButtonElement>('.pass-tap')?.click()
    await until(() => copied.mock.calls.length > 0, 'the copy')
    expect(copied).toHaveBeenCalledWith(SECRET)
    field?.querySelector<HTMLButtonElement>('[aria-pressed]')?.click()
    flushSync()
    expect(field?.textContent).toContain(SECRET)
    copied.mockRestore()
  })
  test('Back on a tablet leaves an item for the list, as the arrow over the item does', async () => {
    closed()
    viewport.device = 'tablet'
    const wide = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700)
    showing(PassTab, { tab: null, focused: true })
    const made = await pass.create(await setUp(), login('Shop'))
    const row = () => target.querySelector<HTMLButtonElement>(`[data-item="${made.id}"]`)
    for (const back of [() => history.back(), () => button('Back').click()]) {
      await until(() => row() !== null, 'the row')
      row()?.click()
      await until(() => target.querySelector('article.item') !== null, 'the item')
      expect(target.querySelector('[data-columns="2"]')).not.toBeNull()
      back()
      await until(() => target.querySelector('article.item') === null, 'the list again')
    }
    wide.mockRestore()
    viewport.device = 'desktop'
  })
  test('one column always shows what is typed, and Back ends a selection before it leaves the list', async () => {
    closed()
    viewport.device = 'phone'
    const wide = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
    showing(PassTab, { tab: null, focused: true })
    const made = await pass.create(await setUp(), login('Shop'))
    await until(() => target.querySelector('[data-item]') !== null, 'the row')
    button('Select items').click()
    await until(() => target.querySelector('.picking') !== null, 'the selection')
    history.back()
    await until(() => target.querySelector('.picking') === null, 'no selection')
    expect(target.querySelector('[data-item]')).not.toBeNull()
    target.querySelector<HTMLButtonElement>('[data-item]')?.click()
    await until(() => target.querySelector('article.item') !== null, 'the item')
    await pass.remove([made.id])
    await until(() => target.querySelector('.list') !== null, 'the list, as the item is gone')
    button('Vaults').click()
    await until(() => target.querySelector('.side') !== null, 'the side')
    button('Settings').click()
    await until(() => target.querySelector('.settings') !== null, 'the settings')
    const title = () => target.querySelector<HTMLInputElement>('input.is-big')
    const { shortcuts } = await import('../../shortcuts/src/api')
    const search = vi.spyOn(shortcuts, 'pressed')
    const pressed = (id: string) => {
      search.mockImplementation((one) => one === id)
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }))
    }
    pressed('pass.new-login')
    await until(() => title() !== null, 'the item to edit, from the settings')
    typed(title(), 'Bank')
    pressed('pass.search')
    await until(() => prompt.open, 'the question')
    prompt.dismiss()
    await vi.waitFor(() => expect(prompt.open).toBe(false))
    expect(title()?.value).toBe('Bank')
    pressed('pass.search')
    await until(() => prompt.open, 'the question again')
    prompt.submit()
    await until(() => document.activeElement === target.querySelector('input[type=search]'), 'the search field')
    search.mockRestore()
    wide.mockRestore()
    viewport.device = 'desktop'
  })
  test.each([700, 1000])('Back leaves a list of Monitor for Monitor, %i wide', async (width) => {
    closed()
    viewport.device = 'tablet'
    const wide = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width)
    showing(PassTab, { tab: null, focused: true })
    await pass.create(await setUp(), login('Shop', { username: 'grace', password: 'abc123' }))
    const press = async (selector: string, words: string) => {
      const found = () =>
        [...target.querySelectorAll<HTMLButtonElement>(selector)].find((one) =>
          one.textContent.trim().startsWith(words),
        )
      await until(() => found() !== undefined, words)
      found()?.click()
    }
    await press('.side button', 'Monitor')
    for (const back of [() => history.back(), () => button('Back').click()]) {
      await press('[data-flag="weak"]', '')
      await until(() => target.querySelector('section.list') !== null, 'the list')
      back()
      await until(() => target.querySelector('.monitor') !== null, 'Monitor again')
    }
    wide.mockRestore()
    viewport.device = 'desktop'
  })
  test('locks, refuses a wrong password and opens for the right one', async () => {
    const vault = await setUp()
    const made = await pass.create(vault, login('Shop', { username: 'grace', password: SECRET }))
    await until(() => target.querySelector(`[data-item="${made.id}"]`) !== null, 'the row')
    pass.lock()
    await until(() => target.textContent.includes('Pass is locked'), 'the lock')
    expect(target.textContent).not.toContain('Shop')
    const field = target.querySelector<HTMLInputElement>('input[type=password]')
    typed(field, 'not it')
    submitted(target.querySelector('form'))
    await until(() => target.querySelector('[role=alert]') !== null, 'the wrong password said')
    expect(target.querySelector('[role=alert]')?.textContent).toContain('Wrong password')
    expect(pass.state).toBe('locked')
    typed(target.querySelector<HTMLInputElement>('input[type=password]'), PASSWORD)
    submitted(target.querySelector('form'))
    await until(() => pass.state === 'open', 'open again')
    await until(() => target.querySelector('.columns') !== null, 'the columns again')
  })
})
