import { wikilinkCannotName } from '@orden/markdown/links'
import { asRecord, folderOf, isRecord, nameOf, relativePath } from '../../platform/src/api'
import { convertTags, outsideCode } from './convert'
import { archivedLine, binnedLine, lostLine } from './counted'
import { dayOf, type Meta } from './meta'
import { joined } from './names'
import { readPlain } from './plain'
import type { ImportPlan } from './plan'
import { parsedJson, text } from './said'
import type { Source } from './sources'
import { linkPath } from './words'

const BUNDLE = /^(.*?\.textbundle)(?:\/|$)/i
const NOTE = /\.(textbundle|md|markdown|txt)$/i
interface Info {
  id: string | null
  meta: Meta
  state: 'trashed' | 'locked' | 'archived' | null
}
export async function readBear(sources: readonly Source[]): Promise<ImportPlan> {
  const unwrapped = withoutBackupFolder(sources)
  const infos = await bundleInfos(unwrapped)
  const count = (state: Info['state']) => [...infos.values()].filter((one) => one.state === state).length
  const archived = (path: string) => infoOf(infos, path)?.state === 'archived'
  const placed = unwrapped.map((one) => (archived(one.path) ? { ...one, path: joined('Archive', one.path) } : one))
  const moved = new Map([...infos].map(([path, info]) => [archived(path) ? joined('Archive', path) : path, info]))
  const notes = noteIndex(placed, moved)
  const plan = await readPlain(placed, {
    format: 'bear',
    skip: (path) => {
      const state = infoOf(moved, path)?.state
      return (
        state === 'trashed' || state === 'locked' || (moved.size > 0 && /^(?:tags|backup)\.json$/i.test(nameOf(path)))
      )
    },
    words: (words, source) => bearWords(words, source.path, notes),
    meta: (source) => infoOf(moved, source.path)?.meta,
  })
  plan.lost.push(
    ...binnedLine(count('trashed')),
    ...lostLine(count('locked'), 'note is', 'notes are', ' behind a password, which nothing but Bear can open'),
    ...archivedLine(count('archived')),
  )
  return plan
}
const UNDERLINE = /(?<![~\\\w/])~([^~\s\\](?:[^~\n]*[^~\s\\])?)~(?![~\w/])/g
const COLONS = /(?<![\w:])::([^\s:](?:[^:\n]*[^\s:])?)::(?![\w:])/g
const NOTE_LINK = /\]\((bear:\/\/x-callback-url\/open-note\?[^)\s]*)\)/g
const WIKILINK = /(?<!\\)(!?)\[\[([^\]\n|#]+)((?:\|[^\]\n]*)?)\]\]/g
const UNLINKABLE_NAME = /(?<!\\)!?\[\[([^\]\n|]*[#^[][^\]\n|]*)((?:\|[^\]\n]*)?)\]\]/g
export function bearWords(words: string, from = '', notes: NoteIndex = noteIndex([], new Map())): string {
  const linkTo = (to: string) => `](${linkPath(relativePath(folderOf(from), to))})`
  return outsideCode(convertTags(words).text, (plain) =>
    plain
      .replace(UNDERLINE, '<u>$1</u>')
      .replace(COLONS, '==$1==')
      .replace(UNLINKABLE_NAME, (whole, target: string, shown: string) => {
        const to = notes.named(target)
        return to ? `[${(shown.slice(1) || target).replace(/[[\]\\]/g, (one) => `\\${one}`)}${linkTo(to)}` : whole
      })
      .replace(WIKILINK, (whole, bang: string, target: string, shown: string) => {
        const heading = notes.heading(target)
        return heading === null ? whole : `${bang}[[${heading}${shown}]]`
      })
      .replace(NOTE_LINK, (whole, address: string) => {
        const to = notes.find(address)
        return to ? linkTo(to) : whole
      }),
  )
}
interface NoteIndex {
  find(address: string): string | null
  heading(target: string): string | null
  named(target: string): string | null
}
function noteIndex(sources: readonly Source[], infos: ReadonlyMap<string, Info>): NoteIndex {
  const byId = new Map<string, string>()
  const byTitle = new Map<string, string>()
  const notes: string[] = []
  for (const { path } of sources) {
    if (!/\.(md|markdown|txt)$/i.test(path)) continue
    const id = infoOf(infos, path)?.id
    if (id) byId.set(id.toUpperCase(), path)
    const note = (BUNDLE.exec(path)?.[1] ?? path).replace(NOTE, '').toLowerCase()
    if (!byTitle.has(nameOf(note))) byTitle.set(nameOf(note), path)
    notes.push(note)
  }
  return {
    find(address) {
      const params = new URL(address).searchParams
      const id = params.get('id')
      if (id) return byId.get(id.toUpperCase()) ?? null
      return byTitle.get(params.get('title')?.toLowerCase() ?? '') ?? null
    },
    named: (target) => (wikilinkCannotName(target) ? (byTitle.get(target.trim().toLowerCase()) ?? null) : null),
    heading(target) {
      const slash = target.indexOf('/')
      const wanted = target.trim().toLowerCase()
      if (slash <= 0 || notes.some((one) => one === wanted || one.endsWith(`/${wanted}`))) return null
      const note = target.slice(0, slash).trim()
      return byTitle.has(note.toLowerCase()) ? `${note}#${target.slice(slash + 1).trim()}` : null
    },
  }
}
function withoutBackupFolder(sources: readonly Source[]): readonly Source[] {
  const top = `${sources[0]?.path.split('/')[0] ?? ''}/`
  if (!/\.bear2bk\/$/i.test(top) || !sources.every((one) => one.path.startsWith(top))) return sources
  return sources.map((one) => ({ ...one, path: one.path.slice(top.length) }))
}
async function bundleInfos(sources: readonly Source[]): Promise<Map<string, Info>> {
  const infos = new Map<string, Info>()
  for (const source of sources) {
    const bundle = /^(.*\.textbundle)\/info\.json$/i.exec(source.path)?.[1]
    if (bundle === undefined) continue
    const bear = asRecord(parsedJson(await source.text()))['net.shinyfrog.bear']
    if (!isRecord(bear)) continue
    infos.set(bundle, {
      id: text(bear.uniqueIdentifier),
      meta: { date: dayOf(bear.creationDate), updated: dayOf(bear.modificationDate) },
      state: flag(bear.trashed) ? 'trashed' : flag(bear.encrypted) ? 'locked' : flag(bear.archived) ? 'archived' : null,
    })
  }
  return infos
}
const infoOf = (infos: ReadonlyMap<string, Info>, path: string): Info | undefined =>
  infos.get(BUNDLE.exec(path)?.[1] ?? '')
const flag = (value: unknown): boolean => value === 1 || value === true || value === '1'
