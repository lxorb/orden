import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export interface Drift {
  fonts: string[]
  colors: string[]
  radii: string[]
}
interface Declaration {
  selector: string
  property: string
  value: string
}
const TOKENS = fileURLToPath(new URL('../../../packages/themes/src/tokens.css', import.meta.url))
const COLOR =
  /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color)\([^()]*\)|\b(?:white|black|red|green|blue|gray|grey|silver|orange|yellow|purple|pink|navy|teal)\b/g
const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000' }
const FREE_RADII = new Set(['0', '0px', '50%', '100%', 'inherit', 'initial', 'unset'])
const MONO = /mono|consolas|cascadia|courier|menlo/i
const ROOTS = /(^|[\s,>])(html|body|:root)(?=$|[\s,.:[{])/
function plain(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@font-face\s*\{[^}]*\}/g, '')
    .replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, 'url()')
}
function declarations(css: string): Declaration[] {
  const found: Declaration[] = []
  const text = plain(css)
  const stack: string[] = []
  let start = 0
  for (let at = 0; at < text.length; at++) {
    const one = text[at]
    if (one === '{') {
      stack.push(text.slice(start, at).trim())
      start = at + 1
    } else if (one === '}' || one === ';') {
      const piece = text.slice(start, at)
      const colon = piece.indexOf(':')
      if (colon > 0 && stack.length) {
        const property = piece.slice(0, colon).trim().toLowerCase()
        if (/^-?-?[a-z][\w-]*$/.test(property)) {
          found.push({
            selector: stack.at(-1) ?? '',
            property,
            value: piece.slice(colon + 1).trim(),
          })
        }
      }
      if (one === '}') stack.pop()
      start = at + 1
    }
  }
  return found
}
function byte(value: number): string {
  return Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, '0')
}
export function colorOf(raw: string): string {
  const said = raw.trim().toLowerCase()
  if (NAMED[said]) return NAMED[said]
  if (said.startsWith('#')) {
    const digits = said.slice(1)
    const long = digits.length <= 4 ? digits.replace(/./g, '$&$&') : digits
    return long.length === 8 && long.endsWith('ff') ? `#${long.slice(0, 6)}` : `#${long}`
  }
  const rgb = /^rgba?\(([^)]*)\)$/.exec(said)
  if (rgb?.[1]) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean)
    const [r, g, b] = parts.slice(0, 3).map((one) => (one.endsWith('%') ? parseFloat(one) * 2.55 : parseFloat(one)))
    const alphaRaw = parts[3]
    const alpha =
      alphaRaw === undefined ? 1 : alphaRaw.endsWith('%') ? parseFloat(alphaRaw) / 100 : parseFloat(alphaRaw)
    const base = `#${byte(r ?? 0)}${byte(g ?? 0)}${byte(b ?? 0)}`
    return alpha >= 1 ? base : `${base}${byte(alpha * 255)}`
  }
  return said.replace(/\s+/g, ' ')
}
function colorsIn(value: string): string[] {
  return [...value.matchAll(COLOR)].map((one) => colorOf(one[0]))
}
export function themeSets(css = readFileSync(TOKENS, 'utf8')): {
  colors: Set<string>
  radii: Set<string>
} {
  const colors = new Set<string>()
  const radii = new Set<string>()
  for (const one of declarations(css)) {
    for (const color of colorsIn(one.value)) colors.add(color)
    if (one.property.startsWith('--') && one.property.includes('radius') && /^\d+(\.\d+)?px$/.test(one.value)) {
      radii.add(one.value)
    }
  }
  return { colors, radii }
}
function firstFamily(value: string, vars: Map<string, string>, depth = 0): string {
  const rest = value.trim().replace(/^var\(--[\w-]+,\s*\)\s*/, '')
  const used = /^var\((--[\w-]+)\s*(?:,\s*([^)]*))?\)/.exec(rest)
  if (used?.[1]) {
    const held = vars.get(used[1]) ?? used[2]
    return held && depth < 8 ? firstFamily(held, vars, depth + 1) : ''
  }
  return (rest.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '')
}
function familyOf(property: string, value: string): string {
  if (property === 'font-family') return value
  if (/^(inherit|initial|unset|caption|icon|menu|message-box|small-caption|status-bar)$/.test(value.trim()))
    return value
  const after = /(?:^|\s)(?:[\d.]+(?:px|em|rem|%)|var\(--[\w-]+\))(?:\s*\/\s*\S+)?\s+(.+)$/.exec(value)
  return after?.[1] ?? value
}
function fontDrift(found: Declaration[], vars: Map<string, string>): string[] {
  const off: string[] = []
  let rooted = false
  for (const one of found) {
    if (one.property !== 'font' && one.property !== 'font-family') continue
    const family = familyOf(one.property, one.value)
    if (/^(inherit|initial|unset)$/.test(family.trim())) continue
    if (/^var\(--(font-content|font-mono|monospace)\b/.test(family.trim())) continue
    const first = firstFamily(family, vars)
    if (ROOTS.test(one.selector)) rooted ||= first === 'Geist'
    if (first !== 'Geist' && !MONO.test(first)) off.push(`${one.selector} { ${one.property}: ${one.value} }`)
  }
  if (!rooted) off.push('no html, body or :root rule sets Geist')
  return off
}
export function styleOf(html: string): string {
  const sheets = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((one) => one[1] ?? '')
  const inline = [...html.matchAll(/<([a-z][\w-]*)\b[^>]*\sstyle="([^"]*)"/g)].map(
    (one) => `${one[1] ?? ''}{${one[2] ?? ''}}`,
  )
  return [...sheets, ...inline].join('\n')
}
export function driftOf(css: string, sets = themeSets()): Drift {
  const found = declarations(css)
  const vars = new Map<string, string>()
  for (const one of declarations(readFileSync(TOKENS, 'utf8'))) {
    if (one.property.startsWith('--') && !vars.has(one.property)) vars.set(one.property, one.value)
  }
  for (const one of found) if (one.property.startsWith('--')) vars.set(one.property, one.value)
  const colors = new Set<string>()
  const radii = new Set<string>()
  for (const one of found) {
    for (const color of colorsIn(one.value)) if (!sets.colors.has(color)) colors.add(color)
    if (/^border(-[a-z]+)*-radius$/.test(one.property) && !one.value.includes('var(--')) {
      for (const part of one.value.split(/[\s/]+/).filter(Boolean)) {
        if (!FREE_RADII.has(part) && !sets.radii.has(part)) radii.add(part)
      }
    }
  }
  return {
    fonts: [...new Set(fontDrift(found, vars))],
    colors: [...colors].sort(),
    radii: [...radii].sort(),
  }
}
