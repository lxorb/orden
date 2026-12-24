import { door } from '@orden/markdown/door'
export const HISTORY = 'orden:web-visits'
const OWN = 'note_'
export function ownStore(own: string | null | undefined): string | null {
  return own ? `${OWN}${own}` : null
}
export function ownOf(store: string): string | null {
  return (store.startsWith(OWN) && store.slice(OWN.length)) || null
}
export function freshOwn(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders from it; read on a press
const copying = new Map<string, number>()
export function isCopying(own: string): boolean {
  return (copying.get(own) ?? 0) > 0
}
export async function copyingOut<T>(own: string, copy: () => Promise<T>): Promise<T> {
  copying.set(own, (copying.get(own) ?? 0) + 1)
  try {
    return await copy()
  } finally {
    const left = (copying.get(own) ?? 1) - 1
    if (left > 0) copying.set(own, left)
    else copying.delete(own)
  }
}
class WebData {
  private readonly merging = door(() => import('./merged').then((one) => one.mergeOld()))
  async store(own: string | null | undefined): Promise<string | null> {
    await this.merged()
    return ownStore(own)
  }
  history(): typeof HISTORY {
    return HISTORY
  }
  merged(): Promise<void> {
    return this.merging()
  }
}
export const webData = new WebData()
