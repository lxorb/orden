import { settingsPartsIn } from '@orden/contracts'
import { expect, onTestFinished, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const TOKEN = 'f3a1'.repeat(16)
const minted = vi.hoisted(() => ({ names: [] as string[], give: [] as ((minted: { token: string }) => void)[] }))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<object>()),
  isDesktop: true,
  platform: () => 'linux',
  storedText: () => 'other',
  invoke: (command: string, { name }: { name?: string } = {}) => {
    if (command !== 'agents_mint') return Promise.resolve(command === 'mcp_program' ? '/usr/bin/orden' : [])
    minted.names.push(name ?? '')
    return new Promise((done) => minted.give.push(done))
  },
}))
vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => undefined) }))
await import('../src/api')
const pressing = (named: string) =>
  [...document.querySelectorAll('button')].find((one) => one.textContent.trim() === named)
test('a token for another machine pressed for twice is one token, and it is shown', async () => {
  const view = await settingsPartsIn('ai')[0]?.load()
  onTestFinished(view?.show(document.body, { detail: () => undefined }) ?? (() => undefined))
  await settle()
  pressing('A client on another machine?')?.click()
  await settle()
  const name = document.querySelector<HTMLInputElement>('input[aria-label="Name"]')
  if (!name?.form) throw new Error('there is nowhere to write the name')
  name.value = 'Laptop'
  name.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
  name.form.requestSubmit()
  name.form.requestSubmit()
  await settle()
  name.form.requestSubmit()
  expect(minted.names).toEqual(['Laptop'])
  minted.give[0]?.({ token: TOKEN })
  await settle()
  expect(document.body.textContent).toContain(TOKEN)
  expect(minted.names).toEqual(['Laptop'])
})
