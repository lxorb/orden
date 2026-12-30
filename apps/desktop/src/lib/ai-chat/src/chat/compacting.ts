import { SvelteMap } from 'svelte/reactivity'
import { until } from './stopping'

const under = new SvelteMap<string, { since: number; share: number | null }>()
export const compacting = {
  of: (id: string) => under.get(id),
  begin(id: string): void {
    if (!under.has(id)) under.set(id, { since: Date.now(), share: null })
  },
  reached(id: string, share: number): void {
    const now = under.get(id)
    if (now) under.set(id, { ...now, share })
  },
  end: (id: string) => void under.delete(id),
}
export async function whileCompacting<T>(id: string, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  compacting.begin(id)
  try {
    return await until(signal, work())
  } finally {
    compacting.end(id)
  }
}
