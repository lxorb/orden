import type { FormatId, ImportPlan } from './plan'
import type { Source } from './sources'
import { isHousekeeping } from '@orden/markdown/housekeeping'
import { isNoteFile } from './folder'
import { hasNotionId, isHidden, looksLikePapers } from './names'
import { atVaultTop, lostInVault } from './obsidian'
import { ownSources } from './own'
import type { Rows } from './table'

const PEEK = 20
const CLOSED_TAG = /(^|[\s(])#[^\s#`[\]\n](?:[^#`[\]\n]{0,58}[^\s#`[\]\n])?#(?![\w#])/m
const VAULT = /^([^/]+\/)?\.obsidian\//
const ENTRY = /(^|\/)entries\/[^/]+\.html?$/i
const APPLE_HTML = /Cocoa HTML Writer|Apple-converted-space|-apple-system-font/i
const PANDOC = /\.(docx|odt|rtf|epub|rst|textile|tex|opml|org|docbook|fb2)$/i
export async function detect(given: readonly Source[]): Promise<FormatId | null> {
  if (given.some((one) => VAULT.test(one.path))) return 'obsidian'
  const sources = given.filter((one) => !isHousekeeping(one.path))
  if (!sources.length) return null
  const paths = sources.map((one) => one.path)
  const has = (pattern: RegExp) => paths.some((one) => pattern.test(one))
  const otherNotes = has(/\.(md|markdown|txt|html?)$/i)
  if (!otherNotes && has(/\.enex$/i)) return 'evernote'
  if (!otherNotes && (await looksLikeTomboy(sources))) return 'tomboy'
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
  const html = paths.filter((one) => /\.html?$/i.test(one))
  const csv = paths.filter((one) => /\.(csv|tsv)$/i.test(one))
  if (csv.length && (await looksLikeTodoist(sources))) return 'todoist'
  if (csv.length && !markdown.length && !html.length) return 'table'
  if (html.length && (await looksLikeOneNote(sources))) return 'onenote'
  if (html.length && (await looksLikeApple(sources))) return 'apple-notes'
  if (markdown.length) return (await looksLikeBear(sources)) ? 'bear' : 'markdown'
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
  const named = (path: string) => hasNotionId((path.split('/').pop() ?? path).replace(/_all(\.csv)$/i, '$1'))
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
async function jsonKind(sources: readonly Source[]): Promise<FormatId | null> {
  const jsons = sources.filter((one) => /\.json$/i.test(one.path)).slice(0, PEEK)
  for (const one of jsons) {
    let said: unknown
    try {
      said = JSON.parse(await one.text())
    } catch {
      continue
    }
    if (Array.isArray(said)) {
      const pages: unknown[] = said
      const page = pages.find((entry) => !!entry && typeof entry === 'object')
      if (page && 'title' in page && 'children' in page) return 'roam'
      continue
    }
    if (said && typeof said === 'object') {
      const note = said as Record<string, unknown>
      const keep = 'textContent' in note || 'listContent' in note || 'isTrashed' in note || 'isArchived' in note
      if (keep) return 'keep'
    }
  }
  return null
}
async function looksLikeBear(sources: readonly Source[]): Promise<boolean> {
  const notes = sources.filter((one) => /\.(md|markdown)$/i.test(one.path)).slice(0, PEEK)
  for (const note of notes) {
    if (CLOSED_TAG.test(await note.text())) return true
  }
  return false
}
async function looksLikeJournal(sources: readonly Source[]): Promise<boolean> {
  const entries = sources.filter((one) => ENTRY.test(one.path)).slice(0, PEEK)
  if (!entries.length) return false
  for (const entry of entries) {
    if (/class="pageHeader"/i.test((await entry.text()).slice(0, 8000))) return true
  }
  const dated = entries.every((one) => /^\d{4}-\d{2}-\d{2}/.test(one.path.split('/').pop() ?? ''))
  return dated && sources.some((one) => /(^|\/)resources\//i.test(one.path))
}
async function looksLikeTomboy(sources: readonly Source[]): Promise<boolean> {
  const notes = sources.filter((one) => /\.note$/i.test(one.path)).slice(0, PEEK)
  for (const note of notes) {
    if (/<note-content[\s>/]/.test((await note.text()).slice(0, 8000))) return true
  }
  return false
}
async function looksLikeApple(sources: readonly Source[]): Promise<boolean> {
  const pages = sources.filter((one) => /\.html?$/i.test(one.path)).slice(0, PEEK)
  for (const page of pages) {
    if (APPLE_HTML.test((await page.text()).slice(0, 4000))) return true
  }
  return false
}
async function looksLikeTodoist(sources: readonly Source[]): Promise<boolean> {
  const { isTodoistCsv } = await import('./todoist')
  const tables = sources.filter((one) => /\.csv$/i.test(one.path)).slice(0, PEEK)
  for (const table of tables) if (isTodoistCsv(await table.text())) return true
  return false
}
async function looksLikeOneNote(sources: readonly Source[]): Promise<boolean> {
  const pages = sources.filter((one) => /\.html?$/i.test(one.path)).slice(0, PEEK)
  for (const page of pages) {
    if (/content="Microsoft OneNote/i.test((await page.text()).slice(0, 4000))) return true
  }
  return false
}
export interface ReadOptions {
  rows?: Rows
}
interface Importer {
  reads?: RegExp
  read: (sources: readonly Source[], options: ReadOptions) => Promise<ImportPlan>
}
const plain = (format: FormatId, asTheyAre = false): Importer => ({
  read: async (sources) => (await import('./plain')).readPlain(sources, { format, asTheyAre }),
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
export async function readAs(
  format: FormatId,
  given: readonly Source[],
  options: ReadOptions = {},
): Promise<ImportPlan> {
  const vault = format === 'obsidian'
  const own = await ownSources(format, vault ? atVaultTop(given) : given)
  const { reads, read } = IMPORTERS[format]
  const its = (one: Source) => reads?.test(one.path) ?? true
  const plan = await read(own.filter(its), options)
  const left = own.filter((one) => !its(one) && !isHidden(one.path)).map((one) => one.path)
  return {
    ...plan,
    lost: vault ? [...plan.lost, ...lostInVault(given)] : plan.lost,
    skipped: [...(plan.skipped ?? []), ...left],
  }
}
