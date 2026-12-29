import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const heard = new Map<string, (event: { payload: unknown }) => void>()
const answers: ((later: boolean) => void)[] = []
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    listen: (name: string, tell: (event: { payload: unknown }) => void) => {
      heard.set(name, tell)
      return Promise.resolve(() => undefined)
    },
  }),
}))
const { hearHere, hearPresses } = await import('./api')
const did: string[] = []
await hearPresses(
  () => new Promise((go) => answers.push(go)),
  ({ press }, later) => did.push(`press ${press}${later ? ' too late' : ''}`),
)
await hearHere('orden://web-key', ({ key }) => did.push(`key ${key}`))
await hearHere('orden://keyboard-lent', () => did.push('lent'))
await hearHere('orden://web-icon', () => {
  throw new Error('no icon')
})
await hearHere('orden://quit', () => did.push('quit'))
const says = (name: string, payload: unknown = null) => heard.get(name)?.({ payload })
const presses = (press: number) => says('orden://web-chosen', { tab: 'a', press })
const answered = async (later: boolean) => {
  answers.shift()?.(later)
  await settle()
}
const reported = vi.fn()
vi.stubGlobal('reportError', reported)
test('what a page says after a press waits for the press, in the order it was said, and nothing else waits', async () => {
  says('orden://web-key', { key: 'a' })
  presses(1)
  says('orden://web-key', { key: 'b' })
  says('orden://web-icon')
  says('orden://keyboard-lent')
  presses(2)
  says('orden://web-key', { key: 'c' })
  says('orden://quit')
  expect(did).toEqual(['key a', 'quit'])
  await answered(true)
  expect(did.slice(2)).toEqual(['press 1 too late', 'key b', 'lent'])
  expect(reported).toHaveBeenCalledExactlyOnceWith(new Error('no icon'))
  await answered(false)
  expect(did.slice(5)).toEqual(['press 2', 'key c'])
  says('orden://web-key', { key: 'd' })
  expect(did.at(-1)).toBe('key d')
})
