import { answer, frameWord, heardLinks, method } from '../../platform/src/api'
import type { Screen } from './nav.svelte'

const SCREENS: readonly Screen[] = ['now', 'day', 'goals', 'stats']
export function screenOf(link: string): Screen | null {
  const found = /^orden-track:\/\/([a-z]+)\/?$/.exec(link.trim())
  return SCREENS.find((one) => one === found?.[1]) ?? null
}
export function linkIn(json: string): string {
  try {
    const held: unknown = JSON.parse(json)
    const link = typeof held === 'object' && held !== null ? (held as { link?: unknown }).link : ''
    return typeof link === 'string' ? link : ''
  } catch {
    return ''
  }
}
export function followLinks(show: (screen: Screen) => void): () => void {
  const shown = (link: string) => {
    const screen = screenOf(link)
    if (screen) show(screen)
  }
  const hearing = heardLinks(shown)
  const handed = method('handed')
  if (!handed) return hearing
  let gone = false
  const take = () =>
    void frameWord().then((word) => {
      if (word && !gone) shown(linkIn(handed(word)))
    })
  answer('__ordenHanded', take)
  take()
  return () => {
    gone = true
    answer('__ordenHanded', undefined)
    hearing()
  }
}
