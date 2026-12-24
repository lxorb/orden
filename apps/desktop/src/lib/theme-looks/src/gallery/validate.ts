import type { Scheme } from '@orden/contracts'
import { bracketsClose, declarationsOf, scan } from './css'

const MOST_BYTES = 48 * 1024
const MOST_RULES = 160
const MOST_DECLARATIONS = 600
const TOKEN_BLOCKS = new Set([':root', '[data-theme=light]', '[data-theme=dark]'])
const TOKEN_PROPERTIES = new Set(['color-scheme'])
const PROSE_ROOT = '#write'
const PROSE_PARTS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'a',
  'strong',
  'em',
  'del',
  'mark',
  'code',
  'pre',
  'pre code',
  'blockquote',
  'ul',
  'ol',
  'li',
  'hr',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'img',
  'dt',
  'dd',
])
const PROSE_PROPERTIES = new Set([
  'color',
  'background',
  'background-color',
  'border',
  'border-color',
  'border-style',
  'border-width',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-radius',
  'box-shadow',
  'font-family',
  'font-size',
  'font-style',
  'font-variant',
  'font-weight',
  'letter-spacing',
  'line-height',
  'margin',
  'opacity',
  'padding',
  'text-decoration',
  'text-decoration-color',
  'text-shadow',
  'text-transform',
  'text-underline-offset',
  'word-spacing',
])
const DANGEROUS = /url\s*\(|image-set\s*\(|element\s*\(|attr\s*\(|expression\s*\(|javascript:|\\/i
function usableValue(value: string): boolean {
  if (!value || DANGEROUS.test(value)) return false
  if (/\/\*|\*\//.test(value) || /\p{Cc}/u.test(value)) return false
  if (!bracketsClose(value)) return false
  const doubles = value.split('"').length - 1
  const singles = value.split("'").length - 1
  return doubles % 2 === 0 && singles % 2 === 0
}
export function usablePaletteValue(value: string): boolean {
  return usableValue(value) && !/[{};]/.test(value)
}
const TOKEN = /^--[a-z0-9-]+$/i
type Kind = 'tokens' | 'prose'
export interface Reviewed {
  css: string
  variants: Scheme[]
  refused: string[]
}
function selectorOf(text: string): string {
  return text
    .replace(/['"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s*([[\]=])\s*/g, '$1')
}
function kindOf(selector: string): Kind | null {
  if (TOKEN_BLOCKS.has(selector)) return 'tokens'
  if (selector === PROSE_ROOT) return 'prose'
  const rest = selector.startsWith(`${PROSE_ROOT} `) ? selector.slice(PROSE_ROOT.length + 1) : null
  return rest !== null && PROSE_PARTS.has(rest) ? 'prose' : null
}
function allowed(kind: Kind, property: string): boolean {
  const name = property.toLowerCase()
  if (kind === 'tokens') return TOKEN.test(name) || TOKEN_PROPERTIES.has(name)
  return PROSE_PROPERTIES.has(name)
}
export function review(css: string): Reviewed {
  if (new TextEncoder().encode(css).length > MOST_BYTES) {
    return { css: '', variants: [], refused: [`the file is larger than ${MOST_BYTES / 1024} kB`] }
  }
  const { rules, stray } = scan(css)
  const torn = rules.filter((rule) => !rule.closed).map((rule) => rule.prelude)
  const refused = [...stray, ...torn].map((one) => `${one.slice(0, 40)} is not a theme rule`)
  const kept: string[] = []
  const variants = new Set<Scheme>()
  let declarations = 0
  for (const { prelude, body } of rules.filter((rule) => rule.closed)) {
    if (kept.length >= MOST_RULES) {
      refused.push(`only the first ${MOST_RULES} rules are read`)
      break
    }
    const good: string[] = []
    const kinds = new Set<Kind>()
    for (const selector of prelude.split(',').map(selectorOf).filter(Boolean)) {
      const kind = kindOf(selector)
      if (kind === null) refused.push(`${selector} is not a selector a theme may set`)
      else {
        good.push(selector)
        kinds.add(kind)
      }
    }
    const [kind, mixed] = kinds
    if (mixed) refused.push(`${good.join(', ')} mixes the tokens with the prose`)
    if (!kind || mixed) continue
    const lines: string[] = []
    for (const [property, value] of declarationsOf(body)) {
      if (declarations >= MOST_DECLARATIONS) break
      if (!allowed(kind, property)) refused.push(`${property} is not a property a theme may set`)
      else if (!usableValue(value)) refused.push(`${property} is not a value a theme may set`)
      else {
        lines.push(`  ${property}: ${value};`)
        declarations++
      }
    }
    if (!lines.length) continue
    if (good.includes('[data-theme=light]')) variants.add('light')
    if (good.includes('[data-theme=dark]')) variants.add('dark')
    kept.push(`${good.join(',\n')} {\n${lines.join('\n')}\n}`)
  }
  if (declarations >= MOST_DECLARATIONS) {
    refused.push(`only the first ${MOST_DECLARATIONS} declarations are read`)
  }
  return { css: kept.join('\n\n'), variants: [...variants], refused }
}
