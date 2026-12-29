import { blank } from '@orden/pass/envelope'
import type { Item } from '@orden/pass/types'
import type { LinkRow } from '@orden/pass/wire'
import { expect, test, vi } from 'vitest'
import { LINK_LIVES } from './link-make'

const kept: LinkRow[] = []
const api = {
  createLink: (sent: Omit<LinkRow, 'seen' | 'created'>) => {
    if (kept.some((one) => one.id === sent.id)) return Promise.reject(new Error('that id is taken'))
    kept.push({ ...sent, seen: 0, created: 1 })
    return Promise.reject(new TypeError('Failed to fetch'))
  },
  links: () => Promise.resolve(kept),
}
vi.mock('./share-call', () => ({ signedSharing: () => ({ api, origin: 'https://orden.so' }) }))
const item = { id: 'i', vault: 'v', content: { ...blank('login'), title: 'Bank' } } as Item
vi.mock('./store.svelte', () => ({ pass: { itemOnAccount: () => Promise.resolve(item) } }))
const { createLink } = await import('./links')
test('a secure link whose answer was lost is the one that was made, not a second (lxorb/orden-issues#3004)', async () => {
  const { link } = await createLink('i', { expires: LINK_LIVES[0], views: null })
  expect(kept).toEqual([link])
})
