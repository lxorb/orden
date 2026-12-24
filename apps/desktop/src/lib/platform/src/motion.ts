import {
  fade as fading,
  fly as flying,
  scale as scaling,
  slide as sliding,
  type TransitionConfig,
} from 'svelte/transition'

const STILL = '(prefers-reduced-motion: reduce)'
const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(STILL) : null
export const stillness = (): boolean => query?.matches ?? false
export const dur = (ms: number): number => (stillness() ? 0 : ms)
export const calm = (ms: number): number => ms
export const LAYER = {
  get fade(): number {
    return dur(130)
  },
  get rise(): number {
    return dur(190)
  },
  start: 0.97,
} as const
function moving<Params extends { delay?: number; duration?: number }>(
  move: (node: Element, params?: Params) => TransitionConfig,
): (node: Element, params?: Params) => TransitionConfig {
  return (node, params) => {
    const { delay = 0, duration } = params ?? {}
    return duration === 0 ? { delay, duration } : move(node, params)
  }
}
export const fade = moving(fading)
export const fly = moving(flying)
export const scale = moving(scaling)
export const slide = moving(sliding)
