import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { perFile, ROOT } from '../per-file.mjs'

export const RULES = {
  colour: 'a raw colour: take a colour token from packages/themes',
  font: 'a raw font size, weight or family: take a type token',
  radius: 'a raw radius: take a radius token',
  shadow: 'a raw shadow: take a shadow token',
  motion: 'a raw duration or easing: take a motion token',
  spacing: 'a raw padding, margin, gap or inset: take a space token',
  fallback: 'a var() fallback hides a missing token',
  keyframes: 'an own animation: take one from packages/themes or lib/motion',
  'hand-made': 'a control or widget drawn by hand: use the kit part or wear its kit class',
  state:
    'a hover, a press or their fade drawn outside packages/themes: wear orden-press, orden-text, orden-dot, orden-shade or another class that answers, write what else moves in --moves, and colour words with --accent-word, --danger-word or --success-word',
  'kit-restyle': 'a selector restyles a kit class outside the kit',
  'kit-name': 'a local class named after a kit part draws its own look',
  'kit-copy': 'a rule writes out what a class of base.css says: wear the class',
  copy: 'a copy button drawn by hand: use CopyButton, whose tick says that the words were copied',
  icon: 'an own icon: use Glyph or Icon from the kit',
  server: 'a raw value in a server page or email: use the tokens of the web kit',
  'new-style': 'a component outside the kit draws its own look',
} as const
export type Rule = keyof typeof RULES
interface Hit {
  rule: Rule
  line: number
  what: string
}
const PLACES = [':(glob)apps/desktop/*.html', 'apps/desktop/src', 'packages', 'services']
const SCANNED = /\.(?:svelte|css|html|ts)$/
const SKIPPED =
  /\.(?:test|spec|fixture|d)\.ts$|(?:^|\/)(?:node_modules|dist|tests?|fixtures|gen|target|\.svelte-kit|\.wrangler)\/|^packages\/themes\//
const GENERATED = new Set([
  'services/sync/src/sync-server-blog/src/style.ts',
  'services/sync/src/sync-server-blog/src/math.ts',
])
const KIT = /^apps\/desktop\/src\/lib\/(kit|ui-kit|ui-controls|phone-kit|chat-kit|glyphs)\//
const ICON_KIT = /^apps\/desktop\/src\/lib\/(kit|ui-kit|ui-controls|phone-kit|chat-kit|glyphs|icons)\//
const MOTION = /^apps\/desktop\/src\/lib\/platform\/src\/motion\.ts$/
export const PALETTES = [
  'apps/desktop/src/lib/onboarding/src/catalog.ts',
  'apps/desktop/src/lib/pass-sync/src/import-sources.ts',
  'apps/desktop/src/lib/plane/src/palette.ts',
  'apps/desktop/src/lib/terminal/src/look.ts',
  'apps/desktop/src/lib/theme-looks/src/glass/pairs.ts',
  'apps/desktop/src/lib/theme/src/accents.ts',
]
const PICTURES = [
  /^apps\/desktop\/src\/lib\/mascot\//,
  /^apps\/desktop\/src\/lib\/graph-drawing\//,
  /(Chart|Graph|Mascot|Picture|Illustration|Logo|Art)[A-Za-z]*\.svelte$/,
]

const NOTE_TASK = {
  path: 'packages/markdown/src/index.ts',
  attrs: ` \${checked ? 'checked="" ' : ''}disabled="" type="checkbox"`,
}

const NAMED =
  'white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|gold|navy|teal|maroon|olive|lime|aqua|fuchsia|crimson|tomato|coral|salmon|khaki|beige|ivory|lavender|indigo|violet|cyan|magenta|brown|wheat|whitesmoke|gainsboro|lightgray|lightgrey|darkgray|darkgrey|dimgray|dimgrey|slategray|steelblue|royalblue|dodgerblue|skyblue|seagreen|forestgreen|limegreen|darkred|firebrick|orangered|hotpink|deeppink|plum|orchid|rebeccapurple'
