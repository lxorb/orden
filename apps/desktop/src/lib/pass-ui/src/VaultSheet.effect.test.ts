import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forgetLocal } from '../../pass-sync/src/local'
import { button, closed, draw, landed, target, typed } from '../test/drawn'
import { opened, pass } from '../test/opened'

const { PassUi } = await import('../../pass-sync/src/ui.svelte')
const VaultSheet = (await import('./VaultSheet.svelte')).default
beforeEach(async () => {
  pass.lock()
  await forgetLocal()
  await opened()
  landed()
})
afterEach(closed)
test('a vault changed elsewhere while its sheet is open keeps what was typed and what changed', async () => {
  const id = pass.vaults[0]?.id ?? ''
  await pass.updateVault(id, { mark: 'rocket' })
  const ui = new PassUi(null)
  ui.sheet = { kind: 'vault', vault: id }
  draw(VaultSheet, { ui })
  typed(target.querySelector<HTMLInputElement>('input[aria-label="Name"]'), 'Family')
  await pass.updateVault(id, { description: 'Ours', mark: undefined })
  button('Save').click()
  await vi.waitFor(() => expect(ui.sheet).toBe(null))
  expect(pass.vaults[0]).toMatchObject({ name: 'Family', description: 'Ours', color: 'purple' })
  expect(pass.vaults[0]?.mark).toBeUndefined()
})
