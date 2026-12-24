import { DECLARES, type ThemeSetting, type ThemeValue, WRITES } from './settings'

const OFFERED = 'One of this theme’s own settings, offered by its author.'
const MOST_SETTINGS = 6
const MOST_OPTIONS = 12
const LONGEST_LABEL = 24
const ID = /^[a-z0-9][a-z0-9-]{0,23}$/
const UNITS = new Set(['', 'px', '%', 'rem', 'em', 'deg', 'ms', 's'])
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const WORD = /"([^"]*)"|'([^']*)'|([^\s"']\S*)/g
function pieces(spec: string): string[] {
  if (spec.replace(WORD, '').trim()) return []
  return [...spec.matchAll(WORD)].map(([, double, single, bare]) => double ?? single ?? bare ?? '')
}
function numberOf(text = ''): number {
  return /^-?\d+(?:\.\d+)?$/.test(text) ? Number(text) : NaN
}
function pairs(rest: string[]): { name: string; value: string }[] {
  if (rest.length % 2 || rest.length / 2 > MOST_OPTIONS) return []
  const found = rest.flatMap((name, at) => (at % 2 ? [] : [{ name, value: rest[at + 1] ?? '' }]))
  return found.every(({ name, value }) => name && name.length <= LONGEST_LABEL && value) ? found : []
}
function step(min: number, max: number): number {
  return Math.min(1, 10 ** Math.floor(Math.log10((max - min) / 20)))
}
export function settingOf(id: string, spec: string): ThemeSetting | null {
  const [kind, label, ...rest] = pieces(spec)
  if (!ID.test(id) || !label || label.length > LONGEST_LABEL) return null
  const common = (said: (value: ThemeValue) => string = String) => ({
    id,
    label,
    hint: OFFERED,
    paint: (value: ThemeValue) => ({ [`${WRITES}${id}`]: said(value) }),
  })
  if (kind === 'range') {
    const [low, high, initial, unit = ''] = rest
    const [min, max, start] = [numberOf(low), numberOf(high), numberOf(initial)]
    if (rest.length > 4 || !(min < max && min <= start && start <= max) || !UNITS.has(unit)) return null
    const said = (value: ThemeValue) => `${String(value)}${unit}`
    return { ...common(said), kind, min, max, step: step(min, max), unit, initial: start }
  }
  if (kind === 'switch') {
    if (rest.length !== 1 || !/^(on|off)$/.test(rest[0] ?? '')) return null
    return { ...common((value) => (value === true ? '1' : '0')), kind, initial: rest[0] === 'on' }
  }
  const listed = pairs(rest)
  const initial = listed[0]?.value
  if (initial === undefined) return null
  if (kind === 'choice') {
    return { ...common(), kind, options: listed.map(({ name, value }) => ({ value, label: name })), initial }
  }
  if (kind === 'colour' && listed.every(({ value }) => HEX.test(value))) {
    const options = listed.map(({ name, value }) => ({ value, name, dark: value, light: value }))
    return { ...common(), kind, options, initial }
  }
  return null
}
export function readProperty(property: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(property)
}
export function declaredIn(css: string, read: (property: string) => string): ThemeSetting[] {
  const named = [...css.matchAll(/--orden-setting-([a-z0-9-]+)\s*:/gi)].map(([, id = '']) => id.toLowerCase())
  return [...new Set(named)].flatMap((id) => settingOf(id, read(`${DECLARES}${id}`)) ?? []).slice(0, MOST_SETTINGS)
}
