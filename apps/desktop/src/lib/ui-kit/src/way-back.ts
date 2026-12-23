import { getContext, setContext } from 'svelte'

const BACK = Symbol('way back')
export function giveWayBack(back: () => void): void {
  setContext(BACK, back)
}
export function wayBack(): (() => void) | undefined {
  return getContext<(() => void) | undefined>(BACK)
}
