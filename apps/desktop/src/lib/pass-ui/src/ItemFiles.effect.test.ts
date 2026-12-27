import { blank } from '@orden/pass/envelope'
import type { Item, Passkey } from '@orden/pass/types'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { closed, showing, target } from '../test/drawn'
import { opened, pass } from '../test/opened'

const fake = vi.hoisted(() => ({
  confirm: vi.fn(),
  delivered: [] as { name: string; extension: string; bytes: Uint8Array }[],
  chosen: [] as File[],
}))
vi.mock('../../ui-controls/src/choose-files', () => ({
  chooseFiles: () => Promise.resolve(fake.chosen.splice(0)),
}))
vi.mock('../../ui-kit/src/prompt.svelte', () => ({
  prompt: { confirm: fake.confirm },
}))
vi.mock('../../files-out/src/save', () => ({
  deliver: (name: string, extension: string, _label: string, payload: { bytes: Uint8Array }) => {
    fake.delivered.push({ name, extension, bytes: payload.bytes })
    return Promise.resolve(name)
  },
}))
const { PassUi } = await import('../../pass-sync/src/ui.svelte')
const ItemView = (await import('./ItemView.svelte')).default
const ItemEdit = (await import('./ItemEdit.svelte')).default
let vault = ''
beforeAll(async () => {
  await opened()
  pass.fileSource = () => Promise.resolve(null)
  vault = pass.vaults[0]?.id ?? ''
})
beforeEach(() => {
  fake.confirm.mockReset()
  fake.confirm.mockResolvedValue(true)
  fake.delivered.length = 0
})
afterEach(closed)
const viewing = (item: Item) => showing(ItemView, { ui: new PassUi(null), item })
const editing = (ui: InstanceType<typeof PassUi>) => showing(ItemEdit, { ui })
function press(label: string) {
  const button = target.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  if (!button) throw new Error(`no button ${label}`)
  button.click()
  flushSync()
}
function attach(file: File) {
  fake.chosen.push(file)
  const button = [...target.querySelectorAll<HTMLButtonElement>('button')].find(
    (one) => one.textContent.trim() === 'Attach file',
  )
  if (!button) throw new Error('no Attach file')
  button.click()
}
function current(id: string): Item {
  const item = pass.items.find((one) => one.id === id)
  if (!item) throw new Error('gone')
  return item
}
describe('the files of an item', () => {
  test('are listed with their size, saved by Download and taken off by Remove', async () => {
    const made = await pass.create(vault, { ...blank('note'), title: 'Passport' })
    const item = await pass.attach(made.id, {
      id: 'passport-1',
      name: 'passport.pdf',
      type: 'application/pdf',
      bytes: new Uint8Array(2048).fill(1),
    })
    viewing(item)
    const row = target.querySelector('[data-file="passport.pdf"]')
    expect(row?.textContent).toContain('2.0 KB')
    press('Download passport.pdf')
    await vi.waitFor(() => expect(fake.delivered).toHaveLength(1))
    expect(fake.delivered[0]).toMatchObject({ name: 'passport', extension: 'pdf' })
    expect(fake.delivered[0]?.bytes.length).toBe(2048)
    press('Remove passport.pdf')
    await vi.waitFor(() => expect(current(made.id).attachments).toEqual([]))
    expect(fake.confirm).toHaveBeenCalledOnce()
  })
  test('are attached while editing and kept on save', async () => {
    const made = await pass.create(vault, { ...blank('note'), title: 'Lease' })
    const ui = new PassUi(null)
    await ui.edit(made.id)
    editing(ui)
    attach(new File([new Uint8Array([1, 2, 3])], 'lease.txt', { type: 'text/plain' }))
    await vi.waitFor(() => expect(target.textContent).toContain('lease.txt'))
    expect(ui.dirty).toBe(true)
    target.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(ui.editing).toBeNull())
    const [attachment] = current(made.id).attachments
    expect(attachment).toMatchObject({ name: 'lease.txt', type: 'text/plain', size: 3 })
    expect(await pass.fileBytes(made.id, attachment?.id ?? '')).toEqual(new Uint8Array([1, 2, 3]))
  })
  test('are attached to a new item, which is made once even when a file had to be tried again', async () => {
    const ui = new PassUi(null)
    await ui.newItem({ ...blank('note'), title: 'Will' })
    editing(ui)
    attach(new File(['hello'], 'will.txt', { type: 'text/plain' }))
    await vi.waitFor(() => expect(target.textContent).toContain('will.txt'))
    vi.spyOn(pass, 'attach').mockRejectedValueOnce(new Error('disk full'))
    const save = () => target.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
    save()
    await vi.waitFor(() => expect(target.querySelector('[role="alert"]')).not.toBeNull())
    flushSync()
    save()
    await vi.waitFor(() => expect(ui.editing).toBeNull())
    const wills = pass.items.filter((one) => one.content.title === 'Will')
    expect(wills.map((one) => one.attachments.map((file) => file.name))).toEqual([['will.txt']])
  })
})
describe('the passkeys of a login', () => {
  const passkey: Passkey = {
    id: 'pk1',
    rpId: 'github.com',
    rpName: 'GitHub',
    userName: 'ada',
    userDisplayName: 'Ada',
    userHandle: 'aGFuZGxl',
    credentialId: 'Y3JlZA',
    privateKey: 'cHJpdg',
    algorithm: -7,
    counter: 0,
    created: Date.UTC(2026, 0, 2),
    note: '',
  }
  test('are shown with their site and user, and can be removed', async () => {
    const made = await pass.create(vault, {
      ...blank('login'),
      title: 'GitHub',
      passkeys: [passkey],
    })
    viewing(made)
    const row = target.querySelector('[data-passkey="github.com"]')
    expect(row?.textContent).toContain('ada')
    expect(row?.textContent).toContain('GitHub')
    expect(row?.textContent).toContain('2026')
    press('Remove the passkey for github.com')
    await vi.waitFor(() => {
      const after = current(made.id).content
      expect(after.kind === 'login' && after.passkeys).toEqual([])
    })
  })
  test('one is taken off the login it was asked for, whatever is shown by the answer (lxorb/orden-issues#3111)', async () => {
    const content = { ...blank('login'), title: 'GitHub', passkeys: [passkey] }
    const asked = await pass.create(vault, content)
    const other = await pass.create(vault, content)
    let answer = (_: boolean): void => undefined
    fake.confirm.mockReturnValue(new Promise<boolean>((done) => (answer = done)))
    let shown = asked
    showing(ItemView, {
      ui: new PassUi(null),
      get item() {
        return shown
      },
    })
    press('Remove the passkey for github.com')
    shown = other
    answer(true)
    const kept = (id: string) => {
      const { content } = current(id)
      return content.kind === 'login' && content.passkeys.length
    }
    await vi.waitFor(() => expect([kept(asked.id), kept(other.id)]).toEqual([0, 1]))
  })
  test('cannot be removed in the trash', async () => {
    const made = await pass.create(vault, { ...blank('login'), title: 'Old', passkeys: [passkey] })
    await pass.trash([made.id])
    viewing(current(made.id))
    expect(target.querySelector('[data-passkey="github.com"]')).not.toBeNull()
    expect(target.querySelector('button[aria-label="Remove the passkey for github.com"]')).toBeNull()
  })
})
describe('an SSH key', () => {
  test('is made by Generate key and shows its fingerprint', async () => {
    const ui = new PassUi(null)
    await ui.newItem({ ...blank('ssh'), title: 'Server' })
    editing(ui)
    const generate = await vi.waitFor(() => {
      const button = [...target.querySelectorAll('button')].find((one) => one.textContent.trim() === 'Generate key')
      if (!button) throw new Error('no generate')
      return button
    })
    generate.click()
    await vi.waitFor(() => {
      const areas = [...target.querySelectorAll('textarea')].map((one) => one.value)
      expect(areas.some((one) => one.startsWith('-----BEGIN OPENSSH PRIVATE KEY-----'))).toBe(true)
      expect(areas.some((one) => one.startsWith('ssh-ed25519 AAAA'))).toBe(true)
    })
    target.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(ui.editing).toBeNull())
    const key = pass.items.find((one) => one.content.title === 'Server')
    if (key?.content.kind !== 'ssh') throw new Error('no key')
    expect(key.content.publicKey).toMatch(/^ssh-ed25519 \S+ Server$/)
    closed()
    viewing(key)
    await vi.waitFor(() => expect(target.querySelector('[data-field="Fingerprint"]')?.textContent).toMatch(/SHA256:/))
  })
})