const NAMED_COLOUR = new RegExp(`(?<![\\w-])(?:${NAMED})(?![\\w-])`, 'i')
const COLOUR_PROP =
  /^(color|background(-color|-image)?|border(-(top|bottom|left|right|inline|block)(-start|-end)?)?(-color)?|outline(-color)?|fill|stroke|box-shadow|text-shadow|caret-color|accent-color|text-decoration(-color)?|column-rule(-color)?|stop-color|flood-color|lighting-color)$/
const HEX = /(?<![\w&.$#/-])#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![\w-])/g
const COLOUR_FN = /(?<![\w-])(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/g
const VAR = /var\(\s*--[\w-]+\s*(?:,(?:[^()]|\([^()]*\))*)?\)/g
const FALLBACK = /var\(\s*--[\w-]+\s*,\s*(?!\s*var\()(?!\s*\))/g
const LENGTH = /(?<![\w.#-])-?(?:\d+\.?\d*|\.\d+)(px|rem|em|pt|%|vh|vw|ch|ex|vmin|vmax|dvh|svh|lh)(?![\w-])/g
const TIME = /(?<![\w.-])(?:\d+\.?\d*|\.\d+)m?s(?![\w-])/g
const EASING =
  /(?<![\w-])(?:ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)(?![\w-])|cubic-bezier\(|steps\(/
const SPACING =
  /^(padding|margin|gap|row-gap|column-gap|inset)(-(top|bottom|left|right|inline|block)(-start|-end)?)?$|^(padding|margin|inset)-(inline|block)(-start|-end)?$/
const FONT_SIZE_WORD = /^(xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger)$/
const DRAWING =
  /^(color|background(-[a-z-]+)?|border(-[a-z-]+)?|outline(-[a-z-]+)?|box-shadow|text-shadow|font(-[a-z-]+)?|padding(-[a-z-]+)?|height|min-height|opacity|filter|backdrop-filter|letter-spacing|line-height|text-decoration(-[a-z-]+)?|text-transform|fill|stroke(-[a-z-]+)?|accent-color|caret-color|transition(-[a-z-]+)?|animation(-[a-z-]+)?)$/
const KIT_KIND = /\.(card|chip|field|tab|sheet|row|menu|popover|toggle|segmented|notice|toast)s?(?![\w-])/
const ICON_CHARS = '[×✓✕✔✗✖▸▾▶◀▲▼›‹→←↑↓…⋯⋮☰＋−]'
const ICON_CHAR = new RegExp(
  `>\\s*(?:${ICON_CHARS}|&times;|&hellip;|&rarr;|&larr;|\\{[^{}<>]*['"\`]${ICON_CHARS}['"\`][^{}<>]*\\})\\s*<`,
  'g',
)
const SHAPE = /<(path|circle|ellipse|line|polyline|polygon|rect)\b/g
const PATH_STRING = /(?<!d=)['"`]M\s?-?[\d.]+[\s,]*-?[\d.]+[\s,]*[-\d.\s,]*[lLhHvVcCaAzZqQsStTmM]/g
const COPIES = /<(?!CopyButton\b)([A-Za-z][\w-]*)(?=\s)/g
const COPY_NAME = /\s(?:title|aria-label|label)=["'{`]*Copy\b/
const GIVES_THE_COPY = /\borden-row\b|\bcopier\?\.press\(\)/
const ROLE = /\brole=["'{]?(dialog|alertdialog|menu|listbox|radio|tablist|switch)\b/
const CONTROL_KIT: Record<string, RegExp> = {
  input: /orden-(field|ask-field|title-field|checkbox|switch|slider|edit-row|setting)\b/,
  textarea: /orden-(field|title-field|edit-row)\b/,
  dialog: /orden-(layer|screen)\b/,
  alertdialog: /orden-(layer|screen)\b/,
  menu: /orden-(layer|screen|row)\b/,
  listbox: /orden-(layer|screen|row)\b/,
  tablist: /orden-segmented\b|use:segmented/,
  switch: /orden-switch\b/,
}

interface Region {
  at: number
  body: string
  inline: boolean
}

function blank(text: string): string {
  return text.replace(/[^\n]/g, ' ')
}
function lineAt(text: string): (at: number) => number {
  const breaks: number[] = []
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) breaks.push(at)
  return (at) => {
    let low = 0
    let high = breaks.length
    while (low < high) {
      const middle = (low + high) >> 1
      if ((breaks[middle] ?? 0) < at) low = middle + 1
      else high = middle
    }
    return low + 1
  }
}
function masked(text: string, pattern: RegExp): string {
  return text.replace(pattern, (whole) => blank(whole))
}
function tagEnd(text: string, from: number): number {
  let depth = 0
  let quote = ''
  const stop = Math.min(text.length, from + 4000)
  for (let at = from; at < stop; at++) {
    const char = text[at]
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
    else if (char === '{') depth++
    else if (char === '}') depth = Math.max(0, depth - 1)
    else if (char === '>' && depth === 0) return at
  }
  return -1
}
function withoutVars(value: string): string {
  let out = value
  for (let round = 0; round < 4 && out.includes('var('); round++) out = out.replace(VAR, 'VAR')
  return out
}
function lengths(value: string): string[] {
  return [...value.matchAll(LENGTH)].map((one) => one[0])
}
function allowedLength(value: string): boolean {
  const plain = value.replace(/^-/, '')
  return /^0*\.?0+[a-z%]*$/.test(plain) || ['1px', '50%', '100%'].includes(plain)
}
function rawLengths(value: string): string[] {
  return lengths(withoutVars(value)).filter((one) => !allowedLength(one))
}

function declarations(body: string, at: number): { property: string; value: string; at: number }[] {
  const out: { property: string; value: string; at: number }[] = []
  let depth = 0
  let start = 0
  const take = (end: number) => {
    const part = body.slice(start, end)
    const colon = part.indexOf(':')
    if (colon > 0) {
      const property = part.slice(0, colon).trim().toLowerCase()
      if (/^-{0,2}[a-z][\w-]*$/.test(property)) {
        const lead = part.length - part.trimStart().length
        out.push({ property, value: part.slice(colon + 1).trim(), at: at + start + lead })
      }
    }
    start = end + 1
  }
  for (let index = 0; index < body.length; index++) {
    const char = body[index]
    if (char === '(') depth++
    else if (char === ')') depth = Math.max(0, depth - 1)
    else if (char === ';' && depth === 0) take(index)
  }
  take(body.length)
  return out
}
function rules(css: string): { selector: string; body: string; at: number; bodyAt: number }[] {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((one) => {
    const head = one[1] ?? ''
    const lead = head.length - head.trimStart().length
    return {
      selector: head.trim(),
      body: one[2] ?? '',
      at: (one.index ?? 0) + lead,
      bodyAt: (one.index ?? 0) + head.length + 1,
    }
  })
}
const said = (body: string): string[] => declarations(body, 0).map((one) => `${one.property}: ${one.value}`)
const BASE = ['base', 'press'].flatMap((one) =>
  rules(masked(readFileSync(join(ROOT, `packages/themes/src/${one}.css`), 'utf8'), /\/\*[\s\S]*?\*\//g)),
)
const WORN = BASE.filter((one) =>
  /^\.orden-(one-line|quiet|stroked|title|wrong|acts|plain-list)$/.test(one.selector),
).map((one) => ({ name: one.selector, all: said(one.body) }))
const STATE_LOOK =
  /^(background|color|border|box-shadow|outline-color|transform|scale|translate|rotate|filter|text-decoration|text-shadow|fill|stroke|--)/
function split(selector: string, at: RegExp): string[] {
  const out = ['']
  let depth = 0
  for (const char of selector) {
    if (char === '(' || char === '[') depth++
    if (char === ')' || char === ']') depth--
    if (depth === 0 && at.test(char)) out.push('')
    else out[out.length - 1] += char
  }
  return out.filter(Boolean)
}
const looksOfState = (body: string) =>
  declarations(body, 0).some(
    (one) => STATE_LOOK.test(one.property) || (one.property === 'opacity' && /^(0?\.\d|\d\d?%)/.test(one.value.trim())),
  )
function inState(selector: string, state = /:(hover|active)\b/): string[] {
  return split(selector, /,/)
    .map((one) => (split(one.trim(), /[\s>+~]/).at(-1) ?? '').replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ''))
    .filter((one) => state.test(one))
}
const answering = (state: RegExp) =>
  new Set(
    BASE.flatMap((one) => inState(one.selector.replace(/:has\((?:[^()]|\([^()]*\))*\)/g, ''), state)).flatMap(
      (one) => one.match(/orden-[\w-]+/g) ?? [],
    ),
  )
const PRESSED = answering(/:active\b/)
export const PRESSABLE = [...answering(/:hover\b/)].filter((one) => PRESSED.has(one))
const BUTTON = new RegExp(`(?<![\\w-])(?:${PRESSABLE.join('|')})(?![\\w-])`)
const FADED = new Set(
  BASE.flatMap((one) => (one.body.includes('var(--fades)') ? (one.selector.match(/orden-[\w-]+/g) ?? []) : [])),
)
const OWN_FADE = /(?:^|,)\s*(?:all|background|color|border|box-shadow|filter|scale)/
const subjects = (selector: string) =>
  split(selector, /,/)
    .map((one) => split(one.trim(), /[\s>+~]/).at(-1) ?? '')
    .filter((one) => !one.includes('::'))
    .flatMap((one) => one.match(/^[a-z]+|\.[\w-]+/g) ?? [])
function faded(markup: string): Set<string> {
  const out = new Set<string>()
  onEachTag(markup, (name, attrs) => {
    const worn = [...attrs.matchAll(/\sclass(?::([\w-]+)|=("[^"]*"|\{[^}]*\}))/g)].flatMap(
      ([, one, all = '']) => (one ? [one] : all.match(/[\w-]+/g)) ?? [],
    )
    if (worn.some((one) => FADED.has(one))) for (const one of [name, ...worn.map((word) => `.${word}`)]) out.add(one)
  })
  return out
}
const wears = (kind: string, attrs: string) =>
  (kind === 'button' || kind === 'radio' ? BUTTON : CONTROL_KIT[kind])?.test(attrs) ?? false
function templates(text: string): { at: number; body: string }[] {
  const source = ts.createSourceFile('scanned.ts', text, ts.ScriptTarget.Latest)
  const out: { at: number; body: string }[] = []
  const visit = (node: ts.Node) => {
    if (ts.isTemplateLiteral(node)) {
      const at = node.getStart(source) + 1
      let body = text.slice(at, node.end - 1)
      for (const { expression, literal } of ts.isTemplateExpression(node) ? node.templateSpans : []) {
        const from = expression.pos - 2 - at
        const to = literal.getStart(source) + 1 - at
        body = body.slice(0, from) + blank(body.slice(from, to)) + body.slice(to)
      }
      out.push({ at, body })
    }
    ts.forEachChild(node, visit)
  }
  if (text.includes('`')) visit(source)
  return out
}

function regionsOf(path: string, text: string): { regions: Region[]; markup: string; code: string } {
  const noComments = masked(text, /<!--[\s\S]*?-->/g)
  if (path.endsWith('.css')) {
    return { regions: [{ at: 0, body: masked(text, /\/\*[\s\S]*?\*\//g), inline: false }], markup: '', code: '' }
  }
  const regions: Region[] = []
  let markup: string
  let code: string
  if (path.endsWith('.svelte') || path.endsWith('.html')) {
    for (const one of noComments.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style>/g)) {
      const at = (one.index ?? 0) + (one[1] ?? '').length
      regions.push({ at, body: masked(one[2] ?? '', /\/\*[\s\S]*?\*\//g), inline: false })
    }
    const scripts = [...noComments.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script>/g)]
    code = blank(noComments)
    for (const one of scripts) {
      const at = (one.index ?? 0) + (one[1] ?? '').length
      const body = one[2] ?? ''
      code = code.slice(0, at) + body + code.slice(at + body.length)
    }
    markup = masked(masked(noComments, /<style\b[^>]*>[\s\S]*?<\/style>/g), /<script\b[^>]*>[\s\S]*?<\/script>/g)
    for (const one of markup.matchAll(/\sstyle:([a-z-]+)(?:\|important)?=(\{[^}]*\}|"[^"]*")/g)) {
      const at = (one.index ?? 0) + 7
      const value = (one[2] ?? '').slice(1, -1)
      regions.push({ at, body: `${one[1] ?? ''}: ${value.replace(/['"`]/g, ' ')}`, inline: true })
    }
  } else {
    code = noComments
    markup = noComments
    for (const { at, body } of templates(noComments)) {
      if (/<style\b/.test(body)) {
        for (const inner of body.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style>/g)) {
          regions.push({ at: at + (inner.index ?? 0) + (inner[1] ?? '').length, body: inner[2] ?? '', inline: false })
        }
      } else if (body.includes('{') && !/<[a-z]/i.test(body) && /\{[^{}]*?[a-z-]\s*:[^{}]*\}/.test(body)) {
        regions.push({ at, body, inline: false })
      }
    }
    for (const one of noComments.matchAll(/\.style\.([a-zA-Z]+)\s*=\s*(['"`])([^'"`\n]*)\2/g)) {
      const property = (one[1] ?? '').replace(/[A-Z]/g, (upper) => `-${upper.toLowerCase()}`)
      if (property === 'css-text') regions.push({ at: one.index ?? 0, body: one[3] ?? '', inline: true })
      else regions.push({ at: one.index ?? 0, body: `${property}: ${one[3] ?? ''}`, inline: true })
    }
  }
  for (const one of markup.matchAll(/\sstyle=(["'])([\s\S]*?)\1/g)) {
    regions.push({ at: (one.index ?? 0) + 8, body: one[2] ?? '', inline: true })
  }
  return { regions, markup, code }
}

function checkDeclaration(property: string, value: string): { rule: Rule; what: string }[] {
  const out: { rule: Rule; what: string }[] = []
  if (property.startsWith('--')) return out
  const plain = withoutVars(value)
  const what = `${property}: ${value.replace(/\s+/g, ' ').slice(0, 80)}`
  const quiet = /^(inherit|initial|unset|revert|none|normal|transparent|currentcolor)$/i
  if (COLOUR_PROP.test(property) && NAMED_COLOUR.test(plain)) out.push({ rule: 'colour', what })
  if (property === 'font-size') {
    if (!quiet.test(plain) && (rawLengths(value).length > 0 || FONT_SIZE_WORD.test(plain.trim())))
      out.push({ rule: 'font', what })
  } else if (property === 'font-weight') {
    if (/^\d+$|^(bold|bolder|lighter)$/i.test(plain.trim())) out.push({ rule: 'font', what })
  } else if (property === 'font-family' || property === 'font') {
    if (!quiet.test(plain.trim()) && plain.trim() !== 'VAR') out.push({ rule: 'font', what })
  }
  if (/radius$/.test(property) && rawLengths(value).length > 0) out.push({ rule: 'radius', what })
  if (property === 'box-shadow' || property === 'text-shadow') {
    const coloured = new RegExp(HEX.source).test(plain) || new RegExp(COLOUR_FN.source).test(plain)
    if (!quiet.test(plain.trim()) && (rawLengths(value).length > 0 || coloured)) out.push({ rule: 'shadow', what })
  }
  if (/^(transition|animation)(-duration|-timing-function|-delay)?$/.test(property)) {
    const times = [...plain.matchAll(TIME)].filter((one) => !/^0+\.?0*m?s$/.test(one[0]))
    if (times.length > 0 || EASING.test(plain)) out.push({ rule: 'motion', what })
  }
  if (SPACING.test(property) && rawLengths(value).length > 0) out.push({ rule: 'spacing', what })
  return out
}

function onEachTag(markup: string, take: (name: string, attrs: string, at: number, end: number) => void): void {
  for (const one of markup.matchAll(/<([a-z][a-z0-9-]*)(?=[\s/>])/g)) {
    const at = one.index ?? 0
    const end = tagEnd(markup, at + one[0].length)
    if (end === -1) continue
    take(one[1] ?? '', markup.slice(at + one[0].length, end), at, end)
  }
}

export function scanText(path: string, text: string): Hit[] {
  const hits: Hit[] = []
  const line = lineAt(text)
  const server = path.startsWith('services/')
  const kit = KIT.test(path)
  const palette = PALETTES.includes(path) || path.endsWith('.palette.ts')
  const picture = PICTURES.some((one) => one.test(path))
  const add = (rule: Rule, at: number, what: string) => {
    const shown: Rule =
      server && ['colour', 'font', 'radius', 'shadow', 'motion', 'spacing'].includes(rule) ? 'server' : rule
    hits.push({ rule: shown, line: line(at), what: what.trim().split('\n')[0]?.slice(0, 100) ?? '' })
  }
  const { regions, markup, code } = regionsOf(path, text)
  const scanned = path.endsWith('.css') ? masked(text, /\/\*[\s\S]*?\*\//g) : masked(text, /<!--[\s\S]*?-->/g)
  if (!palette) {
    for (const one of scanned.matchAll(HEX)) {
      const digits = one[1] ?? ''
      if (/^\d+$/.test(digits) && digits.length < 6 && new Set(digits).size > 1) continue
      add('colour', one.index ?? 0, one[0])
    }
    for (const one of scanned.matchAll(COLOUR_FN))
      add('colour', one.index ?? 0, scanned.slice(one.index, (one.index ?? 0) + 40))
    for (const one of markup.matchAll(/\s(fill|stroke|color|stop-color)=["']([a-z]+)["']/g)) {
      if (NAMED_COLOUR.test(one[2] ?? '')) add('colour', one.index ?? 0, one[0])
    }
  }
  for (const one of scanned.matchAll(FALLBACK))
    add('fallback', one.index ?? 0, scanned.slice(one.index, (one.index ?? 0) + 60))
  const fades = server ? new Set<string>() : faded(markup)
  for (const region of regions) {
    const pieces = region.inline ? [{ selector: '', body: region.body, bodyAt: 0, at: 0 }] : rules(region.body)
    for (const rule of pieces) {
      const at = region.at + rule.at
      if (!region.inline && !kit) {
        if (/\.orden-[a-z]/.test(rule.selector)) add('kit-restyle', at, rule.selector)
      }
      if (!region.inline && !server && looksOfState(rule.body))
        for (const one of inState(rule.selector)) add('state', at, one)
      const drawn = declarations(rule.body, region.at + rule.bodyAt)
      const ofPressed = !region.inline && subjects(rule.selector).some((one) => fades.has(one))
      for (const one of drawn) {
        if ((ofPressed && /^transition/.test(one.property)) || (one.property === '--moves' && OWN_FADE.test(one.value)))
          add('state', one.at, `${rule.selector} ${one.property}`)
        if (!server && one.property === 'color' && /^var\(--(accent|danger|success)\)$/.test(one.value))
          add('state', one.at, `${one.property}: ${one.value}`)
      }
      if (!region.inline && !kit && KIT_KIND.test(rule.selector) && drawn.some((one) => DRAWING.test(one.property))) {
        add('kit-name', at, rule.selector)
      }
      const all = new Set(region.inline ? [] : said(rule.body))
      for (const worn of WORN) {
        if (worn.all.every((one) => all.has(one))) add('kit-copy', at, `${rule.selector} is ${worn.name}`)
      }
      for (const one of drawn) {
        for (const found of checkDeclaration(one.property, one.value)) add(found.rule, one.at, found.what)
      }
    }
    if (!region.inline && !MOTION.test(path)) {
      for (const one of region.body.matchAll(/@keyframes\s+([\w-]+)/g))
        add('keyframes', region.at + (one.index ?? 0), one[0])
    }
  }
  let field = { shut: '', from: 0 }
  onEachTag(markup, (name, attrs, at, end) => {
    if (name !== 'input' && !attrs.endsWith('/') && /\borden-field(?![\w-])/.test(attrs))
      field = { shut: `</${name}>`, from: end }
    const role = ROLE.exec(attrs)?.[1]
    const kind = role ?? (['button', 'input', 'textarea', 'dialog'].includes(name) ? name : null)
    if (!kind || (kit && name !== 'button')) return
    const inside = /^(input|textarea)$/.test(kind) && !markup.slice(field.from, at).includes(field.shut)
    const written = name === 'input' && path === NOTE_TASK.path && attrs === NOTE_TASK.attrs
    const looks = /\bclass=\{(\w+)\[\w+\]\}/.exec(attrs)?.[1]
    const said = looks ? (new RegExp(`const ${looks} = \\{([^}]*)\\}`).exec(code)?.[1] ?? '') : attrs
    if (!inside && !written && !wears(name === 'button' ? 'button' : kind, said))
      add('hand-made', at, `<${name}${role ? ` role="${role}"` : ''}>`)
  })
  if (!kit) {
    for (const one of code.matchAll(/createElement\(\s*['"`](button|input|textarea|dialog)['"`]\s*\)/g)) {
      const after = code.slice(one.index ?? 0, (one.index ?? 0) + 300)
      if (!wears(one[1] ?? '', after)) add('hand-made', one.index ?? 0, one[0])
    }
    for (const one of markup.matchAll(COPIES)) {
      const at = one.index ?? 0
      const end = tagEnd(markup, at + one[0].length)
      const attrs = markup.slice(at, end)
      if (end === -1 || GIVES_THE_COPY.test(attrs)) continue
      const words = one[1] === 'button' ? markup.slice(end + 1, markup.indexOf('</button', end)) : ''
      if (COPY_NAME.test(attrs) || /^\s*(?:<[^>]*>\s*)*Copy\b/.test(words)) add('copy', at, attrs)
    }
    for (const one of markup.matchAll(/\{@render \w+\(\s*['"`]Copy\b/g)) add('copy', one.index ?? 0, one[0])
  }
  if (!ICON_KIT.test(path) && !picture) {
    for (const one of markup.matchAll(SHAPE)) add('icon', one.index ?? 0, `<${one[1] ?? ''}>`)
    for (const one of markup.matchAll(ICON_CHAR)) add('icon', one.index ?? 0, one[0].slice(1, -1))
    for (const one of code.matchAll(PATH_STRING)) add('icon', one.index ?? 0, `${one[0].slice(0, 30)}...`)
  }
  if (path.endsWith('.svelte') && !kit) {
    const drawn = regions
      .filter((one) => !one.inline)
      .some((one) =>
        rules(one.body).some((rule) => declarations(rule.body, 0).some((said) => DRAWING.test(said.property))),
      )
    if (drawn) {
      const at = text.search(/<style\b/)
      add('new-style', at === -1 ? 0 : at, '<style> with a look of its own')
    }
  }
  return hits
}

export function count(): Record<string, number> {
  const out: Record<string, number> = {}
  const drawn = perFile(
    PLACES,
    (text: string, path: string) => scanText(path, text),
    (path: string) => SCANNED.test(path) && !SKIPPED.test(path) && !GENERATED.has(path),
  ) as Record<string, Hit[]>
  for (const [path, hits] of Object.entries(drawn))
    for (const { rule } of hits) out[`${path} ${rule}`] = (out[`${path} ${rule}`] ?? 0) + 1
  return out
}
export function seen(counted: string): string[] {
  const [path = '', rule = ''] = counted.split(/ (?=[^ ]*$)/)
  const hits = scanText(path, readFileSync(join(ROOT, path), 'utf8')).filter((one) => one.rule === rule)
  return [RULES[rule as Rule], ...hits.map((one) => `${path}:${String(one.line)} ${one.what}`)]
}
