import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../accounts/src/account.svelte', () => ({
  account: { accountToken: null, forgetWithSession: () => undefined, holdsNoAccount: () => undefined },
}))
const { hush } = await import('./hush.svelte')
const { priorities } = await import('./priorities.svelte')
function anotherWindowWrote(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value))
  window.dispatchEvent(new StorageEvent('storage', { key }))
}
afterEach(() => localStorage.clear())
describe('chat settings changed in another window', () => {
  test('keep its hours when this window turns the sound on', () => {
    const hours = { days: [1, 2], from: 60, to: 120 }
    anotherWindowWrote('orden.chat-hush', {
      hours,
      previews: true,
      sound: false,
    })
    hush.setSound(true)
    expect(JSON.parse(localStorage.getItem('orden.chat-hush') ?? '{}')).toMatchObject({
      hours,
      sound: true,
    })
  })
  test('keep its priority lessons when this window turns priorities off', () => {
    const lesson = { title: 'Lunch', from: 'Lucile', words: 'fire!', level: 'urgent' }
    anotherWindowWrote('orden:chat-priorities', {
      on: true,
      assigned: {},
      lessons: [lesson],
    })
    priorities.setOn(false)
    expect(JSON.parse(localStorage.getItem('orden:chat-priorities') ?? '{}')).toMatchObject({
      on: false,
      lessons: [lesson],
    })
  })
})
