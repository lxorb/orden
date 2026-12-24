import { shownName } from '@orden/markdown/note-name'
import { shownPath } from '@orden/markdown/shown'
import { folderOf as parentOf, nameOf } from '../../platform/src/api'
import { htmlLine, lostLine } from './counted'
import { folderPlan } from './folder'
import { dayOf, freeKey, type Meta, noteText, propertyName, type Property } from './meta'
import { hasNotionId, Names, pageLink, safeName, safeParts, withoutNotionId } from './names'
import {
  baseBlock,
  type Database,
  databaseOf,
  type Kind,
  kindOf,
  notionDate,
  pageName,
  valueAs,
} from './notion-database'
import type { ImportPlan, Planned } from './plan'
import type { Source } from './sources'
import { pageOf, wordsIn } from './html'
import { pageMarkdown } from './from-page'
import { decoded } from './words'

const HTML = /\.html?$/i
const MARKDOWN = /\.(md|markdown)$/i
const CSV = /\.csv$/i
const PROPERTY = /^([A-Z][^:\n.]{0,39}): *(.*)$/
const MADE = /^(created|created time|created at|date)$/i
const CHANGED = /^(last edited time|last edited|last modified|updated)$/i
const LABELS = /^(tags?|multi-select|select|labels?)$/i
export async function readNotion(exported: readonly Source[]): Promise<ImportPlan> {
  const sources = unwrapped(exported)
  const html = sources.filter((one) => HTML.test(one.path)).length
  const markdown = sources.filter((one) => MARKDOWN.test(one.path)).length
  if (html > markdown) return readNotionHtml(sources)
  const names = new Names()
  const kept = usefulCsvs(sources)
  const paths = new Set(sources.map((one) => one.path))
  let views = 0
  const databases = new Map<string, Database>()
  const folders = rowFolders(sources, kept)
  const folderOf = (csv: string) => folders.get(csv) ?? csv.replace(/(_all)?\.csv$/i, '')
  for (const source of sources) {
    if (kept.has(source.path)) databases.set(folderOf(source.path), databaseOf(await source.text()))
  }
  const placed = new Map<string, string>()
  const owners = new Map<string, string>()
  for (const csv of kept) owners.set(folderOf(csv), csv)
  for (const one of sources) {
    if (MARKDOWN.test(one.path)) owners.set(one.path.replace(MARKDOWN, ''), one.path)
  }
  const placeOf = notionPaths(names, owners, (path, folder) => {
    if (!isTable(path)) return inside(folder(parentOf(path)), safeParts(nameOf(path), withoutNotionId))
    const own = folderOf(path)
    return `${inside(folder(parentOf(own)), safeName(withoutNotionId(nameOf(own))))}.md`
  })
  const plan = await folderPlan(sources, {
    format: 'notion',
    place: (source) => {
      if (isIndex(source.path)) return { to: null }
      if (isTable(source.path)) {
        if (!kept.has(source.path)) {
          views += 1
          return { to: null }
        }
        const path = placeOf(source.path)
        const database = databases.get(folderOf(source.path))
        if (database) placed.set(folderOf(source.path), path)
        return {
          to: path,
          read: () => {
            const name = shownName(nameOf(path))
            if (!database) return { text: '', title: name }
            const keys = keysOf(database)
            return { text: baseBlock(database, (one) => keys.get(one) ?? ''), title: name }
          },
        }
      }
      if (!MARKDOWN.test(source.path)) return { to: placeOf(source.path) }
      const database = databases.get(parentOf(source.path))
      return {
        to: placeOf(source.path),
        read: (text) => {
          const said = notionPage(text, database?.kinds, database && keysOf(database))
          return { text: viewsFollowed(said.body, source.path, paths), title: null, meta: said.meta }
        },
      }
    },
  })
  for (const [folder, database] of databases) {
    const note = placed.get(folder)
    if (note) plan.files.push(...(await missingRows(database, folder, note, sources, names)))
  }
  plan.lost.push(...lostLine(views, 'saved view is', 'saved views are', ' left out, and every row is in the table'))
  return plan
}
const NAMED = /^(.*) ([0-9a-f]{32})$/i
function rowFolders(sources: readonly Source[], kept: ReadonlySet<string>): Map<string, string> {
  const folders = new Set<string>()
  for (const one of sources) {
    const parts = one.path.split('/')
    for (let at = 1; at < parts.length; at += 1) folders.add(parts.slice(0, at).join('/'))
  }
  const found = new Map<string, string>()
  for (const csv of kept) {
    const stem = csv.replace(/(_all)?\.csv$/i, '')
    const name = nameOf(stem)
    const parent = stem.slice(0, stem.length - name.length)
    const two = /^(.* [0-9a-f]{32})_(.* [0-9a-f]{32})$/i.exec(name)
    const parts = two ? [two[1] ?? '', two[2] ?? ''] : [name]
    let spellings = ['']
    for (const part of parts) {
      const named = NAMED.exec(part)
      const ways = named
        ? [part, named[1] ?? '', `${named[1] ?? ''} ${(named[2] ?? '').slice(0, 4)}-${(named[2] ?? '').slice(-4)}`]
        : [part]
      spellings = spellings.flatMap((one) => ways.map((way) => (one ? `${one}/${way}` : way)))
    }
    const there = spellings.find((one) => folders.has(`${parent}${one}`))
    found.set(csv, `${parent}${there ?? name}`)
  }
  return found
}
function inside(folder: string, name: string): string {
  return folder ? `${folder}/${name}` : name
}
function notionPaths(
  names: Names,
  owners: ReadonlyMap<string, string>,
  wanted: (path: string, folder: (path: string) => string) => string,
): (path: string) => string {
  const placed = new Map<string, string>()
  const folder = (path: string): string => {
    if (!path) return ''
    const owner = owners.get(path)
    if (owner !== undefined) return shownPath(place(owner))
    return inside(folder(parentOf(path)), safeName(withoutNotionId(nameOf(path))))
  }
  const place = (path: string): string => {
    const known = placed.get(path)
    if (known !== undefined) return known
    const free = names.free(wanted(path, folder))
    placed.set(path, free)
    return free
  }
  return place
}
const WRAPPER = /^Export-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:-Part-\d+)?\//i
function unwrapped(sources: readonly Source[]): readonly Source[] {
  if (!sources.length || !sources.every((one) => WRAPPER.test(one.path))) return sources
  return sources.map((one) => ({ ...one, path: one.path.replace(WRAPPER, '') }))
}
function isIndex(path: string): boolean {
  return /^index\.html$/i.test(path)
}
function viewsFollowed(text: string, from: string, paths: ReadonlySet<string>): string {
  return text.replace(/\]\(((?:[^()\s]|\([^()\s]*\))+)\.csv\)/gi, (whole, target: string) => {
    const at = inside(parentOf(from), decoded(target))
    if (paths.has(`${at}_all.csv`)) return `](${target}_all.csv)`
    if (paths.has(`${at}.csv`) || !paths.has(`${at}.md`)) return whole
    return `](${target}.md)`
  })
}
async function missingRows(
  database: Database,
  folder: string,
  note: string,
  sources: readonly Source[],
  names: Names,
): Promise<Planned[]> {
  const [title = '', ...rest] = database.columns
  const pages: { name: string; said: Map<string, string> }[] = []
  for (const one of sources) {
    if (!MARKDOWN.test(one.path) || parentOf(one.path) !== folder) continue
    const said = new Map(propertiesOf(await one.text(), database.kinds)?.said ?? [])
    pages.push({ name: matchable(withoutNotionId(nameOf(one.path)).replace(MARKDOWN, '')), said })
  }
  const took = (is: (page: (typeof pages)[number]) => boolean) => {
    const at = pages.findIndex(is)
    if (at !== -1) pages.splice(at, 1)
    return at !== -1
  }
  const nameIn = (row: Record<string, string>) => safeName((row[title] ?? '').split('\n')[0] ?? '')
  const unnamed = database.rows.filter((row) => !took((page) => page.name === matchable(nameIn(row))))
  return unnamed.flatMap((row) => {
    const said = rest.map((column): [string, string] => [column, (row[column] ?? '').trim()])
    const same = (page: Map<string, string>) =>
      said.every(([column, value]) => (page.get(column)?.trim() ?? '') === value)
    if (said.some(([, value]) => value) && took((page) => same(page.said))) return []
    const name = nameIn(row)
    const text = noteText(name, '', metaOf(fieldsOf(said, database.kinds, keysOf(database))))
    return [{ kind: 'note' as const, path: names.free(`${shownPath(note)}/${name}.md`), text }]
  })
}
function matchable(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}
function keysOf(database: Database): Map<string, string> {
  const columns = database.columns.slice(1)
  const keys = new Map<string, string>()
  const taken = new Set<string>(['date', 'updated'])
  for (const column of columns) {
    if (LABELS.test(column)) keys.set(column, 'tags')
  }
  if (keys.size) taken.add('tags')
  for (const [kind, own] of [
    [MADE, 'date'],
    [CHANGED, 'updated'],
  ] as const) {
    const days = [...columns]
      .sort((one, two) => Number(/^created/i.test(two)) - Number(/^created/i.test(one)))
      .find((column) => kind.test(column) && readsAsDays(database, column))
    if (days) keys.set(days, own)
  }
  for (const [at, column] of columns.entries()) {
    if (keys.has(column)) continue
    const own = MADE.test(column) ? 'date' : CHANGED.test(column) ? 'updated' : null
    keys.set(column, freeKey(own ?? (propertyName(column) || `column-${at + 2}`), taken))
  }
  return keys
}
function readsAsDays(database: Database, column: string): boolean {
  const said = database.rows.map((row) => (row[column] ?? '').trim()).filter(Boolean)
  return said.length > 0 && said.every((one) => dayIn(one) !== null)
}
function isTable(path: string): boolean {
  const name = nameOf(path).replace(/_all(\.csv)$/i, '$1')
  return CSV.test(name) && hasNotionId(name)
}
function usefulCsvs(sources: readonly Source[]): Set<string> {
  const csvs = sources.filter((one) => isTable(one.path)).map((one) => one.path)
  const alls = new Set(csvs.filter((one) => /_all\.csv$/i.test(one)).map((one) => one.replace(/_all\.csv$/i, '')))
  return new Set(csvs.filter((one) => /_all\.csv$/i.test(one) || !alls.has(one.replace(CSV, ''))))
}
export function notionPage(
  text: string,
  kinds?: ReadonlyMap<string, Kind>,
  keys?: ReadonlyMap<string, string>,
): { body: string; meta: Meta } {
  const found = propertiesOf(text, kinds)
  if (!found) return { body: text, meta: {} }
  return { body: found.body, meta: metaOf(fieldsOf(found.said, kinds, keys)) }
}
function propertiesOf(
  text: string,
  kinds?: ReadonlyMap<string, Kind>,
): { said: [string, string][]; body: string } | null {
  const lines = text.split('\n').map((line) => line.replace(/\r$/, ''))
  let at = 0
  const title = lines[at]?.startsWith('# ') ? lines[at] : null
  if (title !== null) at += 1
  let found = blockAt(lines, at, kinds)
  if (!found && kinds && title !== null && !lines[at]?.trim()) {
    const after = blockAt(lines, at + 1, kinds)
    if (after?.said.every(([name]) => kinds.has(name))) found = after
  }
  if (!found) return null
  const body = [title, ...lines.slice(found.end)].filter((one) => one !== null).join('\n')
  return { said: found.said, body }
}
function blockAt(
  lines: readonly string[],
  at: number,
  kinds?: ReadonlyMap<string, Kind>,
): { said: [string, string][]; end: number } | null {
  const said: [string, string][] = []
  let end = at
  while (end < lines.length) {
    const line = lines[end] ?? ''
    if (!line.trim()) break
    const one = propertyIn(line, kinds)
    if (!one) return null
    said.push(one)
    end += 1
  }
  return said.length ? { said, end } : null
}
function propertyIn(line: string, kinds?: ReadonlyMap<string, Kind>): [string, string] | null {
  let known = ''
  for (const name of kinds?.keys() ?? []) {
    if (name.length > known.length && line.startsWith(`${name}:`)) known = name
  }
  if (known) return [known, line.slice(known.length + 1).trim()]
  const found = PROPERTY.exec(line)
  return found ? [found[1] ?? '', found[2] ?? ''] : null
}
interface Field {
  name: string
  value: Property
  key?: string | undefined
  words?: string
  labels?: string[]
}
const dayIn = (words: string): string | null => notionDate(words)?.slice(0, 10) ?? dayOf(words)
function metaOf(fields: readonly Field[]): Meta {
  const days: { date?: string; updated?: string } = {}
  const extra: [string, Property][] = []
  const tags: string[] = []
  for (const { name, key, value, words = '', labels = [] } of fields) {
    const own = MADE.test(name) ? 'date' : CHANGED.test(name) ? 'updated' : null
    const day = own && !days[own] && (key ?? own) === own ? dayIn(words) : null
    if (own && day) days[own] = day
    else if (words && LABELS.test(name)) tags.push(...(labels.length ? labels : words.split(',')))
    else extra.push([key ?? name, value])
  }
  return { ...days, tags, extra }
}
const fieldsOf = (
  said: readonly [string, string][],
  kinds?: ReadonlyMap<string, Kind>,
  keys?: ReadonlyMap<string, string>,
): Field[] =>
  said.flatMap(([name, value]) => {
    const words = value.trim()
    if (!words) return []
    return [{ name, words, key: keys?.get(name), value: valueAs(kinds?.get(name) ?? kindOf([words]), words) }]
  })
