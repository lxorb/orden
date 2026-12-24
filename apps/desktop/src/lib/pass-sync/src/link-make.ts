import { newKey } from '@orden/pass/crypto'
import type { Item } from '@orden/pass/types'
import type { LinkRow } from '@orden/pass/wire'
import { surely } from '../../accounts/src/api'
import { linkUrl, newLinkId, sealedLink } from '../../pass-links/src/api'
import type { ShareApi } from './share-api'

const HOUR = 3600e3
const DAY = 24 * HOUR
export const LINK_LIVES = [HOUR, DAY, 7 * DAY, 14 * DAY, 30 * DAY] as const
export type LinkLife = (typeof LINK_LIVES)[number]
export interface LinkOptions {
  expires: LinkLife
  views: number | null
}
export interface MadeLink {
  url: string
  link: LinkRow
}
export async function madeLink(
  api: Pick<ShareApi, 'createLink' | 'links'>,
  origin: string,
  item: Pick<Item, 'id' | 'vault' | 'content'>,
  options: LinkOptions,
  now: number = Date.now(),
): Promise<MadeLink> {
  const key = newKey()
  const id = newLinkId()
  const body = await sealedLink(key, id, item.content)
  const sent = { id, vault: item.vault, item: item.id, body, expires: now + options.expires, views: options.views }
  const make = () => api.createLink(sent)
  const link = await surely(make, () =>
    make().catch(async (error: unknown) => {
      const made = (await api.links()).find((one) => one.id === id)
      if (!made) throw error
      return made
    }),
  )
  return { url: linkUrl(origin, id, key), link }
}
