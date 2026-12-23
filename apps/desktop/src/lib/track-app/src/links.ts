import { eachHanded, heardLinks } from '../../platform/src/api'
import type { Screen } from './nav.svelte'

const SCREENS: readonly Screen[] = ['now', 'day', 'stats']
export function screenOf(link: string): Screen | null {
  const found = /^orden-track:\/\/([a-z]+)\/?$/.exec(link.trim())
  return SCREENS.find((one) => one === found?.[1]) ?? null
}
export function followLinks(show: (screen: Screen) => void): () => void {
  const shown = (link: string) => {
    const screen = screenOf(link)
    if (screen) show(screen)
  }
  const ends = [heardLinks(shown), eachHanded(({ link }) => shown(link))]
  return () => {
    for (const end of ends) end()
  }
}
