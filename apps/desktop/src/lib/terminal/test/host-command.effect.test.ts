import { settingsPartsIn } from '@orden/contracts'
import { expect, test, vi } from 'vitest'

interface Kept {
  about: Record<string, unknown>
}
const crate = vi.hoisted((): { kept: Kept } => ({ kept: { about: { pi: { colour: '4' } } } }))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isDesktop: true,
  invoke: (command: string, args: { kept: Kept }) => {
    if (command === 'remote_keep') crate.kept = args.kept
    if (command === 'remote_keep') return Promise.resolve(crate.kept)
    if (command === 'remote_hosts')
      return Promise.resolve({ config: [{ id: 'pi', also: [] }], kept: crate.kept, file: null })
    return Promise.resolve([])
  },
}))
await import('../src/api')
test('the Command field of a host keeps what was typed, and clearing it takes the command out', async () => {
  const part = settingsPartsIn('terminal').find((one) => one.order === 1)
  const view = await part?.load()
  const close = view?.show(document.body, { detail: () => undefined })
  const found = <T extends Element>(selector: string) =>
    vi.waitFor(() => {
      const one = document.querySelector<T>(selector)
      if (!one) throw new Error(`no ${selector}`)
      return one
    })
  const host = await found<HTMLButtonElement>('[aria-label=pi] .open')
  host.click()
  const field = await found<HTMLInputElement>('input[aria-label=Command]')
  const typed = (text: string) => {
    field.value = text
    field.dispatchEvent(new Event('change', { bubbles: true }))
  }
  typed(' tmux new -A -s dira ')
  await vi.waitFor(() => expect(crate.kept.about.pi).toEqual({ colour: '4', command: 'tmux new -A -s dira' }))
  typed(' ')
  await vi.waitFor(() => expect(crate.kept.about.pi).toEqual({ colour: '4' }))
  close?.()
})
