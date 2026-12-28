import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const PAGE = join(ROOT, 'apps/desktop/src')
const RUST = join(ROOT, 'apps/desktop/src-tauri')
const WIRE = 'crates/base/src/wire.rs'
const HEAR = join(PAGE, 'lib/windows/src/api.ts')
const MADE = join(ROOT, 'apps/desktop/src/lib/crate/src/wires.ts')
type Way = 'in' | 'out'
interface Shape {
  name: string
  file: string
  text: string
  kind: 'struct' | 'enum' | 'type'
  attrs: string
  params: string[]
  given: string[]
  body: string
  tuple: boolean
}
const HANDLED =
  /^(?:&(?:'\w+ )?)?((?:tauri::)?(?:ipc::)?)(AppHandle|WebviewWindow|Webview|Window|State|Request)(?:<.*>)?$/
const SERDE =
  /^(?:rename(?:_all(?:_fields)?)?|default|skip(?:_(?:de)?serializing(?:_if)?)?|(?:de)?serialize_with|with|tag|content|untagged|flatten|alias|deny_unknown_fields)$/
const WORDS = /^(?:String|str|PathBuf|Path|char|Url|OsString)$/
const NUMBERS = /^(?:[ui](?:8|16|32|64|128|size)|f32|f64|NonZero\w+)$/
const LISTS = /^(?:Vec|HashSet|BTreeSet|VecDeque|IndexSet)$/
const TABLES = /^(?:HashMap|BTreeMap|Map|IndexMap)$/
const SAME = /^(?:Box|Arc|Rc|Cow)$/

const files = (readdirSync(RUST, { recursive: true }) as string[])
  .map((one) => one.replaceAll('\\', '/'))
  .filter((one) => /^(?:src|crates)\/.*\.rs$/.test(one) && !one.includes('/tests/'))
  .sort()
  .map((name) => ({ name, text: spelled(readFileSync(join(RUST, name), 'utf8').split(/\nmod tests \{/)[0] ?? '') }))

function spelled(text: string): string {
  let said = text
  for (const [all, macro = '', body = ''] of text.matchAll(/^macro_rules! (\w+) \{\n(.*?)^\}/gms)) {
    said = said.replace(all, '')
    const attrs = /=> \{(.*?)pub (?:struct|enum) \$name/s.exec(body)?.[1]?.match(/#\[[^\n$]*\]/g)
    const [, row = '', made = ''] = /^\s*\(\$\(((?:\$\w+:\w+ ?)+),\)\*\) => \{(.*)\}/s.exec(body) ?? []
    const words = [...row.matchAll(/\$\w+/g)].map(([word]) => word)
    said = said.replace(new RegExp(`^${macro}! \\{\n(.*?)^\\}`, 'gms'), (use, given: string) => {
      if (attrs) return use.replace(/^ {4}(?=(?:struct|enum) )/gm, `${attrs.join('\n')}\n`)
      const rows = parts(given).map((one) => one.match(/"[^"]*"|\S+/g) ?? [])
      return made.replace(/\$\((.*?)\),?\*/gs, (_, each: string) =>
        rows.map((one) => words.reduce((line, word, at) => line.replaceAll(word, () => one[at] ?? ''), each)).join(' '),
      )
    })
  }
  return said
}
function sure<T>(one: T | undefined): T {
  if (one === undefined) throw new Error('a part that has to be there is missing')
  return one
}
function closing(text: string, from: number): number {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}', '<': '>' }
  const open = text[from] ?? ''
  const shut = pairs[open]
  let deep = 0
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === '"') {
      for (at += 1; text[at] !== '"'; at += 1) if (text[at] === '\\') at += 1
      continue
    }
    if (text[at] === open) deep += 1
    if (text[at] === shut && !(shut === '>' && /[-=]/.test(text[at - 1] ?? '')) && (deep -= 1) === 0) return at
  }
  throw new Error(`nothing closes ${text.slice(from, from + 60)}`)
}
function parts(text: string): string[] {
  const found: string[] = []
  let from = 0
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === '"') for (at += 1; text[at] !== '"'; at += 1) if (text[at] === '\\') at += 1
    if ('([{<'.includes(text[at] ?? ',')) at = closing(text, at)
    else if (text[at] === ',') {
      found.push(text.slice(from, at))
      from = at + 1
    }
  }
  return [...found, text.slice(from)].map((one) => one.trim()).filter(Boolean)
}
function attributed(text: string): { attrs: string; rest: string } {
  let rest = text.trim()
  let attrs = ''
  while (rest.startsWith('#[')) {
    const end = closing(rest, 1)
    attrs += rest.slice(0, end + 1)
    rest = rest.slice(end + 1).trim()
  }
  return { attrs, rest }
}
function serde(attrs: string): Map<string, string> {
  const said = new Map<string, string>()
  if (/(?<!#\[)\bserde\s*\(/.test(attrs)) throw new Error(`${attrs.trim()} is not read here`)
  for (const { index } of attrs.matchAll(/#\[serde\(/g)) {
    const open = attrs.indexOf('(', index)
    for (const one of parts(attrs.slice(open + 1, closing(attrs, open)))) {
      const [key = '', value = 'true'] = one.split(/\s*=\s*/)
      if (!SERDE.test(key)) throw new Error(`serde(${one}) is not read here`)
      said.set(key, value.replaceAll('"', ''))
    }
  }
  return said
}
function shapesIn(name: string, text: string): Shape[] {
  const found: Shape[] = []
  for (const one of text.matchAll(
    /((?:^[ \t]*#\[[^\n]*\n)*)^[ \t]*(?:pub(?:\([^)]*\))? )?(struct|enum|type) (\w+)/gm,
  )) {
    const [all, attrs = '', kind = '', called = ''] = one
    let at = one.index + all.length
    let params: string[][] = []
    if (text[at] === '<') {
      const end = closing(text, at)
      params = parts(text.slice(at + 1, end))
        .filter((each) => !each.startsWith("'"))
        .map((each) => each.split(/[:=]/).map((part) => part.trim()))
      at = end + 1
    }
    while (/\s/.test(text[at] ?? '')) at += 1
    const base = {
      name: called,
      file: name,
      text,
      kind: kind as Shape['kind'],
      attrs,
      params: params.map((each) => sure(each[0])),
      given: params.flatMap((each) => each.slice(1)),
    }
    if (kind === 'type')
      found.push({ ...base, body: text.slice(text.indexOf('=', at) + 1, text.indexOf(';', at)).trim(), tuple: true })
    else if (text[at] === ';') found.push({ ...base, body: '', tuple: true })
    else if (text[at] === '(' || text[at] === '{')
      found.push({ ...base, body: text.slice(at + 1, closing(text, at)), tuple: text[at] === '(' })
  }
  return found
}
const shapes = Map.groupBy(
  files.flatMap((one) => shapesIn(one.name, one.text)),
  (one) => one.name,
)
const pascal = (name: string) => name.replace(/(?:^|_)(\w)/g, (_, one: string) => one.toUpperCase())
const camel = (name: string) => pascal(name).replace(/^./, (one) => one.toLowerCase())
const snake = (name: string) => name.replace(/(?<!^)[A-Z]/g, '_$&').toLowerCase()
function styled(name: string, style: string | undefined, field: boolean): string {
  const words = field ? name : snake(name)
  if (style === undefined || style === (field ? 'snake_case' : 'PascalCase')) return name
  if (style === 'camelCase') return camel(name)
  if (style === 'snake_case') return words
  if (style === 'kebab-case') return words.replaceAll('_', '-')
  if (style === 'lowercase') return name.toLowerCase()
  throw new Error(`the style ${style} of ${name} is not known here`)
}
function imported(text: string): Map<string, string[]> {
  const all = new Map<string, string[]>()
  const walk = (said: string, before: string[]) => {
    for (const one of parts(said)) {
      const open = one.indexOf('{')
      const path = [...before, ...(open < 0 ? one : one.slice(0, open)).split('::').filter(Boolean)]
      if (open >= 0) walk(one.slice(open + 1, closing(one, open)), path)
      else {
        const [last = '', alias] = sure(path.at(-1)).split(' as ')
        const called = alias ?? (last === 'self' ? sure(path.at(-2)) : last)
        if (!all.has(called)) all.set(called, last === 'self' ? path.slice(0, -1) : [...path.slice(0, -1), last])
      }
    }
  }
  for (const [, said = ''] of text.matchAll(/^\s*(?:pub(?:\([^)]*\))? )?use ([^;]+);/gm)) walk(said, [])
  return all
}
const shared = (one: string[], other: string[]) => one.findIndex((part, at) => part !== other[at])
function closest<T>(all: T[], how: (one: T) => number): T[] {
  const most = all.reduce((best, one) => Math.max(best, how(one)), -1)
  return all.filter((one) => how(one) === most)
}
function found(name: string, path: string[], file: string, text: string): Shape {
  const all = shapes.get(name) ?? []
  const here = all.filter((one) => one.file === file)
  if (!path.length && here.length === 1) return sure(here[0])
  const home = (one: string) =>
    one
      .replace(/^crates\//, '')
      .replace(/\/src\//, '/')
      .replace(/(?:\/(?:mod|lib))?\.rs$/, '')
      .replaceAll('-', '_')
      .split('/')
  const used = imported(text)
  const from = path.length
    ? path.flatMap((one, at) => (at === 0 ? (used.get(one) ?? [one]) : [one]))
    : (used.get(name)?.slice(0, -1) ?? used.get('*') ?? [])
  const last = from
    .filter((one) => !['self', 'super', 'crate'].includes(one))
    .at(-1)
    ?.replace(/^orden_/, '')
  const near =
    all.length === 1
      ? all
      : closest(
          all.filter((one) => last !== undefined && home(one.file).includes(last)),
          (one) => shared(home(file), home(one.file)),
        )
  if (near.length === 1) return sure(near[0])
  const through = files.filter(
    (one) => last !== undefined && home(one.name).at(-1) === last && imported(one.text).has(name),
  )
  if (!near.length && through.length === 1) return found(name, [], sure(through[0]).name, sure(through[0]).text)
  throw new Error(
    `${file}: ${[...path, name].join('::')} names ${near.length} of ${all.length} types: ${all.map((one) => one.file).join(', ')}`,
  )
}
const named = new Map<string, { shape: Shape; way: Way; text: string }>()
const names = new Map<string, string>()
function typed(said: string, file: string, text: string, way: Way, params: string[] = []): string {
  const type = said
    .trim()
    .replace(/^&\s*(?:'\w+\s+)?(?:mut\s+)?/, '')
    .replace(/^(?:impl|dyn)\s+/, '')
  const go = (one: string) => typed(one, file, text, way, params)
  if (type === '()' || type === '') return 'null'
  if (type.startsWith('(')) return `${way === 'in' ? 'readonly ' : ''}[${parts(type.slice(1, -1)).map(go).join(', ')}]`
  if (type.startsWith('[')) return list(go(type.slice(1, -1).split(';')[0] ?? ''), way)
  const {
    path = '',
    name = '',
    inner = '',
  } = /^(?<path>(?:\w+::)*)(?<name>\w+)(?:<(?<inner>.*)>)?$/s.exec(type)?.groups ?? {}
  if (!name) throw new Error(`${file}: ${type} is not read here`)
  const given = parts(inner).filter((one) => !one.startsWith("'"))
  if (params.includes(name)) return name
  if (name === 'bool') return 'boolean'
  if (WORDS.test(name)) return 'string'
  if (NUMBERS.test(name)) return 'number'
  if (name === 'Option') return `${go(sure(given[0]))} | null`
  if (name === 'Value' || name === 'RawValue' || name === 'InvokeResponseBody') return 'unknown'
  if (name === 'Response') return 'ArrayBuffer'
  if (name === 'Channel') return `Channel<${typed(sure(given[0]), file, text, 'out', params)}>`
  if (LISTS.test(name)) return list(go(sure(given[0])), way)
  if (TABLES.test(name)) return `Record<string, ${given[1] ? go(given[1]) : 'unknown'}>`
  if (SAME.test(name)) return go(sure(given.at(-1)))
  const true_ = path ? undefined : imported(text).get(name)?.at(-1)
  if (true_ && true_ !== name && true_ !== '*')
    return typed(type.replace(name, true_), file, text.replace(/ as \w+/g, ''), way, params)
  const shape = found(name, path.split('::').filter(Boolean), file, text)
  if (shape.kind === 'type') return typed(shape.body, shape.file, shape.text, way, shape.params)
  const called = define(shape, way)
  const filled = given.length ? given.map(go) : shape.given.map((one) => typed(one, shape.file, shape.text, way))
  return filled.length ? `${called}<${filled.join(', ')}>` : called
}
function handled(type: string, file: string, text: string): boolean {
  const [, path, name] = HANDLED.exec(type) ?? []
  if (!name || path) return name !== undefined
  const own = (shapes.get(name) ?? []).some((one) => one.file === file)
  if (!own && (imported(text).get(name)?.[0] ?? 'tauri') === 'tauri') return true
  const shape = found(name, [], file, text)
  return shape.kind === 'type' && handled(shape.body, shape.file, shape.text)
}
const together = (all: string[]) =>
  all.length === 0 ? 'null' : all.length === 1 ? sure(all[0]) : `readonly [${all.join(', ')}]`
const list = (of: string, way: Way) =>
  `${way === 'in' ? 'readonly ' : ''}${/ [|&] |^readonly /.test(of) ? `(${of})` : of}[]`
function define(shape: Shape, way: Way): string {
  const key = `${shape.file} ${shape.name} ${way}`
  const before = names.get(key)
  if (before) return before
  const module = sure(shape.file.split('/').at(-1)).replace(/\.rs$/, '')
  const alone = (shapes.get(shape.name) ?? []).length === 1
  const called = `${alone ? '' : pascal(module)}${shape.name}${way === 'in' ? 'In' : ''}`
  names.set(key, called)
  named.set(called, { shape, way, text: '' })
  const text = written(shape, way)
  if (!text) throw new Error(`${shape.file}: ${shape.name} has nothing in it that is read here`)
  named.set(called, { shape, way, text })
  return called
}
function written(shape: Shape, way: Way): string {
  const said = serde(shape.attrs)
  const derives = way === 'out' ? 'Serialize' : 'Deserialize'
  const own = new RegExp(`impl[^{\n]*Serialize for ${shape.name}\\b`).exec(shape.text)
  if (way === 'out' && own) {
    const said = shape.text.slice(own.index, closing(shape.text, shape.text.indexOf('{', own.index)))
    const asked = /self\.(\w+)\(\)\.serialize\(to\)/.exec(said)?.[1]
    const gives = asked && new RegExp(`fn ${asked}\\(&self\\) -> ([^{]+) \\{`).exec(shape.text)?.[1]
    if (gives) return typed(gives, shape.file, shape.text, way, shape.params)
    return parts(shape.body)
      .map((one) => {
        const [, name = '', body = ''] = /^(\w+)(?:\((.*)\))?$/.exec(one) ?? []
        const word = new RegExp(`Self::${name} => to\\.serialize_str\\("(\\w+)"\\)`).exec(said)?.[1]
        if (word) return `'${word}'`
        if (new RegExp(`Self::${name}\\((\\w+)\\) => \\1\\.serialize\\(to\\)`).test(said))
          return typed(body, shape.file, shape.text, way, shape.params)
        throw new Error(`${shape.file}: how ${shape.name}::${name} is written is not read here`)
      })
      .join(' | ')
  }
  if (!new RegExp(`derive\\([^)]*\\b${derives}\\b`).test(shape.attrs))
    throw new Error(`${shape.file}: ${shape.name} does not derive ${derives}`)
  const style = said.get('rename_all')
  if (shape.kind === 'struct') {
    if (!shape.tuple) return fields(shape.body, shape, way, style, said.has('default'))
    const inner = parts(shape.body).map((one) =>
      typed(attributed(one).rest.replace(/^pub(?:\([^)]*\))? /, ''), shape.file, shape.text, way, shape.params),
    )
    return together(inner)
  }
  const tag = said.get('tag')
  const content = said.get('content')
  const variants = parts(shape.body).map((one) => {
    const { attrs, rest } = attributed(one)
    const own = serde(attrs)
    if (own.has('skip') || own.has(way === 'out' ? 'skip_serializing' : 'skip_deserializing')) return null
    const [, name = '', body = ''] = /^(\w+)\s*(.*)$/s.exec(rest.replace(/\s*=\s*-?\d+$/, '')) ?? []
    const word = `'${own.get('rename') ?? styled(name, style, false)}'`
    const inside = body.startsWith('{')
      ? fields(
          body.slice(1, closing(body, 0)),
          shape,
          way,
          own.get('rename_all') ?? said.get('rename_all_fields'),
          own.has('default'),
        )
      : body.startsWith('(')
        ? together(
            parts(body.slice(1, closing(body, 0))).map((each) =>
              typed(attributed(each).rest, shape.file, shape.text, way, shape.params),
            ),
          )
        : null
    if (said.has('untagged')) return inside ?? 'null'
    if (tag && content) return inside === null ? `{ ${tag}: ${word} }` : `{ ${tag}: ${word}; ${content}: ${inside} }`
    if (tag)
      return inside === null
        ? `{ ${tag}: ${word} }`
        : inside.startsWith('{')
          ? `{ ${tag}: ${word};${inside.slice(1)}`
          : `({ ${tag}: ${word} } & ${inside})`
    return inside === null ? word : `{ ${word}: ${inside} }`
  })
  return variants.filter((one) => one !== null).join(' | ')
}
function fields(body: string, shape: Shape, way: Way, style: string | undefined, loose: boolean): string {
  const flat: string[] = []
  const own = parts(body).flatMap((one) => {
    const { attrs, rest } = attributed(one)
    const said = serde(attrs)
    if (said.has('skip') || said.has(way === 'out' ? 'skip_serializing' : 'skip_deserializing')) return []
    const [, name = '', type = ''] = /^(?:pub(?:\([^)]*\))? )?(?:r#)?(\w+)\s*:\s*(.*)$/s.exec(rest) ?? []
    if (said.has('with') || (way === 'out' && said.has('serialize_with')))
      throw new Error(`${shape.file}: ${shape.name}.${name} is written by a function of its own`)
    const is = typed(type, shape.file, shape.text, way, shape.params)
    if (said.has('flatten')) {
      flat.push(is)
      return []
    }
    const absent =
      way === 'out'
        ? said.has('skip_serializing_if') ||
          (shape.attrs.includes('skip_serializing_none') && type.startsWith('Option<'))
        : loose || said.has('default') || / \| null$/.test(is)
    const called = said.get('rename') ?? styled(name, style, true)
    return [
      `${/^\w+$/.test(called) ? called : `'${called}'`}${absent ? '?' : ''}: ${way === 'out' && absent ? is.replace(/ \| null$/, '') : is}${way === 'in' && absent ? ' | undefined' : ''}`,
    ]
  })
  const plain = `{ ${own.join('; ')} }`
  return flat.length ? [plain, ...flat.map((one) => `(${one})`)].join(' & ') : plain
}
interface Command {
  args: string
  gives: string
}
const commands = new Map<string, Command>()
const wrong: string[] = []
for (const { name: file, text } of files) {
  let read = 0
  for (const one of text.matchAll(
    /#\[tauri::command(?:\(async\))?\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))? )?(?:async )?fn (\w+)/g,
  )) {
    const called = sure(one[1])
    read += 1
    try {
      let at = one.index + one[0].length
      if (text[at] === '<') at = closing(text, at) + 1
      const end = closing(text, at)
      const taken = parts(text.slice(at + 1, end)).flatMap((each) => {
        const [, name = '', type = ''] = /^(?:mut )?_?(\w+)\s*:\s*(.*)$/s.exec(attributed(each).rest) ?? []
        if (handled(type.trim(), file, text)) return []
        const is = typed(type, file, text, 'in')
        return [`${camel(name)}${/ \| null$/.test(is) ? '?' : ''}: ${is}${/ \| null$/.test(is) ? ' | undefined' : ''}`]
      })
      const body = text.slice(end, text.indexOf('\n}\n', end))
      const raw = /\bRequest\b/.test(text.slice(at, end)) ? /raw_sent::<([\w:]+)>/.exec(body)?.[1] : null
      if (raw === undefined && body.includes('raw_sent(')) throw new Error('what its raw request carries is not named')
      const result = text
        .slice(end + 1, text.indexOf('{', end))
        .replace(/\bwhere\b.*/s, '')
        .replace('->', '')
        .trim()
      const good = /^Result<(.*)>$/s.exec(result)?.[1]
      const command = {
        args:
          raw === undefined
            ? 'Uint8Array'
            : raw
              ? `${typed(raw, file, text, 'in')} & { bytes: Uint8Array }`
              : `{ ${taken.join('; ')} }`,
        gives: typed(good ? sure(parts(good)[0]) : result, file, text, 'out').replace(/^null$/, 'undefined'),
      }
      const before = commands.get(called)
      if (before && JSON.stringify(before) !== JSON.stringify(command))
        wrong.push(`${called} is there twice: ${before.args} ${before.gives} and ${command.args} ${command.gives}`)
      commands.set(called, command)
    } catch (error) {
      wrong.push(`${called}: ${String(error)}`)
    }
  }
  const marked = text.match(/(?<!"#\[)\btauri::(?:command\b|\{[^;]*\bcommand\b)|#\[command\b/g)?.length ?? 0
  if (marked !== read) wrong.push(`${file} marks ${marked} commands, and ${read} are read here`)
}
const wires = new Map<string, string>()
for (const { name: file, text } of files) {
  let read = 0
  for (const one of text.matchAll(/^[ \t]*(?:pub )?const \w+: (?:orden_base::wire::)?Wire</gm)) {
    const open = one.index + one[0].length - 1
    const said = text.slice(open + 1, closing(text, open))
    const name = /^>\s*=\s*(?:orden_base::wire::)?Wire::new\("([^"]+)"\);/.exec(text.slice(open + said.length + 1))?.[1]
    if (!name || wires.has(name)) wrong.push(`${file}: ${one[0]}${said}> has no name of its own`)
    else wires.set(name, typed(said, file, text, 'out'))
    read += 1
  }
  if (file === WIRE) continue
  const built = text.match(/\bWire\s*(?:::|as\b)|<\s*(?:\w+::)*Wire\b|\btype\b[^;]*\bWire\b/g)?.length ?? 0
  if (built !== read) wrong.push(`${file} makes ${built} wires, and ${read} are read here`)
  if (/\bEmitter\b|\btauri::(?:\*|\{[^;]*\*)/.test(text)) wrong.push(`${file} tells a page past Wire`)
}
const lines = [
  "import type { Channel } from './native'",
  '',
  ...[...named]
    .sort(([one], [other]) => (one < other ? -1 : 1))
    .map(
      ([name, { shape, text }]) =>
        `export type ${name}${shape.params.length ? `<${shape.params.join(', ')}>` : ''} = ${text}`,
    ),
  'export interface Commands {',
  ...[...commands]
    .sort(([one], [other]) => (one < other ? -1 : 1))
    .map(([name, one]) => `  ${name}: { args: ${one.args}; gives: ${one.gives} }`),
  '}',
  'export interface Wires {',
  ...[...wires].sort(([one], [other]) => (one < other ? -1 : 1)).map(([name, said]) => `  '${name}': ${said}`),
  '}',
]
const made = `${lines.join('\n')}\n`
if (process.argv.includes('--check')) {
  if (readFileSync(MADE, 'utf8') !== made) wrong.push('crate/src/wires.ts is not what Rust says: node scripts/wires.ts')
  const pages = (readdirSync(PAGE, { recursive: true }) as string[])
    .map((one) => join(PAGE, one))
    .filter((one) => /\.(?:ts|svelte)$/.test(one) && !/\.test\.ts$/.test(one) && one !== MADE)
    .map((one) => ({ name: one, text: readFileSync(one, 'utf8') }))
  const heard = new Set<string>()
  for (const { name, text } of pages) {
    for (const [, before = '', wire = ''] of text.matchAll(/(\w*\W\s*)['"`]([\w:/-]+)['"`]/g)) {
      if (!wires.has(wire)) continue
      if (/^hear\w*\(/.test(before)) heard.add(wire)
      else if (before !== 'Wires[') wrong.push(`${name} names ${wire} past hearHere`)
    }
    if (name === HEAR || !/@tauri-apps\/api\/(?:event|web|window)/.test(text)) continue
    for (const one of text.matchAll(/\b(?:listen|once)\s*(?=[<(])/g)) {
      const at = one.index + one[0].length
      const said = text.slice((text[at] === '<' ? closing(text, at) + 1 : at) + 1).trimStart()
      if (!/^(?:\)|'tauri:)/.test(said)) wrong.push(`${name} listens past hearHere: ${said.split('\n')[0]}`)
    }
  }
  for (const name of wires.keys()) if (!heard.has(name)) wrong.push(`no page hears ${name}`)
} else writeFileSync(MADE, made)
if (wrong.length) console.error(wrong.join('\n'))
console.log(`${commands.size} commands, ${wires.size} wires, ${named.size} types, ${wrong.length} wrong`)
process.exitCode = wrong.length ? 1 : 0
