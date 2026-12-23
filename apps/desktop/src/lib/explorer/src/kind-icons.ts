import { SvelteMap } from 'svelte/reactivity'
import { invoke, isDesktop } from '../../platform/src/api'
import { Few } from './few'
import { endingOf } from './order'

type Ask = (ending: string) => Promise<string | null>
export function kindOf(name: string): string {
  const ending = endingOf(name)
  return /^[a-z0-9_+-]{1,16}$/.test(ending) ? ending : ''
}
export class KindIcons {
  readonly #shown = new SvelteMap<string, string>()
  readonly #asked = new Set<string>()
  readonly #few: Few<string> | null
  constructor(ask: Ask | null) {
    this.#few =
      ask &&
      new Few(async (kind) => {
        const url = await ask(kind).catch(() => null)
        if (url) this.#shown.set(kind, url)
      })
  }
  of(name: string): string | null {
    const kind = kindOf(name)
    const few = this.#few
    if (few && !this.#asked.has(kind)) {
      this.#asked.add(kind)
      few.waiting.push(kind)
      queueMicrotask(() => few.next())
    }
    return this.#shown.get(kind) ?? null
  }
}
export const kindIcons = new KindIcons(
  isDesktop ? (ending) => invoke<string | null>('explorer_icon', { ending }) : null,
)
