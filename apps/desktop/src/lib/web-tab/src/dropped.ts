import { invoke, without } from '../../platform/src/api'
import { sitesSince } from './clearing'
import { given } from './pages.svelte'
import { freshOwn, ownStore, webData } from './web-data.svelte'

export function drop(own: string): void {
  given.change((held) => ({ ...held, [own]: freshOwn() }))
}
export async function sweep(): Promise<void> {
  for (const [own, drop] of Object.entries(given.now)) {
    const still = () => given.now[own] === drop
    if (!still()) continue
    const asked = { store: ownStore(own), sites: sitesSince([webData.history()], 0) }
    const cleared = await invoke<boolean>('web_drop', asked).catch(() => false)
    if (cleared && still()) given.change((held) => without(held, own))
  }
}
