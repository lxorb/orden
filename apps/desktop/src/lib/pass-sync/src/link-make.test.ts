import { blank } from '@orden/pass/envelope'
import type { LinkRow } from '@orden/pass/wire'
import { expect, test } from 'vitest'
import { LINK_LIVES, madeLink } from './link-make'
import type { NewLink } from './share-api'

test('a secure link whose answer was lost is the one that was made, not a second (lxorb/orden-issues#3004)', async () => {
  const kept: LinkRow[] = []
  const api = {
    createLink: (sent: NewLink) => {
      if (kept.some((one) => one.id === sent.id)) return Promise.reject(new Error('that id is taken'))
      kept.push({ ...sent, seen: 0, created: 1 })
      return Promise.reject(new TypeError('Failed to fetch'))
    },
    links: () => Promise.resolve(kept),
  }
  const item = { id: 'i', vault: 'v', content: { ...blank('login'), title: 'Bank' } }
  const { link } = await madeLink(api, 'https://orden.so', item, { expires: LINK_LIVES[0], views: null })
  expect(kept).toEqual([link])
})
