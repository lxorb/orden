import type { LinkRow } from '@orden/pass/wire'
import { surely } from '../../accounts/src/api'
import { madeLink, type LinkOptions, type MadeLink } from './link-make'
import type { NewLink } from './share-api'
import { signedSharing } from './share-call'
import { pass } from './store.svelte'

export type { LinkOptions, MadeLink } from './link-make'
export async function createLink(id: string, options: LinkOptions): Promise<MadeLink> {
  const { api, origin } = signedSharing()
  const item = await pass.itemOnAccount(id)
  const once = (sent: NewLink) => {
    const make = () => api.createLink(sent)
    return surely(make, () =>
      make().catch(async (error: unknown) => {
        const made = (await api.links()).find((one) => one.id === sent.id)
        if (!made) throw error
        return made
      }),
    )
  }
  return await madeLink({ createLink: once }, origin, item, options)
}
export async function links(): Promise<LinkRow[]> {
  return await signedSharing().api.links()
}
export async function removeLink(id: string): Promise<void> {
  await signedSharing().api.removeLink(id)
}
export async function removeExpired(): Promise<number> {
  return await signedSharing().api.removeExpired()
}
