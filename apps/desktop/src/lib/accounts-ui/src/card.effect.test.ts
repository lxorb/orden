import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const loading = vi.hoisted(() => ({ asked: 0, drawn: 0 }))
vi.mock('./ProfileCard.svelte', () => ({
  get default() {
    loading.asked += 1
    if (loading.asked <= 2) throw new Error('the chunk did not come')
    return () => {
      loading.drawn += 1
      return {}
    }
  },
}))
const { card, showProfile } = await import('./card.svelte')
test('a profile whose code did not come is drawn once by the next press, and never twice', async () => {
  showProfile('ada', document.body)
  await vi.waitFor(() => expect(loading.asked).toBe(2), 5000)
  await settle()
  expect(loading.drawn).toBe(0)
  for (const id of ['ada', 'bo']) showProfile(id, document.body)
  await vi.waitFor(() => expect(loading.drawn).toBe(1))
  showProfile('ada', document.body)
  await settle()
  expect(loading.drawn).toBe(1)
  expect(card.shown?.id).toBe('ada')
})
