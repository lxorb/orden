import type { FormatId, ImportPlan } from './plan'
import type { Source } from './sources'
import { isHousekeeping } from '@orden/markdown/housekeeping'
import type { LinkFormat } from '../../link-format/src/api'
import { asRecord, isRecord, nameOf, parsed } from '../../platform/src/api'
import { isNoteFile } from './folder'
import { hasNotionId, isHidden, looksLikePapers } from './names'
import { atVaultTop, lostInVault, obsidianLinks } from './obsidian'
import { ownSources } from './own'
import type { Rows } from './table'

const PEEK = 20
const CLOSED_TAG = /(^|[\s(])#[^\s#`[\]\n](?:[^#`[\]\n]{0,58}[^\s#`[\]\n])?#(?![\w#])/m
const VAULT = /^([^/]+\/)?\.obsidian\//
const ENTRY = /(^|\/)entries\/[^/]+\.html?$/i
const APPLE_HTML = /Cocoa HTML Writer|Apple-converted-space|-apple-system-font/i
const HTML = /\.html?$/i
const PANDOC = /\.(docx|odt|rtf|epub|rst|textile|tex|opml|org|docbook|fb2)$/i
export async function detect(given: readonly Source[]): Promise<FormatId | null> {
  if (given.some((one) => VAULT.test(one.path))) return 'obsidian'
  const sources = given.filter((one) => !isHousekeeping(one.path))
  if (!sources.length) return null
  const paths = sources.map((one) => one.path)
  const has = (pattern: RegExp) => paths.some((one) => pattern.test(one))
  const says = (what: RegExp, within: number, where: RegExp) =>
    anySays(sources, where, (text) => what.test(text.slice(0, within)))
  const otherNotes = has(/\.(md|markdown|txt|html?)$/i)
  if (!otherNotes && has(/\.enex$/i)) return 'evernote'
  if (!otherNotes && (await says(/<note-content[\s>/]/, 8000, /\.note$/i))) return 'tomboy'
  if (looksLikePapers(paths)) return 'pdf-pages'
  const bundle = await bundleWriter(sources)
  if (bundle) return bundle
  if (await looksLikeJournal(sources)) return 'journal'
  if (has(/(^|\/)Keep\/[^/]+\.json$/i)) return 'keep'
  const json = await jsonKind(sources)
  if (json) return json
  if (has(/^([^/]+\/)?logseq\//i) || allPages(paths)) return 'logseq'
  if (looksLikeNotion(paths)) return 'notion'
  const markdown = paths.filter((one) => /\.(md|markdown|txt)$/i.test(one))
  const html = paths.filter((one) => HTML.test(one))
  const csv = paths.filter((one) => /\.(csv|tsv)$/i.test(one))
  if (csv.length && (await looksLikeTodoist(sources))) return 'todoist'
  if (csv.length && !markdown.length && !html.length) return 'table'
  if (html.length && (await says(/content="Microsoft OneNote/i, 4000, HTML))) return 'onenote'
  if (html.length && (await says(APPLE_HTML, 4000, HTML))) return 'apple-notes'
  if (markdown.length) return (await says(CLOSED_TAG, Infinity, /\.(md|markdown)$/i)) ? 'bear' : 'markdown'
  if (html.length) return 'markdown'
  if (has(PANDOC)) return 'pandoc'
  return null
}
function allPages(paths: readonly string[]): boolean {
  const notes = paths.filter(isNoteFile)
  const pages = (path: string) => /^([^/]+\/)?pages\//.test(path)
  return notes.some(pages) && notes.every((path) => pages(path) || /^([^/]+\/)?journals\//i.test(path))
}
function looksLikeNotion(paths: readonly string[]): boolean {
  const named = (path: string) => hasNotionId(nameOf(path).replace(/_all(\.csv)$/i, '$1'))
  const pages = paths.filter((one) => /\.(md|markdown|html?)$/i.test(one) && !/(^|\/)index\.html$/i.test(one))
  return pages.length ? pages.every(named) : paths.some(named)
}
async function bundleWriter(sources: readonly Source[]): Promise<FormatId | null> {
  const info = sources.find((one) => /\.textbundle\/info\.json$/i.test(one.path))
  if (!info) return null
  const said = (await info.text()).toLowerCase()
  if (said.includes('shinyfrog')) return 'bear'
  if (said.includes('lukilabs')) return 'craft'
  return 'markdown'
}
async function anySays(sources: readonly Source[], where: RegExp, what: (text: string) => boolean): Promise<boolean> {
  for (const one of sources.filter(({ path }) => where.test(path)).slice(0, PEEK))
    if (what(await one.text())) return true
  return false
}
async function jsonKind(sources: readonly Source[]): Promise<FormatId | null> {
  for (const one of sources.filter(({ path }) => /\.json$/i.test(path)).slice(0, PEEK)) {
    const said = parsed(await one.text())
    const page = asRecord(Array.isArray(said) ? said.find(isRecord) : null)
    if ('title' in page && 'children' in page) return 'roam'
    const note = asRecord(said)
    if (['textContent', 'listContent', 'isTrashed', 'isArchived'].some((key) => key in note)) return 'keep'
  }
  return null
}
async function looksLikeJournal(sources: readonly Source[]): Promise<boolean> {
  const entries = sources.filter((one) => ENTRY.test(one.path)).slice(0, PEEK)
  if (await anySays(entries, ENTRY, (text) => /class="pageHeader"/i.test(text.slice(0, 8000)))) return true
  const dated = entries.length > 0 && entries.every((one) => /^\d{4}-\d{2}-\d{2}/.test(nameOf(one.path)))
  return dated && sources.some((one) => /(^|\/)resources\//i.test(one.path))
}
async function looksLikeTodoist(sources: readonly Source[]): Promise<boolean> {
  const { isTodoistCsv } = await import('./todoist')
  return anySays(sources, /\.csv$/i, isTodoistCsv)
}
export const NOTHING = 'Nothing in there can be read as notes.'
export async function recognised(sources: readonly Source[]): Promise<FormatId> {
  const format = await detect(sources)
  if (format && sources.some((one) => !isHousekeeping(one.path) && !isHidden(one.path))) return format
  const lost = format ? (await readAs(format, sources)).lost : []
  throw new Error([NOTHING, ...lost].join(' '))
}
export interface ReadOptions {
  rows?: Rows
}
interface Importer {
  reads?: RegExp
  read: (sources: readonly Source[], options: ReadOptions & { links?: LinkFormat }) => Promise<ImportPlan>
}
const plain = (format: FormatId, asTheyAre = false): Importer => ({
  read: async (sources, { links }) => (await import('./plain')).readPlain(sources, { format, asTheyAre, links }),
})
const IMPORTERS: Readonly<Record<FormatId, Importer>> = {
  notion: { read: async (sources) => (await import('./notion')).readNotion(sources) },
  evernote: { reads: /\.enex$/i, read: async (sources) => (await import('./evernote')).readEvernote(sources) },
  keep: { read: async (sources) => (await import('./keep')).readKeep(sources) },
  bear: { read: async (sources) => (await import('./bear')).readBear(sources) },
  logseq: { read: async (sources) => (await import('./logseq')).readLogseq(sources) },
  roam: { reads: /\.json$/i, read: async (sources) => (await import('./roam')).readRoam(sources) },
  table: {
    reads: /\.(csv|tsv)$/i,
    read: async (sources, { rows }) => (await import('./table')).readTable(sources, rows),
  },
  tomboy: { reads: /\.note$/i, read: async (sources) => (await import('./tomboy')).readTomboy(sources) },
  journal: { read: async (sources) => (await import('./journal')).readJournal(sources) },
  todoist: { reads: /\.csv$/i, read: async (sources) => (await import('./todoist')).readTodoistFiles(sources) },
  'pdf-pages': { read: async (sources) => (await import('./pdf-pages')).readPdfPages(sources) },
  obsidian: plain('obsidian', true),
  craft: plain('craft'),
  onenote: plain('onenote'),
  'apple-notes': plain('apple-notes'),
  markdown: plain('markdown'),
  pandoc: { read: () => Promise.resolve({ format: 'pandoc', files: [], lost: [] }) },
}
export const readers = () =>
  Promise.all([
    import('./bear'),
    import('./evernote'),
    import('./journal'),
    import('./keep'),
    import('./logseq'),
    import('./notion'),
    import('./pdf-pages'),
    import('./plain'),
    import('./roam'),
    import('./table'),
    import('./todoist'),
    import('./tomboy'),
    import('jszip'),
  ])
export async function readAs(
  format: FormatId,
  given: readonly Source[],
  options: ReadOptions = {},
): Promise<ImportPlan> {
  const vault = format === 'obsidian'
  const own = await ownSources(format, vault ? atVaultTop(given) : given)
  const { reads, read } = IMPORTERS[format]
  const its = (one: Source) => reads?.test(one.path) ?? true
  const plan = await read(own.filter(its), vault ? { links: await obsidianLinks(given) } : options)
  const left = own.filter((one) => !its(one) && !isHidden(one.path)).map((one) => one.path)
  return {
    ...plan,
    lost: vault ? [...plan.lost, ...lostInVault(given)] : plan.lost,
    skipped: [...(plan.skipped ?? []), ...left],
  }
}
