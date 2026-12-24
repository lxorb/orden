import type { Scheme } from '@orden/contracts'
import { type Rgb, rgbOf } from '../../theme/src/api'

function painted(said: string): Rgb | null {
  const probe = document.createElement('span')
  probe.style.color = said
  probe.hidden = true
  document.documentElement.append(probe)
  const resolved = rgbOf(getComputedStyle(probe).color)
  probe.remove()
  return resolved
}
export function schemeTokens(scheme: Scheme, names: string[]): Record<string, Rgb | null> {
  const probe = document.createElement('span')
  probe.dataset.theme = scheme
  probe.hidden = true
  document.documentElement.append(probe)
  const style = getComputedStyle(probe)
  const found = Object.fromEntries(
    names.map((name) => {
      const said = style.getPropertyValue(name).trim()
      return [name, said ? (rgbOf(said) ?? painted(said)) : null]
    }),
  )
  probe.remove()
  return found
}
