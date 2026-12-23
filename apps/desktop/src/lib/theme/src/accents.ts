import type { Scheme, ThemeSetting } from '@orden/contracts'
import { AA, hexOf, over, ratio, type Rgb, rgbOf } from './legibility'

export interface Accent {
  id: string
  name: string
  dark: string
  light: string
}
const VIOLET: Accent = { id: 'violet', name: 'Violet', dark: '#7c6bf5', light: '#5b4be0' }
export const ACCENTS: Accent[] = [
  VIOLET,
  { id: 'blue', name: 'Blue', dark: '#3584e4', light: '#1b6ed3' },
  { id: 'teal', name: 'Teal', dark: '#33c7ba', light: '#0d7d73' },
  { id: 'green', name: 'Green', dark: '#3fcf8e', light: '#177f52' },
  { id: 'yellow', name: 'Yellow', dark: '#e5b23c', light: '#986507' },
  { id: 'orange', name: 'Orange', dark: '#f08437', light: '#c44500' },
  { id: 'red', name: 'Red', dark: '#f2555a', light: '#c01c28' },
  { id: 'pink', name: 'Pink', dark: '#e56ba8', light: '#c4287f' },
  { id: 'slate', name: 'Slate', dark: '#8aa0b8', light: '#5b6b7f' },
]
export const DEFAULT_ACCENT = VIOLET.id
function accentById(id: string): Accent {
  return ACCENTS.find((accent) => accent.id === id) ?? VIOLET
}
const OWN = /^#[0-9a-f]{6}$/
const GROUNDS: Record<Scheme, Rgb> = { dark: [17, 19, 24], light: [255, 255, 255] }
const WHITE: Rgb = [255, 255, 255]
const BLACK: Rgb = [0, 0, 0]
const channels = (hex: string): Rgb => rgbOf(hex) ?? BLACK
export function ownColour(said: unknown): string | null {
  const hex = typeof said === 'string' ? said.trim().toLowerCase() : ''
  return OWN.test(hex) ? hex : null
}
const shift = (colour: Rgb, scheme: Scheme, amount = 0.14) =>
  hexOf(over(scheme === 'dark' ? WHITE : BLACK, amount, colour))
function legible(hex: string, scheme: Scheme): string {
  for (let amount = 0; amount < 1; amount += 0.04) {
    const shown = shift(channels(hex), scheme, amount)
    if (ratio(channels(shown), GROUNDS[scheme]) >= AA) return shown
  }
  return shift(channels(hex), scheme, 1)
}
export function accentColour(id: string, scheme: Scheme): string {
  return OWN.test(id) ? legible(id, scheme) : accentById(id)[scheme]
}
export function nearestAccent(hex: string): string {
  const [r, g, b] = channels(hex)
  const far = (accent: Accent) => {
    const [r0, g0, b0] = channels(accent.dark)
    return (r - r0) ** 2 + (g - g0) ** 2 + (b - b0) ** 2
  }
  return ACCENTS.reduce((best, one) => (far(one) < far(best) ? one : best)).id
}
export function accentIdFor(name: string): string {
  let sum = 0
  for (const character of name.trim().toLowerCase()) {
    sum = (sum + (character.codePointAt(0) ?? 0)) % 4093
  }
  return ACCENTS[sum % ACCENTS.length]?.id ?? DEFAULT_ACCENT
}
export function accentFor(name: string, scheme: Scheme): string {
  return accentColour(accentIdFor(name), scheme)
}
export function inkOn(fill: string): string {
  const ground = channels(fill)
  return hexOf(ratio(GROUNDS.dark, ground) > ratio(WHITE, ground) ? GROUNDS.dark : WHITE)
}
export function accentTokens(id: string, scheme: Scheme): Record<string, string> {
  const dark = scheme === 'dark'
  const base = accentById(id)[scheme]
  const own = channels(base)
  const wash = (alpha: number) => `rgb(${own.join(' ')} / ${alpha})`
  return {
    '--accent': base,
    '--accent-inverse': accentById(id)[dark ? 'light' : 'dark'],
    '--accent-hover': shift(own, scheme),
    '--accent-press': shift(own, scheme, 0.26),
    '--accent-soft': wash(dark ? 0.15 : 0.1),
    '--accent-line': wash(dark ? 0.42 : 0.38),
    '--selection': wash(dark ? 0.28 : 0.18),
  }
}
export function accentSetting(): ThemeSetting {
  return {
    id: 'accent',
    label: 'Accent',
    hint: 'The colour of buttons, links and the selection.',
    shared: true,
    kind: 'colour',
    initial: DEFAULT_ACCENT,
    options: ACCENTS.map(({ id: value, ...one }) => ({ value, ...one })),
    paint: (value, scheme) => accentTokens(String(value), scheme),
  }
}
