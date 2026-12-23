import { providePort } from '@orden/contracts'
import { blank, newEnvelope } from '@orden/pass/envelope'
import type { Content, Item } from '@orden/pass/types'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { closed, showing, target, vaultAs } from '../test/drawn'
import { opened, pass } from '../test/opened'

const { PassUi } = await import('../../pass-sync/src/ui.svelte')
const { menu } = await import('../../ui-kit/src/api')
const ItemView = (await import('./ItemView.svelte')).default
const SECRET = 'wifi-pass-hidden-1'
const TOTP = 'JBSWY3DPEHPK3PXP'
function itemIn(vault: string, content: Content): Item {
  return { ...newEnvelope(content, 1), id: `${vault}-${content.kind}`, vault, rev: 1 }
}
const viewing = (item: Item) => showing(ItemView, { ui: new PassUi(null), item })
function menuLabels(): string[] {
  target.querySelector<HTMLButtonElement>('button[aria-label="More"]')?.click()
  flushSync()
  const labels = menu.items.flatMap((one) => (one === null ? [] : [one.label]))
  menu.hide()
  return labels
}
beforeAll(async () => {
  await opened()
  const vaults = [...pass.vaults, { ...vaultAs('viewer', true), id: 'hidden' }, { ...vaultAs('viewer'), id: 'open' }]
  vi.spyOn(pass, 'vaults', 'get').mockReturnValue(vaults)
})
afterEach(closed)
const wifi = (): Content => ({ ...blank('wifi'), title: 'Home', ssid: 'Home', password: SECRET })
const login = (): Content => ({ ...blank('login'), title: 'Bank', totp: TOTP })
test('an action that fails says so', async () => {
  const say = vi.fn()
  providePort('shell.notice', { say })
  vi.spyOn(pass, 'pin').mockRejectedValueOnce(new Error('the disk is full'))
  viewing(itemIn(pass.vaults[0]?.id ?? '', login()))
  expect(menuLabels()).toContain('Pin')
  menu.items.find((one) => one?.label === 'Pin')?.run()
  await vi.waitFor(() => expect(say).toHaveBeenCalledWith('the disk is full'))
})
describe('an item in a vault that hides passwords from its viewers', () => {
  test('shows a viewer no 2FA code, no WiFi QR code, and nothing to do with the item', () => {
    viewing(itemIn('hidden', login()))
    expect(target.querySelector('.totp')).toBeNull()
    expect(target.querySelector('[data-field="2FA code"][data-sealed]')).not.toBeNull()
    expect(target.querySelectorAll('.acts button')).toHaveLength(0)
    closed()
    viewing(itemIn('hidden', wifi()))
    expect(target.textContent).not.toContain('Show QR code')
    expect(target.textContent).not.toContain(SECRET)
  })
  test('shows them all where the vault does not hide them', () => {
    viewing(itemIn('open', login()))
    expect(target.querySelector('.totp')).not.toBeNull()
    expect(menuLabels()).toEqual(['Duplicate', 'History'])
    closed()
    viewing(itemIn('open', wifi()))
    expect(target.textContent).toContain('Show QR code')
  })
})