async function readNotionHtml(sources: readonly Source[]): Promise<ImportPlan> {
  const names = new Names()
  const owners = new Map<string, string>()
  for (const one of sources) {
    if (HTML.test(one.path) && !isIndex(one.path)) owners.set(one.path.replace(HTML, ''), one.path)
  }
  const placeOf = notionPaths(names, owners, (path, folder) =>
    inside(folder(parentOf(path)), safeParts(nameOf(path), withoutNotionId).replace(HTML, '.md')),
  )
  const plan = await folderPlan(sources, {
    format: 'notion',
    place: (source) => {
      if (isIndex(source.path)) return { to: null }
      if (!HTML.test(source.path)) return { to: placeOf(source.path) }
      return {
        to: placeOf(source.path),
        read: (text) => {
          const said = notionHtml(text)
          return { text: pageMarkdown(said.html), title: null, meta: said.meta }
        },
      }
    },
  })
  plan.lost.push(...htmlLine(owners.size))
  return plan
}
function notionHtml(text: string): { html: string; meta: Meta } {
  const page = pageOf(text)
  const table = page.querySelector<HTMLTableElement>('table.properties')
  const meta = metaOf([...(table?.rows ?? [])].flatMap(tableField))
  table?.remove()
  for (const box of page.querySelectorAll('div.checkbox')) {
    const on = box.classList.contains('checkbox-on')
    if (!box.nextElementSibling?.matches('[class^="to-do-children"]')) {
      box.replaceWith(on ? 'Yes' : 'No')
      continue
    }
    const input = page.ownerDocument.createElement('input')
    input.setAttribute('type', 'checkbox')
    input.toggleAttribute('checked', on)
    box.replaceWith(input)
  }
  return { html: page.innerHTML, meta }
}
function tableField(row: HTMLTableRowElement): Field[] {
  const type = /property-row-(\S+)/.exec(row.className)?.[1] ?? 'text'
  const name = wordsIn(row.querySelector('th'))
  const cell = row.querySelector('td')
  if (!name || !cell) return []
  if (type === 'checkbox') return [{ name, value: !!cell.querySelector('.checkbox-on') }]
  const labels = [...cell.querySelectorAll('span.selected-value')].map(wordsIn).filter(Boolean)
  const words = wordsIn(cell).replace(/^@/, '')
  if (!words) return []
  const plain = type === 'date' || type === 'number' ? valueAs(type, words) : words
  const listed = type === 'multi_select' ? labels : labels.join(', ')
  const value = labels.length ? listed : ((type === 'relation' ? relationIn(cell) : null) ?? plain)
  return [{ name, words, labels, value }]
}
function relationIn(cell: Element): string[] | null {
  const links: string[] = []
  for (const one of cell.querySelectorAll('a')) {
    const href = one.getAttribute('href') ?? ''
    if (!HTML.test(href) || /^[a-z][a-z0-9+.-]*:/i.test(href)) return null
    links.push(pageLink(pageName(href)))
  }
  return links.length ? links : null
}
