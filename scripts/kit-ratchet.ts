import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../', import.meta.url))
const BASELINE = join(ROOT, 'apps/desktop/test/kit-ratchet.baseline.json')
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
  'kit-restyle': 'a selector restyles a kit class outside the kit',
  'kit-name': 'a local class named after a kit part draws its own look',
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
export type Counts = Record<string, Partial<Record<Rule, number>>>
interface Change {
  path: string
  rule: Rule
  now: number
  was: number
}

const PLACES = ['apps/desktop/src', 'packages', 'services']
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'test',
  'tests',
  'fixtures',
  'gen',
  'target',
  '.svelte-kit',
  '.wrangler',
])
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
const ROLE = /\brole=["'{]?(dialog|alertdialog|menu|listbox|radiogroup|tablist|switch)\b/
const CONTROL_KIT: Record<string, RegExp> = {
  button:
    /orden-(button|glyph|row|action|setting|pill|tile|chip|task-chip|switch|checkbox|segmented|badge|keytip|edit-row|text|picture)\b/,
  input: /orden-(field|title-field|checkbox|switch|slider|edit-row|setting)\b/,
  textarea: /orden-(field|title-field|edit-row)\b/,
  dialog: /orden-(layer|screen)\b/,
  alertdialog: /orden-(layer|screen)\b/,
  menu: /orden-row\b/,
  listbox: /orden-row\b/,
  radiogroup: /orden-segmented\b|use:segmented/,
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
    for (const one of noComments.matchAll(/`([^`]*)`/g)) {
      const body = (one[1] ?? '').replace(/\$\{[^}]*\}/g, (whole) => blank(whole))
      const at = (one.index ?? 0) + 1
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
  for (const region of regions) {
    const pieces = region.inline ? [{ selector: '', body: region.body, bodyAt: 0, at: 0 }] : rules(region.body)
    for (const rule of pieces) {
      const at = region.at + rule.at
      if (!region.inline && !kit) {
        if (/\.orden-[a-z]/.test(rule.selector)) add('kit-restyle', at, rule.selector)
      }
      const said = declarations(rule.body, region.at + rule.bodyAt)
      if (!region.inline && !kit && KIT_KIND.test(rule.selector) && said.some((one) => DRAWING.test(one.property))) {
        add('kit-name', at, rule.selector)
      }
      for (const one of said) {
        for (const found of checkDeclaration(one.property, one.value)) add(found.rule, one.at, found.what)
      }
    }
    if (!region.inline && !MOTION.test(path)) {
      for (const one of region.body.matchAll(/@keyframes\s+([\w-]+)/g))
        add('keyframes', region.at + (one.index ?? 0), one[0])
    }
  }
  if (!kit) {
    onEachTag(markup, (name, attrs, at) => {
      const role = ROLE.exec(attrs)?.[1]
      const kind = role ?? (['button', 'input', 'textarea', 'dialog'].includes(name) ? name : null)
      if (kind) {
        const wears = CONTROL_KIT[kind]
        if (!wears?.test(attrs)) add('hand-made', at, `<${name}${role ? ` role="${role}"` : ''}>`)
      }
    })
    for (const one of code.matchAll(/createElement\(\s*['"`](button|input|textarea|dialog)['"`]\s*\)/g)) {
      const after = code.slice(one.index ?? 0, (one.index ?? 0) + 300)
      const wears = CONTROL_KIT[one[1] ?? '']
      if (!wears?.test(after)) add('hand-made', one.index ?? 0, one[0])
    }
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

function files(dir: string): string[] {
  let found: string[] = []
  for (const one of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, one.name)
    if (one.isDirectory()) {
      if (!SKIP_DIRS.has(one.name) && !path.endsWith(join('packages', 'themes'))) found = found.concat(files(path))
    } else if (/\.(svelte|css|html|ts)$/.test(one.name) && !/\.(test|spec|fixture|d)\.ts$/.test(one.name)) {
      found.push(path)
    }
  }
  return found
}
function scannedFiles(root = ROOT): string[] {
  const top = readdirSync(join(root, 'apps/desktop'))
    .filter((name) => name.endsWith('.html'))
    .map((name) => join(root, 'apps/desktop', name))
  return top
    .concat(PLACES.flatMap((place) => files(join(root, place))))
    .map((path) => relative(root, path).split(sep).join('/'))
    .filter((path) => !GENERATED.has(path))
    .sort()
}
export function scanRepo(root = ROOT): { counts: Counts; hits: Record<string, Hit[]> } {
  const counts: Counts = {}
  const hits: Record<string, Hit[]> = {}
  for (const path of scannedFiles(root)) {
    const found = scanText(path, readFileSync(join(root, path), 'utf8'))
    if (found.length === 0) continue
    hits[path] = found
    const own: Partial<Record<Rule, number>> = {}
    for (const one of found) own[one.rule] = (own[one.rule] ?? 0) + 1
    counts[path] = own
  }
  return { counts, hits }
}
export function compare(now: Counts, was: Counts): { grown: Change[]; shrunk: Change[] } {
  const grown: Change[] = []
  const shrunk: Change[] = []
  const paths = new Set([...Object.keys(now), ...Object.keys(was)])
  for (const path of [...paths].sort()) {
    const named = new Set([...Object.keys(now[path] ?? {}), ...Object.keys(was[path] ?? {})] as Rule[])
    for (const rule of [...named].sort()) {
      const change = { path, rule, now: now[path]?.[rule] ?? 0, was: was[path]?.[rule] ?? 0 }
      if (change.now > change.was) grown.push(change)
      else if (change.now < change.was) shrunk.push(change)
    }
  }
  return { grown, shrunk }
}
export function readBaseline(path = BASELINE): Counts {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Counts) : {}
}
export function written(counts: Counts): string {
  const sorted: Counts = {}
  for (const path of Object.keys(counts).sort()) {
    const own: Partial<Record<Rule, number>> = {}
    for (const rule of (Object.keys(counts[path] ?? {}) as Rule[]).sort()) {
      const count = counts[path]?.[rule] ?? 0
      if (count > 0) own[rule] = count
    }
    if (Object.keys(own).length > 0) sorted[path] = own
  }
  return `${JSON.stringify(sorted, null, 2)}\n`
}
export function explain(grown: Change[], hits: Record<string, Hit[]>): string {
  const lines = grown.map((one) => {
    const where = (hits[one.path] ?? [])
      .filter((hit) => hit.rule === one.rule)
      .map((hit) => `    ${one.path}:${String(hit.line)} ${hit.what}`)
    return [
      `  ${one.path}: ${one.rule} ${String(one.now)}, baseline ${String(one.was)} (${RULES[one.rule]})`,
      ...where,
    ].join('\n')
  })
  return ['Use the kit and its tokens; what the kit lacks goes into the kit first.', ...lines].join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { counts, hits } = scanRepo()
  const was = readBaseline()
  const { grown, shrunk } = compare(counts, was)
  const writing = process.argv.includes('--write')
  if (grown.length > 0 && !(writing && process.argv.includes('--grow'))) {
    console.error(explain(grown, hits))
    console.error('A baseline only shrinks. To raise it, pass --write --grow and say why in the commit message.')
    process.exitCode = 1
  } else if (writing) {
    writeFileSync(BASELINE, written(counts))
    console.log(`wrote ${relative(ROOT, BASELINE)}: ${String(shrunk.length)} lower, ${String(grown.length)} higher`)
  } else if (shrunk.length > 0) {
    for (const one of shrunk) console.log(`${one.path}: ${one.rule} ${String(one.now)}, baseline ${String(one.was)}`)
    console.log('Lower the baseline: node scripts/kit-ratchet.ts --write')
    process.exitCode = 1
  }
}
