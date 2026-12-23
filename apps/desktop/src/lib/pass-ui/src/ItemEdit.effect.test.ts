import { blank } from '@orden/pass/envelope'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { closed, showing, target, typed } from '../test/drawn'
import { opened, pass } from '../test/opened'

const { PassUi } = await import('../../pass-sync/src/ui.svelte')
const ItemEdit = (await import('./ItemEdit.svelte')).default
beforeAll(opened)
afterEach(closed)
const shownWith = (ui: InstanceType<typeof PassUi>) => showing(ItemEdit, { ui })
function saveButton(): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>('button[type="submit"]')
  if (!button) throw new Error('no save')
  return button
}
async function saved(ui: InstanceType<typeof PassUi>) {
  target.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
  await vi.waitFor(() => expect(ui.editing).toBeNull())
  flushSync()
}
describe('editing an item', () => {
  test('cannot save without a title', async () => {
    const ui = new PassUi(null)
    await ui.newItem(blank('login'))
    shownWith(ui)
    expect(saveButton().disabled).toBe(true)
    typed(target.querySelector('input.is-big'), 'Bank')
    expect(saveButton().disabled).toBe(false)
    expect(ui.dirty).toBe(true)
  })
  test('creates a login, then changes it', async () => {
    const ui = new PassUi(null)
    await ui.newItem(blank('login'))
    shownWith(ui)
    typed(target.querySelector('input.is-big'), 'Mail')
    typed(target.querySelector('input[autocomplete="new-password"]'), 'hunter2-very-secret')
    await saved(ui)
    const made = pass.items.find((one) => one.content.title === 'Mail')
    expect(made?.content.kind === 'login' && made.content.password).toBe('hunter2-very-secret')
    expect(ui.view.item).toBe(made?.id)
    closed()
    if (!made) throw new Error('not made')
    await ui.edit(made.id)
    shownWith(ui)
    const title = target.querySelector<HTMLInputElement>('input.is-big')
    expect(title?.value).toBe('Mail')
    expect(ui.dirty).toBe(false)
    typed(title, 'Mail at work')
    await saved(ui)
    const changed = pass.items.find((one) => one.id === made.id)
    expect(changed?.content.title).toBe('Mail at work')
    expect(changed?.rev).toBeGreaterThan(made.rev)
  })
  test('an item saved late leaves the new one begun after it alone', async () => {
    const ui = new PassUi(null)
    await ui.newItem(blank('login'))
    shownWith(ui)
    typed(target.querySelector('input.is-big'), 'First')
    target.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
    ui.dirty = false
    await ui.newItem(blank('note'))
    const second = ui.editing
    await vi.waitFor(() => expect(pass.items.some((one) => one.content.title === 'First')).toBe(true))
    await settle()
    expect(second).not.toBeNull()
    expect(ui.editing).toBe(second)
  })
  test('leaves an item where it was moved to meanwhile, and what else was changed in it', async () => {
    const made = await pass.create(pass.vaults[0]?.id ?? '', { ...blank('login'), title: 'Lease', password: 'old' })
    const ui = new PassUi(null)
    await ui.edit(made.id)
    shownWith(ui)
    typed(target.querySelector('input.is-big'), 'Lease 2027')
    const work = await pass.createVault({ name: 'Work' })
    await pass.move([made.id], work.id)
    await pass.update(made.id, (now) => ({ ...now, password: 'new' }))
    await saved(ui)
    expect(pass.items.find((one) => one.id === made.id)).toMatchObject({
      vault: work.id,
      content: { title: 'Lease 2027', password: 'new' },
    })
  })
  test('shows the expiry of an imported card as it is typed', async () => {
    const ui = new PassUi(null)
    await ui.newItem({ ...blank('card'), title: 'Imported', expiry: '2029-04' })
    shownWith(ui)
    const expiry = target.querySelector<HTMLInputElement>('input[placeholder="MM/YY"]')
    expect(expiry?.value).toBe('04/29')
    typed(expiry, '04/2028')
    await saved(ui)
    const card = pass.items.find((one) => one.content.title === 'Imported')?.content
    expect(card?.kind === 'card' && card.expiry).toBe('04/28')
  })
  test('says a 2FA secret it cannot read', async () => {
    const ui = new PassUi(null)
    await ui.newItem(blank('login'))
    shownWith(ui)
    const fields = [...target.querySelectorAll<HTMLInputElement>('input[type="password"]')]
    const secret = fields.find((one) => one.autocomplete !== 'new-password') ?? null
    typed(secret, 'not a secret!')
    expect(secret?.getAttribute('aria-invalid')).toBe('true')
    expect(target.querySelector('[role="alert"]')).not.toBeNull()
  })
})
