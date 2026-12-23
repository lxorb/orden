import { untrack } from 'svelte'
import { closeOnBack } from './backstack.svelte'
import { overlays } from './overlays'

type Rest = Parameters<typeof overlays.show> extends [unknown, ...infer More] ? More : never
export function layer(open: boolean, close: () => void, ...rest: Rest): (() => void) | undefined {
  if (!open) return
  return untrack(() => {
    const uncover = overlays.show(close, ...rest)
    const stay = closeOnBack(true, close)
    return () => {
      uncover()
      stay?.()
    }
  })
}
