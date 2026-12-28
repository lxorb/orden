import { quietly } from './asked'
import { getContext, setContext, untrack } from 'svelte'
import { every as ticking, inTime } from './timing'

export const SHOWN = Symbol('tab shown')
export function giveTabShown(shown: () => boolean): void {
  setContext(SHOWN, shown)
}
function tabShown(): () => boolean {
  return getContext<(() => boolean) | undefined>(SHOWN) ?? (() => true)
}
export function onceHidden(run: () => void): void {
  const shown = tabShown()
  $effect(() => (shown() ? run : undefined))
}
export function heldWhileShown(take: () => () => void): () => void {
  const shown = $effect.tracking() ? tabShown() : null
  if (!shown) return take()
  $effect.pre(() => (shown() ? untrack(take) : undefined))
  return () => undefined
}
export function whileShown(every: number | (() => number), run: () => void): void {
  const shown = tabShown()
  $effect(() => {
    if (!shown()) return
    const stop = ticking(run, typeof every === 'number' ? every : every())
    untrack(run)
    return stop
  })
}
class Loaded<K, V> {
  value = $state.raw<V>()
  constructor(readonly of: K) {}
}
export function loadedFor<K, V>(
  pick: () => K | null,
  load: (picked: K) => Promise<V>,
  seen: () => boolean = () => true,
) {
  const picked = $derived(pick())
  const now = $derived(picked === null ? null : new Loaded<K, V>(picked))
  $effect(() => {
    const into = now
    if (!into || !seen()) return
    let last = true
    void load(into.of)
      .then((value) => {
        if (last) into.value = value
      })
      .catch(quietly)
    return () => {
      last = false
    }
  })
  return {
    get now() {
      return now
    },
  }
}
const LONGEST = 2 ** 31 - 1
export async function until(ready: () => boolean, most = 8000): Promise<boolean> {
  if (ready()) return true
  let stop = (): void => undefined
  const came = new Promise<void>((go) => {
    const root = { runs: false }
    stop = $effect.root(() => {
      root.runs = true
      $effect(() => {
        if (ready()) go()
      })
    })
    if (!root.runs) throw new Error('until() hears nothing without effects: a test that waits is an .effect.test.ts')
  })
  return await inTime(came, Math.min(most, LONGEST)).finally(() => stop())
}
