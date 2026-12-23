import {
  type FileDrawing,
  type NoteIndex,
  type NoteRef,
  resolveFile,
  resolveNote,
  resolveRelative,
  type SpaceBlock,
  type SpaceTag,
} from '@orden/editor'
import type { EmbeddedNote } from '@orden/markdown'
import { oneEdit } from '@orden/markdown/edits'
import {
  blockIdOf,
  blockIds,
  decodeTarget,
  foldName,
  type FoundLink,
  freeBlockId,
  isCanvasTarget,
  isChatTarget,
  isPagesTarget,
  isTabFile,
  isTermTarget,
  isWebTarget,
  type LinkKind,
  paperOf,
  withoutBlockIds,
  withoutCode,
} from '@orden/markdown/links'
import { buildGraph, type NoteGraph } from '../../graph/src/api'
import {
  shownName,
  folderOf,
  insideSpace,
  isHiddenPath,
  isMarkdownPath,
  nameOf,
  noteName,
  pathKey,
  pathKeyAs,
  relativePath,
  samePath,
  within,
  invoke,
  isVault,
  onDisk,
  coveredBy,
  keepVersion,
  oneWriteAt,
  readText,
  look,
  keptShaped,
  type Turn,
  writeInTurn,
  mark,
  staysInItsSpace,
  isNative,
} from '../../platform/src/api'
import { startup } from '../../launch/src/api'
import type { Hit } from '@orden/scan/search/match'
import { parseQuery } from '@orden/scan/search/query'
import { type ScannedNote, scanNote, scanShortcut, type SpaceLinks } from '@orden/scan/note'
import { elsewhere } from './marks-elsewhere.svelte'
import { absurd, type OpenNote, type Read, type SyncFileOp, unawaited, workspaceNotes } from '@orden/contracts'
import { services } from './services'
import { pressQueryRow, queryRowsHtml } from './query-door'

export interface Reference {
  path: string
  name: string
  line: number
  text: string
}
export interface Outgoing extends Reference {
  target: string
  to: string | null
}
const MOST_MENTIONS = 200
const NOTHING: ReadonlySet<string> = new Set()
const CACHED = 24
const OWN = /\.(md|markdown|mdown|mkd|url|webloc)$/i
export const readsWords = (path: string): boolean =>
  isMarkdownPath(path) || isCanvasTarget(path) || isPagesTarget(path) || isWebTarget(path)
export function comparable(path: string): string {
  return foldName(path.replace(/\\/g, '/').replace(OWN, ''))
}
export function namesOf(note: { path: string; aliases: readonly string[] }): ReadonlySet<string> {
  const folded = note.aliases.map((alias) => comparable(alias.trim())).filter(Boolean)
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the call
  return new Set([comparable(nameOf(note.path)), ...folded])
}
interface Held {
  notes: ScannedNote[]
  files: readonly string[]
}
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- listeners, never rendered
export const hearing = new Set<(path: string, content: string, arrived: boolean) => void>()
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- listeners, never rendered
const indexing = new Set<(root: string, scans: readonly ScannedNote[]) => void>()
export interface Rebasing {
  was: string
  now: string
  kept: string | null
  read: (source: string, link: { kind: LinkKind; target: string }) => string | null
}
export interface Retargeting {
  moved?: boolean
  only?: readonly string[]
  touched?: string[]
  wrote?: { path: string; before: string; after: string }[]
  part?: string
}
interface OtherSpace {
  refs: NoteRef[]
  files: readonly string[]
}
function asWritten<Link extends { kind: LinkKind; target: string }>(source: string | null, link: Link): Link {
  if (source === null || link.target.startsWith('/')) return link
  if (!isCanvasTarget(source) && !isPagesTarget(source)) return link
  return { ...link, target: `/${link.target}` }
}
function resolvedIn(index: NoteIndex, link: { kind: LinkKind; target: string }): string | null {
  if (!link.target) return null
  if (isTabFile(link.target)) return resolveFile(index, link.target, link.kind)
  const found = link.kind === 'markdown' ? resolveRelative(index, link.target) : resolveNote(index, link.target)
  return found?.path ?? null
}
export function stillReaches(
  source: string,
  link: { kind: LinkKind; target: string },
  there: string,
  folded: boolean,
): boolean {
  const spelled = (path: string) => {
    const plain = path.replace(/\\/g, '/').normalize('NFC')
    return folded ? foldName(plain) : plain
  }
  const ends = (path: string, written: string) => path === written || path.endsWith(`/${written}`)
  const at = spelled(there)
  if (link.kind === 'markdown') {
    const target = spelled(link.target)
    const parts = target.startsWith('/') ? [] : spelled(folderOf(source)).split('/').filter(Boolean)
    for (const part of target.split('/')) {
      if (part === '' || part === '.') continue
      if (part === '..' && !parts.pop()) return false
      if (part !== '..') parts.push(part)
    }
    return at === parts.join('/')
  }
  const written = spelled(link.target)
  if (written.startsWith('/')) {
    const whole = written.slice(1)
    return at === whole || shownName(at) === whole
  }
  return ends(at, written) || ends(shownName(at), written)
}
export function carried(was: string, now: string): (path: string) => string | null {
  const paper = isPagesTarget(was) && isPagesTarget(now) ? paperOf(was) : null
  return (path) => {
    if (path === was) return now
    if (path.startsWith(`${was}/`)) return `${now}${path.slice(was.length)}`
    return path === paper ? paperOf(now) : null
  }
}
function beforeMove(was: string, now: string, how: Retargeting) {
  const carry = how.moved ? carried(now, was) : () => null
  const path = (at: string) => carry(at) ?? at
  const note = (one: ScannedNote): ScannedNote => {
    const at = path(one.path)
    return at === one.path ? one : { ...one, path: at, name: noteName(at) }
  }
  return { path, note }
}
interface Stamp {
  size: number
  mtime: number
  ctime: number
  mark?: string
}
interface OnDisk {
  path: string
  stamp?: Stamp
}
const unchanged = (held: Stamp | null | undefined, now: Stamp): boolean => !!now.mark && held?.mark === now.mark
const keysInOrder = (_: string, value: unknown): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([one], [other]) => (one < other ? -1 : 1)))
    : value
const canonical = (value: unknown): string => JSON.stringify(value, keysInOrder)
const wordsOfNote = (one: ScannedNote): string => canonical({ ...one, stamp: null, front: null, tasks: null })
const sameNote = (held: ScannedNote | undefined, read: ScannedNote): boolean =>
  !!held && (!read.stamp || canonical(held.stamp) === canonical(read.stamp)) && wordsOfNote(held) === wordsOfNote(read)
const scanLinks = (root: string): Promise<SpaceLinks | null> =>
  invoke<SpaceLinks | undefined>('scan_links', { root }).then(
    (found) => (found ? { ...found, files: found.files.filter((one) => !isChatTarget(one)) } : null),
    () => null,
  )
export const BREATHE_EVERY = 500
interface FilesNamed {
  whole: ReadonlyMap<string, readonly string[]>
  last: ReadonlyMap<string, readonly string[]>
}
const byFiles = new WeakMap<readonly string[], FilesNamed>()
const byKey = new WeakMap<readonly string[], ReadonlyMap<string, readonly string[]>>()
function filesByKey(files: readonly string[]): ReadonlyMap<string, readonly string[]> {
  const known = byKey.get(files)
  if (known) return known
  const keyed = new Map<string, string[]>()
  const add = (map: Map<string, string[]>, key: string, path: string) => {
    const held = map.get(key)
    if (held) held.push(path)
    else map.set(key, [path])
  }
  for (const path of files) add(keyed, pathKeyAs(path, true), path)
  byKey.set(files, keyed)
  return keyed
}
function filesByName(files: readonly string[]): FilesNamed {
  const known = byFiles.get(files)
  if (known) return known
  const whole = new Map<string, string[]>()
  const last = new Map<string, string[]>()
  const add = (map: Map<string, string[]>, key: string, path: string) => {
    const held = map.get(key)
    if (held) held.push(path)
    else map.set(key, [path])
  }
  for (const path of files) {
    add(whole, foldName(path), path)
    add(last, foldName(nameOf(path)), path)
  }
  byFiles.set(files, { whole, last })
  return { whole, last }
}
function fileNamed(
  all: readonly string[],
  source: string | null,
  link: { kind: LinkKind; target: string },
): string | null {
  const named = filesByName(all)
  const slashed = link.target.replace(/\\/g, '/')
  const written = slashed.trim()
  const whole = (from: string) => {
    const parts = from.split('/').filter(Boolean)
    for (const part of slashed.split('/')) {
      if (part === '..') parts.pop()
      else if (!/^\.?$/.test(part)) parts.push(part)
    }
    return named.whole.get(foldName(parts.join('/')))
  }
  const last = named.last.get(foldName(written.split('/').pop() ?? ''))
  const files =
    link.kind !== 'markdown'
      ? last
      : (whole(slashed.startsWith('/') ? '' : folderOf(source ?? '')) ??
        (/^\.{0,2}\//.test(written) ? undefined : (whole('') ?? last)))
  if (!files) return null
  return resolveFile({ notes: [], files, path: source, read: nothing }, link.target, link.kind)
}
export const refOf = (note: ScannedNote): NoteRef => ({
  path: note.path,
  name: note.name,
  headings: note.headings,
  blocks: note.blocks,
  aliases: note.aliases,
})
const noAnswersYet = (_names: unknown, _files: unknown) => new Map<string, string | null>()
class Links {
  private notes = $state.raw<ScannedNote[]>([])
  private files = $state.raw<readonly string[]>([])
  private root: string | null = null
  private readonly vaults = new Map<string, { is: boolean }>()
  version = $state(0)
  scanning = $state(false)
  private read = new Map<string, string>()
  archivedIn: (root: string) => ReadonlySet<string> = () => NOTHING
  spaceOf: (path: string) => string | null = () => null
  lockedAt: (path: string) => boolean = () => false
  locksSeen: () => string = () => ''
  private others = new Map<string, OtherSpace | 'reading'>()
  private get archived(): ReadonlySet<string> {
    return this.root === null ? NOTHING : this.archivedIn(this.root)
  }
  private readonly refs = $derived.by((): NoteRef[] => {
    const archived = this.archived
    return this.notes.map((note) => ({
      path: note.path,
      name: note.name,
      headings: note.headings,
      blocks: note.blocks,
      aliases: note.aliases,
      ...(coveredBy(archived, note.path) === null ? {} : { archived: true }),
    }))
  })
  private readonly seen = $derived.by((): ScannedNote[] => {
    this.locksSeen()
    const root = this.root
    if (root === null) return this.notes
    return this.notes.map((note) =>
      this.lockedAt(insideSpace(root, note.path))
        ? { ...note, headings: [], blocks: [], aliases: [], tags: [], links: [] }
        : note,
    )
  })
  readonly spaceTags = $derived.by((): SpaceTag[] => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const counts = new Map<string, number>()
    const archived = this.archived
    for (const note of this.seen) {
      if (coveredBy(archived, note.path) !== null) continue
      const under: string[] = []
      for (const tag of note.tags) {
        const parts = tag.split('/').filter(Boolean)
        for (let depth = 1; depth <= parts.length; depth++) {
          const path = parts.slice(0, depth).join('/')
          if (!under.includes(path)) under.push(path)
        }
      }
      for (const path of under) counts.set(path, (counts.get(path) ?? 0) + 1)
    }
    return [...counts]
      .map(([tag, notes]) => ({ tag, notes }))
      .sort((one, other) => other.notes - one.notes || (one.tag < other.tag ? -1 : 1))
  })
  readonly graph = $derived.by((): NoteGraph => buildGraph(this.seen, (from, link) => this.resolveFrom(from, link)))
  readonly graphWithFiles = $derived.by((): NoteGraph =>
    buildGraph(this.seen, (from, link) => this.resolveFrom(from, link), { attachments: true }),
  )
  pictureOf(attachments: boolean): NoteGraph {
    return attachments ? this.graphWithFiles : this.graph
  }
  async build(root: string) {
    const mine = ++this.scans
    this.root = root
    elsewhere.clear()
    this.others.clear()
    this.scanning = true
    this.notes = []
    this.files = []
    this.away = []
    this.since = []
    this.changed()
    let landed: () => void = () => undefined
    this.landing = new Promise<void>((go) => (landed = go))
    await startup.turn('index')
    if (this.scans !== mine) {
      landed()
      return
    }
    mark('scan_links asked')
    unawaited(this.seeVault(root))
    const found = await scanLinks(root)
    mark('scan_links answered')
    if (this.scans !== mine) {
      landed()
      return
    }
    this.scanning = false
    const held = this.since.reduce<Held>((now, again) => again(now), {
      notes: found?.notes ?? [],
      files: found?.files ?? [],
    })
    this.away = [...this.away, ...(found?.away ?? []).filter((one) => !this.away.includes(one))]
    this.notes = held.notes.filter((note) => !this.leadsAway(note.path))
    this.files = held.files
    this.since = []
    this.changed()
    landed()
  }
  async seeVault(root: string): Promise<void> {
    const seen = { is: this.vaults.get(root)?.is ?? false }
    this.vaults.set(root, seen)
    const is = await isVault(root)
    if (this.vaults.get(root) !== seen || seen.is === is) return
    seen.is = is
    this.changed()
  }
  private dueReads(root: string | null): Pick<NoteIndex, 'dueReads'> {
    return root !== null && this.vaults.get(root)?.is ? { dueReads: 'deadline' } : {}
  }
  private landing: Promise<void> = Promise.resolve()
  private scans = 0
  private since: ((held: Held) => Held)[] = []
  private keyOf(path: string): string {
    return pathKey(path, this.root ?? undefined)
  }
  private once<T>(items: readonly T[], pathOf: (item: T) => string): readonly T[] {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- one pass's keys, thrown away after it
    const seen = new Set<string>()
    const kept = items.filter((item) => {
      const key = this.keyOf(pathOf(item))
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    return kept.length === items.length ? items : kept
  }
  private edit(change: (notes: readonly ScannedNote[]) => ScannedNote[]) {
    const unique = (notes: readonly ScannedNote[]) => [...this.once(change(notes), (note) => note.path)]
    if (this.scanning) this.since.push((held) => ({ ...held, notes: unique(held.notes) }))
    this.notes = unique(this.notes)
    this.changed()
  }
  private editFiles(change: (files: readonly string[]) => readonly string[]) {
    const unique = (files: readonly string[]) => this.once(change(files), (path) => path)
    if (this.scanning) this.since.push((held) => ({ ...held, files: unique(held.files) }))
    const files = unique(this.files)
    if (files === this.files) return
    this.files = files
    this.changed()
  }
  scanned(): Promise<void> {
    return this.scanning ? this.landing : Promise.resolve()
  }
  rootOf(): string | null {
    return this.root
  }
  private readonly icons = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const map = new Map<string, string>()
    for (const note of this.notes) {
      if (note.icon) map.set(note.path, note.icon)
    }
    return map
  })
  private readonly tints = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const map = new Map<string, string>()
    for (const note of this.notes) {
      if (note.icon && note.iconColor) map.set(note.path, note.iconColor)
    }
    return map
  })
  private readonly addresses = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const map = new Map<string, string>()
    for (const note of this.notes) {
      if (note.url) map.set(note.path, note.url)
    }
    return map
  })
  private readonly websites = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const map = new Map<string, { address: string | null; favicon: string | null }>()
    for (const note of this.notes) {
      if (note.favicon || note.address) {
        map.set(note.path, { address: note.address, favicon: note.favicon })
      }
    }
    return map
  })
  private readonly covers = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const map = new Map<string, string>()
    for (const note of this.notes) {
      if (note.cover) map.set(note.path, note.cover)
    }
    return map
  })
  private readonly bare = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const set = new Set<string>()
    for (const note of this.notes) {
      if (note.bare) set.add(note.path)
    }
    return set
  })
  saysNothing(path: string): boolean {
    const relative = this.relative(path) ?? path.replace(/\\/g, '/')
    return this.bare.has(relative)
  }
  iconOf(path: string): string | null {
    const relative = this.relative(path) ?? path.replace(/\\/g, '/')
    return this.icons.get(relative) ?? null
  }
  coverOf(path: string): string | null {
    const relative = this.relative(path) ?? path.replace(/\\/g, '/')
    return this.covers.get(relative) ?? null
  }
  tintOf(path: string): string | null {
    const relative = this.relative(path) ?? path.replace(/\\/g, '/')
    return this.tints.get(relative) ?? null
  }
  urlOf(path: string): string | null {
    const relative = this.relative(path) ?? path.replace(/\\/g, '/')
    return this.addresses.get(relative) ?? null
  }
  faviconOf(path: string): string | null {
    const relative = this.relative(path) ?? path.replace(/\\/g, '/')
    return this.websites.get(relative)?.favicon ?? null
  }
  shortcutOf(path: string): string | null {
    const relative = this.relative(path) ?? path.replace(/\\/g, '/')
    return this.websites.get(relative)?.address ?? null
  }
  get websitesHere(): ReadonlyMap<string, { address: string | null; favicon: string | null }> {
    return this.websites
  }
  get websiteNotes(): boolean {
    return this.addresses.size > 0
  }
  clear() {
    this.scans++
    this.root = null
    this.others.clear()
    this.scanning = false
    this.notes = []
    this.files = []
    this.since = []
    this.changed()
  }
  private changed() {
    this.read.clear()
    this.filesFound.clear()
    this.version++
  }
  noteSaved(path: string, content: string, arrived = false) {
    this.saved(path, content, arrived, false)
  }
  private saved(path: string, content: string, arrived: boolean, asked: boolean) {
    if (this === links) for (const hear of hearing) hear(path, content, arrived)
    const relative = this.relative(path)
    if (!relative) {
      this.otherSaved(path, content)
      elsewhere.saved(path, content)
      return
    }
    if (isHiddenPath(relative) || this.leadsAway(relative)) return
    if (asked || !isNative || this.notes.some((note) => note.path === relative)) {
      this.take(path, relative, content)
      return
    }
    const mine = this.scans
    void this.staysIn(path, relative).then((stays) => {
      if (stays && this.scans === mine) this.take(path, relative, content)
    })
  }
  private async staysIn(path: string, relative: string): Promise<boolean> {
    const mine = this.scans
    if (await staysInItsSpace(path)) return true
    if (this.scans === mine && !this.leadsAway(relative)) {
      this.noteGone(path)
      this.away = [...this.away, relative]
    }
    return false
  }
  private take(path: string, relative: string, content: string) {
    if (!isMarkdownPath(relative)) this.fileAdded(relative)
    if (isChatTarget(relative) || isTermTarget(relative)) {
      elsewhere.saved(path, content)
      return
    }
    if (isCanvasTarget(relative) || isPagesTarget(relative)) {
      this.putCanvas(relative, content)
      return
    }
    if (isWebTarget(relative)) {
      this.put(scanShortcut(relative, content))
      return
    }
    if (!isMarkdownPath(relative)) return
    this.put(scanNote(relative, content))
    this.read.set(relative, content)
  }
  hearSaves(hear: (path: string, content: string, arrived: boolean) => void): () => void {
    hearing.add(hear)
    return () => hearing.delete(hear)
  }
  indexed(root: string, scans: readonly ScannedNote[]) {
    if (!scans.length) return
    if (this === links) for (const hear of indexing) hear(root, scans)
    if (this.root !== null && samePath(root, this.root)) {
      this.fileAdded(...scans.map((one) => one.path).filter((path) => !isMarkdownPath(path)))
      this.put(...scans)
    } else if (this.others.delete(root)) this.changed()
  }
  hearIndexed(hear: (root: string, scans: readonly ScannedNote[]) => void): () => void {
    indexing.add(hear)
    return () => indexing.delete(hear)
  }
  held(): readonly ScannedNote[] {
    return this.notes
  }
  basesIn(root: string): string[] {
    if (this.root === null || !samePath(this.root, root)) return []
    return this.notes.filter((note) => note.bases === true).map((note) => insideSpace(root, note.path))
  }
  canvasRead(path: string, content: string) {
    const relative = this.relative(path)
    if (!relative || isHiddenPath(relative) || !(isCanvasTarget(relative) || isPagesTarget(relative))) return
    this.putCanvas(relative, content)
  }
  private putCanvas(relative: string, content: string) {
    const mine = this.scans
    void import('@orden/scan/canvas').then(({ scanCanvas }) => {
      if (this.scans !== mine) return
      const read = scanCanvas(relative, content)
      const held = this.notes.find((note) => note.path === relative)
      if (!held || JSON.stringify(held) !== JSON.stringify(read)) this.put(read)
    })
  }
  private put(...scanned: ScannedNote[]) {
    this.edit((notes) => [
      ...new Map([...notes, ...scanned].map((note) => [this.keyOf(note.path), note] as const)).values(),
    ])
  }
  noteGone(path: string) {
    const relative = this.relative(path)
    if (!relative) return
    const covered = carried(relative, relative)
    const inside = (one: string) => covered(one) !== null
    const gone = (notes: readonly ScannedNote[]) => notes.filter((note) => !inside(note.path))
    this.away = this.away.filter((one) => !inside(one))
    this.editFiles((files) => (files.some(inside) ? files.filter((one) => !inside(one)) : files))
    if (!this.scanning && gone(this.notes).length === this.notes.length) return
    this.edit(gone)
  }
  async cameBack(path: string, folder: boolean) {
    const relative = this.relative(path)
    if (!relative || isHiddenPath(relative)) return
    const mine = this.scans
    if (!folder) {
      if (!(await this.staysIn(path, relative))) return
      if (!readsWords(relative)) {
        this.fileAdded(relative)
        return
      }
      const content = await readText(path)
      if (content !== null && this.scans === mine) this.saved(path, content, false, true)
      if (isPagesTarget(relative) && (await onDisk(paperOf(path))) && this.scans === mine) {
        this.fileAdded(paperOf(relative))
      }
      return
    }
    const found = await scanLinks(path)
    if (!found || this.scans !== mine) return
    const within = (one: string) => `${relative}/${one}`
    this.away = [...this.away, ...(found.away ?? []).map(within)]
    this.fileAdded(...found.files.map(within))
    this.put(...found.notes.map((note) => ({ ...note, path: within(note.path) })))
  }
  notesMoved(from: string, to: string) {
    const was = this.relative(from)
    const now = this.relative(to)
    if (!was || !now) return
    if (isHiddenPath(now)) {
      this.noteGone(from)
      return
    }
    const carry = carried(was, now)
    const moved = (path: string) => carry(path) ?? path
    this.away = this.away.map(moved)
    this.editFiles((files) => (files.some((path) => moved(path) !== path) ? files.map(moved).sort() : files))
    this.edit((notes) => {
      const staying = new Set(
        notes.filter((note) => moved(note.path) === note.path).map((note) => this.keyOf(note.path)),
      )
      return notes.flatMap((note) => {
        const path = moved(note.path)
        if (path === note.path) return [note]
        return staying.has(this.keyOf(path)) ? [] : [{ ...note, path, name: noteName(path) }]
      })
    })
  }
  private crossed(from: string, to: string): boolean {
    return (this.relative(from) === null) !== (this.relative(to) === null)
  }
  private cameOut(from: string, to: string): boolean {
    const was = this.relative(from)
    const now = this.relative(to)
    return !!was && !!now && isHiddenPath(was) && !isHiddenPath(now)
  }
  private away: readonly string[] = []
  private leadsAway(relative: string): boolean {
    return this.away.some((one) => relative === one || relative.startsWith(`${one}/`))
  }
  private relative(path: string): string | null {
    const root = this.root
    return root ? within(root, path) : null
  }
  follow(op: SyncFileOp): Promise<void> | undefined {
    elsewhere.forget(op.op === 'moved' ? op.from : op.path)
    if (op.op === 'moved') elsewhere.forget(op.to)
    const other = this.otherHolding(op.op === 'moved' ? op.from : op.path)
    if (other !== null && this.others.delete(other)) this.changed()
    const into = op.op === 'moved' ? this.otherHolding(op.to) : null
    if (into !== null && this.others.delete(into)) this.changed()
    if (op.kind === 'space') return undefined
    if (op.op === 'moved' && this.crossed(op.from, op.to)) {
      if (this.relative(op.to) !== null) return this.cameBack(op.to, op.kind === 'folder')
      this.noteGone(op.from)
      return undefined
    }
    if (op.op === 'moved' && this.cameOut(op.from, op.to)) {
      return this.cameBack(op.to, op.kind === 'folder')
    }
    if (op.op === 'moved' && op.kind === 'file' && heldAs(op.from) !== heldAs(op.to)) {
      this.noteGone(op.from)
      return this.cameBack(op.to, false)
    }
    if (op.op === 'moved') this.notesMoved(op.from, op.to)
    else if (op.op === 'removed') this.noteGone(op.path)
    else return this.cameBack(op.path, op.kind === 'folder')
    return undefined
  }
  index(openPath: string | null, stranger: boolean | 'vault' = false): NoteIndex {
    const other = openPath === null ? null : this.otherHolding(openPath)
    if (openPath !== null && other !== null) return this.otherIndex(other, openPath)
    const path = openPath === null ? null : this.relative(openPath)
    const locks = this.locksSeen()
    if (this.handedAt !== this.version || this.handedArchived !== this.archived || this.handedLocks !== locks) {
      if (this.handedLocks !== locks) this.read.clear()
      this.handedAt = this.version
      this.handedArchived = this.archived
      this.handedLocks = locks
      this.handed.clear()
    }
    const key = stranger ? `stranger\n${stranger}` : (path ?? '')
    const known = this.handed.get(key)
    if (known) return known
    const made: NoteIndex = {
      notes: this.offered(this.refs, this.root, locks),
      files: this.files,
      path,
      read: (wanted) => this.readNote(wanted),
      locked: (wanted) => !!this.root && this.lockedAt(insideSpace(this.root, wanted)),
      ...(stranger ? stranger === 'vault' && { dueReads: 'deadline' } : this.dueReads(this.root)),
      tags: this.spaceTags,
      searchBlocks: (text, most) => this.searchBlocks(text, most),
      query: (code) => queryRowsHtml(code, 'Nothing found'),
      pressRow: pressQueryRow,
      render: (source, from) => this.shownHtml(source, from),
      drawFile: (card, file) => this.drawnFile(card, file),
      mountBase: (host, ask) => this.mountedBase(host, ask, path, !!stranger),
    }
    this.handed.set(key, made)
    return made
  }
  private offeredHeld = new WeakMap<NoteRef[], { locks: string; offered: NoteRef[] }>()
  private offered(refs: NoteRef[], root: string | null, locks: string): NoteRef[] {
    const held = this.offeredHeld.get(refs)
    if (held?.locks === locks) return held.offered
    const shut = (ref: NoteRef) => root !== null && this.lockedAt(insideSpace(root, ref.path))
    const offered = refs.some(shut)
      ? refs.map((ref) => (shut(ref) ? { ...ref, headings: [], blocks: [], aliases: [] } : ref))
      : refs
    this.offeredHeld.set(refs, { locks, offered })
    return offered
  }
  private otherHolding(path: string): string | null {
    if (this.relative(path) !== null) return null
    const root = this.spaceOf(path)
    if (root === null || within(root, path) === null) return null
    return this.root !== null && samePath(root, this.root) ? null : root
  }
  private otherIndex(root: string, openPath: string): NoteIndex {
    const locks = this.locksSeen()
    if (this.handedAt !== this.version || this.handedLocks !== locks) {
      if (this.handedLocks !== locks) this.read.clear()
      this.handedAt = this.version
      this.handedLocks = locks
      this.handed.clear()
    }
    const path = within(root, openPath)
    const key = `${root}\n${path ?? ''}`
    const known = this.handed.get(key)
    if (known) return known
    const held = this.others.get(root)
    if (held === undefined) void this.readOther(root)
    const space = typeof held === 'object' ? held : { refs: [], files: [] }
    const made: NoteIndex = {
      notes: this.offered(space.refs, root, locks),
      files: space.files,
      path,
      ...this.dueReads(root),
      locked: (wanted) => this.lockedAt(insideSpace(root, wanted)),
      read: (wanted) =>
        this.lockedAt(insideSpace(root, wanted)) ? Promise.resolve(null) : readText(insideSpace(root, wanted)),
      searchBlocks: (text, most) => this.searchBlocks(text, most, root),
      render: (source, from) => this.shownHtml(source, from, root),
    }
    this.handed.set(key, made)
    return made
  }
  private readingOther = new Map<string, Promise<void>>()
  private readOther(root: string): Promise<void> {
    this.others.set(root, 'reading')
    unawaited(this.seeVault(root))
    const reading: Promise<void> = scanLinks(root)
      .then((found) => {
        if (this.readingOther.get(root) !== reading || this.others.get(root) !== 'reading') return
        this.others.set(root, {
          refs: (found?.notes ?? []).map(refOf),
          files: found?.files ?? [],
        })
        this.changed()
      })
      .finally(() => {
        if (this.readingOther.get(root) === reading) this.readingOther.delete(root)
      })
    this.readingOther.set(root, reading)
    return reading
  }
  private otherSaved(path: string, content: string) {
    const root = this.otherHolding(path)
    const space = root === null ? undefined : this.others.get(root)
    const relative = root === null ? null : within(root, path)
    if (root === null || typeof space !== 'object' || !relative || isHiddenPath(relative) || !isMarkdownPath(relative))
      return
    const ref = refOf(scanNote(relative, content))
    const rest = space.refs.filter((one) => !samePath(one.path, relative))
    this.others.set(root, { ...space, refs: [...rest, ref] })
    this.changed()
  }
  private mountedBase(
    host: HTMLElement,
    ask: { code: string } | { target: string; view: string | null },
    path: string | null,
    stranger: boolean,
  ): () => void {
    const root = this.root
    const from = path === null || root === null ? null : insideSpace(root, path)
    let stop: (() => void) | null = null
    let stopped = false
    void services()
      .bases()
      .then((mountBase) => {
        if (!stopped) stop = mountBase(host, ask, from, stranger)
      })
    return () => {
      stopped = true
      stop?.()
    }
  }
  private drawnFile(card: HTMLElement, file: FileDrawing): () => void {
    const root = this.root
    if (root === null) return () => undefined
    let stop: (() => void) | null = null
    let stopped = false
    void services()
      .files()
      .then((drawFile) => {
        if (!stopped) stop = drawFile(card, { ...file, root })
      })
    return () => {
      stopped = true
      stop?.()
    }
  }
  private shownHtml(source: string, from: string | null, root = this.root): Promise<string> {
    return services().html(source, from === null || root === null ? null : insideSpace(root, from))
  }
  private readonly handed = new Map<string, NoteIndex>()
  private handedAt = -1
  private handedArchived: ReadonlySet<string> = NOTHING
  private handedLocks = ''
  private async readNote(relative: string): Promise<string | null> {
    const root = this.root
    if (!root || this.lockedAt(insideSpace(root, relative))) return null
    const held = this.read.get(relative)
    if (held !== undefined) return held
    const text = await readText(insideSpace(root, relative))
    if (text === null) return null
    if (this.read.size >= CACHED) {
      const oldest = this.read.keys().next().value
      if (oldest !== undefined) this.read.delete(oldest)
    }
    this.read.set(relative, text)
    return text
  }
  private readonly byName = $derived.by(() => {
    this.namesBuilt++
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const map = new Map<string, NoteRef[]>()
    for (const ref of this.refs) {
      for (const key of namesOf(ref)) {
        const held = map.get(key)
        if (held) held.push(ref)
        else map.set(key, [ref])
      }
    }
    return map
  })
  private readonly resolved = $derived(noAnswersYet(this.byName, this.files))
  private readonly notesByPath = $derived.by(() => new Map(this.notes.map((one) => [one.path, one])))
  async rebased(text: string, from: string, to: string, along?: string): Promise<string | null> {
    const was = this.otherHolding(from) === null ? this.relative(from) : null
    const now = this.otherHolding(to) === null ? this.relative(to) : null
    if (!was || !now || folderOf(was) === folderOf(now)) return null
    const kept = along === undefined ? null : this.relative(along)
    const read = (source: string, link: { kind: LinkKind; target: string }) =>
      this.resolveFrom(source, link, false) ?? fileNamed(this.files, source, link)
    return (await import('./rebased')).rebased(text, { was, now, kept, read })
  }
  async leaving(text: string, from: string, to: string, along?: string) {
    return (await import('./leaving')).leaving(this, text, from, to, along)
  }
  reachedOf(from: string | null, link: { kind: LinkKind; target: string }): string | null {
    const other = from === null ? null : this.otherHolding(from)
    if (from !== null && other !== null) return this.otherReached(other, from, link)
    return this.reachedFrom(from === null ? null : this.relative(from), link)
  }
  private reachedFrom(source: string | null, link: { kind: LinkKind; target: string }): string | null {
    return this.resolveFrom(source, link) ?? fileNamed(this.files, source ?? '', link)
  }
  targetOf(from: string | null, link: { kind: LinkKind; target: string }): string | null {
    const other = from === null ? null : this.otherHolding(from)
    if (from !== null && other !== null) return this.otherTarget(other, from, link)
    return this.resolveFrom(from === null ? null : this.relative(from), link)
  }
  async targetWhenRead(from: string | null, link: { kind: LinkKind; target: string }): Promise<string | null> {
    const other = from === null ? null : this.otherHolding(from)
    if (from === null || other === null) return null
    await this.otherRead(other)
    return this.otherTarget(other, from, link)
  }
  async spaceRead(path: string | null): Promise<void> {
    const other = path === null ? null : this.otherHolding(path)
    if (other !== null) await this.otherRead(other)
  }
  private async otherRead(root: string): Promise<void> {
    if (!this.others.has(root)) unawaited(this.readOther(root))
    await this.readingOther.get(root)
  }
  private otherTarget(root: string, from: string, link: { kind: LinkKind; target: string }): string | null {
    return resolvedIn(this.otherIndex(root, from), asWritten(from, link))
  }
  private otherReached(root: string, from: string, link: { kind: LinkKind; target: string }): string | null {
    const index = this.otherIndex(root, from)
    const written = asWritten(from, link)
    return resolvedIn(index, written) ?? resolveFile(index, written.target, written.kind)
  }
  examined = 0
  namesBuilt = 0
  private resolveFrom(
    source: string | null,
    written: { kind: LinkKind; target: string },
    indexed = true,
  ): string | null {
    if (!written.target) return null
    const link = indexed ? asWritten(source, written) : written
    const where = source === null ? '\0nowhere' : folderOf(source)
    const key = `${where}\0${link.kind}\0${link.target}`
    const held = this.resolved.get(key)
    if (held !== undefined) return held
    const found = isTabFile(link.target)
      ? resolveFile(this.spaceFiles(source), link.target, link.kind)
      : this.noteFrom(source, link)
    this.resolved.set(key, found)
    return found
  }
  private noteFrom(source: string | null, link: { kind: LinkKind; target: string }): string | null {
    const whole = comparable(link.target)
    const last = whole.split('/').pop() ?? ''
    const candidates = this.calledBy(whole, last)
    this.examined += candidates.length
    const index: NoteIndex = {
      notes: candidates,
      files: [],
      path: source,
      read: nothing,
    }
    const found = link.kind === 'markdown' ? resolveRelative(index, link.target) : resolveNote(index, link.target)
    return found?.path ?? null
  }
  private readonly unions = new WeakMap<Map<string, NoteRef[]>, Map<string, NoteRef[]>>()
  private calledBy(whole: string, last: string): readonly NoteRef[] {
    const named = this.byName.get(last) ?? []
    const aliased = whole === last ? [] : (this.byName.get(whole) ?? [])
    if (!aliased.length) return named
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- answers kept for one build of the names, never rendered
    const kept = this.unions.get(this.byName) ?? new Map<string, NoteRef[]>()
    this.unions.set(this.byName, kept)
    const held = kept.get(whole)
    if (held) return held
    const both = [...new Set([...named, ...aliased])]
    kept.set(whole, both)
    return both
  }
  private spaceFiles(source: string | null): NoteIndex {
    return { notes: [], files: this.files, path: source, read: nothing }
  }
  private couldName(link: { target: string }, names: ReadonlySet<string>): boolean {
    if (!link.target) return false
    const whole = comparable(link.target)
    return names.has(whole.split('/').pop() ?? '') || names.has(whole)
  }
  private namesFor(relative: string): ReadonlySet<string> {
    const note = this.notes.find((one) => one.path === relative)
    return namesOf(note ?? { path: relative, aliases: [] })
  }
  backlinks(path: string): Reference[] {
    const relative = this.relative(path)
    if (!relative) return []
    const names = this.namesFor(relative)
    const out: Reference[] = []
    for (const note of this.notes) {
      if (note.path === relative) continue
      for (const link of note.links) {
        if (!this.couldName(link, names)) continue
        if (this.resolveFrom(note.path, link) !== relative) continue
        if (this.root && this.lockedAt(insideSpace(this.root, note.path))) continue
        out.push({ path: note.path, name: nameOf(note.path), line: link.line, text: link.text })
      }
    }
    return out
  }
  takesOver(path: string): boolean {
    const relative = this.relative(path)
    if (!relative || this.notes.some((one) => one.path === relative)) return false
    const name = comparable(nameOf(relative))
    const arriving: NoteRef = {
      path: relative,
      name: noteName(relative),
      headings: [],
      blocks: [],
      aliases: [],
    }
    for (const note of this.notes) {
      for (const link of note.links) {
        if (!link.target || isTabFile(link.target)) continue
        const whole = comparable(link.target)
        const last = whole.split('/').pop() ?? ''
        if (last !== name) continue
        const before = this.resolveFrom(note.path, link)
        if (before === null || before === relative) continue
        const index: NoteIndex = {
          notes: [...this.calledBy(whole, last), arriving],
          files: [],
          path: note.path,
          read: nothing,
        }
        const after = link.kind === 'markdown' ? resolveRelative(index, link.target) : resolveNote(index, link.target)
        if (after?.path === relative) return true
      }
    }
    return false
  }
  outgoing(path: string): Outgoing[] {
    const relative = this.relative(path)
    const note = this.notes.find((one) => one.path === relative)
    if (!relative || !note) return []
    if (this.root && this.lockedAt(insideSpace(this.root, relative))) return []
    return note.links
      .filter((link) => link.target)
      .map((link) => {
        const to = this.reachedFrom(relative, link)
        return {
          path: relative,
          name: nameOf(to ?? link.target),
          line: link.line,
          text: link.text,
          target: link.target,
          to,
        }
      })
  }
  async unlinked(path: string, root: string): Promise<Reference[]> {
    const relative = this.relative(path)
    if (!relative) return []
    const note = this.notes.find((one) => one.path === relative)
    const written = [shownName(nameOf(relative)), ...(note?.aliases ?? [])]
      .map((one) => one.trim())
      .filter((one) => one.length >= 2)
    if (!written.length) return []
    const found: Hit[] = []
    const left = workspaceNotes().leftOut(root)
    await Promise.all(
      written.map((one) =>
        services()
          .search(
            root,
            parseQuery(`"${one.replace(/(["\\])/g, '\\$1')}"`),
            [],
            MOST_MENTIONS,
            (batch) => found.push(...batch.hits),
            left,
          )
          .catch(() => undefined),
      ),
    )
    const linked = new Set(this.backlinks(path).map((reference) => `${reference.path}\0${reference.line}`))
    const needles = written.map(foldName)
    const seen: string[] = []
    return found
      .map((hit) => ({
        path: this.relative(hit.path) ?? hit.path,
        name: hit.name,
        line: hit.line,
        text: hit.text,
      }))
      .filter((hit) => hit.path !== relative)
      .filter((hit) => !linked.has(`${hit.path}\0${hit.line}`))
      .filter((hit) => needles.some((needle) => standsAlone(foldName(prose(hit.text)), needle)))
      .filter((hit) => {
        const key = `${hit.path}\0${hit.line}`
        if (seen.includes(key)) return false
        seen.push(key)
        return true
      })
  }
  async retarget(
    from: string,
    to: string,
    root: string,
    open: (path: string) => OpenNote | null = () => null,
    how: Retargeting = {},
  ): Promise<number> {
    const was = within(root, from)
    const now = within(root, to)
    if (!was || !now || was === now) return 0
    const { retargetIn } = await import('./retarget')
    const here = () => this.root !== null && samePath(root, this.root)
    if (here() && this.scanning && startup.reached('index')) await this.scanned()
    const indexed = () => here() && !this.scanning && !this.readAfter(was, now)
    const scanned = indexed() ? await this.caughtUp(root, beforeMove(was, now, how), { only: how.only }) : null
    if (indexed()) {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- one pass's notes, thrown away after it
      const rescanned = new Map<string, { from: ScannedNote; after: string }>()
      const touched = await retargetIn(
        this.notes,
        (source, link) => this.resolveFrom(source, link, false) ?? fileNamed(this.files, source, link),
        (note, after) => rescanned.set(note.path, { from: note, after }),
        {
          was,
          now,
          root,
          open,
          how,
          files: this.files,
          listed: (path) => this.notesByPath.get(path),
        },
      )
      if (rescanned.size) {
        const planes = [...rescanned.keys()].some((path) => isCanvasTarget(path) || isPagesTarget(path))
        const { scanCanvas } = planes ? await import('@orden/scan/canvas') : { scanCanvas: null }
        this.notes = this.notes.map((one) => {
          const held = rescanned.get(one.path)
          if (held?.from !== one) return one
          const plane = scanCanvas && (isCanvasTarget(one.path) || isPagesTarget(one.path))
          return plane ? scanCanvas(one.path, held.after) : scanNote(one.path, held.after)
        })
      }
      if (touched) this.changed()
      return touched
    }
    const found = scanned ?? (await scanLinks(root))
    if (!found) return 0
    const back = beforeMove(was, now, how)
    const notes = found.notes.map(back.note)
    const index: NoteIndex = {
      notes: notes.map(refOf),
      files: found.files.map(back.path),
      path: null,
      read: nothing,
    }
    const touched = await retargetIn(
      notes,
      (source, link) => resolvedIn({ ...index, path: source }, link) ?? fileNamed(index.files, source, link),
      () => undefined,
      { was, now, root, open, how, files: index.files },
    )
    if (touched && this.others.delete(root)) this.changed()
    return touched
  }
  private readonly catching = new Map<string, { now: Promise<void>; next: Promise<void> | null }>()
  catchUp(root: string): Promise<void> {
    const key = pathKey(root)
    const held = this.catching.get(key)
    if (held) return (held.next ??= held.now.then(() => this.catchUp(root)))
    const run = { now: this.caughtUpBy(root), next: null }
    this.catching.set(key, run)
    const done = () => {
      if (this.catching.get(key) === run) this.catching.delete(key)
    }
    run.now.then(done, done)
    return run.now
  }
  private async caughtUpBy(root: string): Promise<void> {
    if (this.root !== null && samePath(root, this.root) && !this.scanning)
      await this.caughtUp(root, beforeMove('', '', {}), { stamps: true })
  }
  private async caughtUp(
    root: string,
    back: ReturnType<typeof beforeMove>,
    how: { only?: readonly string[] | undefined; stamps?: boolean },
  ): Promise<SpaceLinks | null> {
    const mine = this.scans
    const held = new Set(this.notes)
    const listed: OnDisk[] | null = how.only
      ? how.only.flatMap((path) => this.relative(path) ?? []).map((path) => ({ path }))
      : how.stamps
        ? await this.listed(root)
        : null
    const found = listed ? null : await scanLinks(root)
    if (!listed && !found) return null
    const entries = new Map([...held].map((one) => [this.keyOf(one.path), one]))
    const stale = (listed ?? []).flatMap((one) => {
      const was = entries.get(this.keyOf(back.path(one.path)))?.stamp
      if (!one.stamp) return [one]
      return unchanged(was, one.stamp)
        ? []
        : [{ ...one, stamp: { ...one.stamp, ctime: was?.ctime ?? one.stamp.mtime } }]
    })
    const seen = new Set((listed ?? found?.notes ?? []).map((one) => this.keyOf(back.path(one.path))))
    const lost = how.only ? [] : [...held].filter((one) => !seen.has(this.keyOf(one.path)))
    const rows: OnDisk[] = [...stale, ...lost.map(({ path }) => ({ path }))]
    const reads = await this.readEach(rows)
    const gone = new Set(lost.filter((_, at) => reads[stale.length + at] === 'gone').map((one) => this.keyOf(one.path)))
    const got = reads.flatMap((one, at) => {
      if (one === 'gone') return []
      return one.read || (rows[at]?.stamp && !entries.has(this.keyOf(back.path(one.note.path)))) ? [one.note] : []
    })
    const scanned = [...(found?.notes ?? []), ...got]
      .map(back.note)
      .filter((one) => !sameNote(entries.get(this.keyOf(one.path)), one))
    if (this.scans !== mine || this.scanning || (!scanned.length && !gone.size)) return found
    const read = new Map(scanned.map((one) => [this.keyOf(one.path), one]))
    const onDisk = (one: ScannedNote): ScannedNote[] => {
      if (!held.has(one)) return [one]
      if (gone.has(this.keyOf(one.path))) return []
      const there = read.get(this.keyOf(one.path))
      return [there ? { ...there, path: one.path, name: one.name } : one]
    }
    this.edit((current) => {
      const known = new Set([...held, ...current].map((one) => this.keyOf(one.path)))
      const unheard = scanned.filter((one) => !known.has(this.keyOf(one.path)) && !this.leadsAway(one.path))
      return [...current.flatMap(onDisk), ...unheard]
    })
    return found
  }
  private async listed(root: string): Promise<OnDisk[] | null> {
    if (keptShaped(root)) return null
    const { scanSpace } = await import('../../crate/src/api')
    const all = await scanSpace(root).catch(() => null)
    return (
      all?.flatMap(({ path, dir, size, mtime, mark }) => {
        const relative = this.relative(path)
        if (dir || !relative || isHiddenPath(relative) || !readsWords(relative)) return []
        return [{ path: relative, stamp: { size, mtime, ctime: mtime, ...(mark ? { mark } : {}) } }]
      }) ?? null
    )
  }
  private async readEach(rows: readonly OnDisk[]): Promise<({ note: ScannedNote; read: boolean } | 'gone')[]> {
    const root = this.root
    const { scanCanvas } = await import('@orden/scan/canvas')
    const read = async ({ path, stamp }: OnDisk): Promise<{ note: ScannedNote; read: boolean } | 'gone'> => {
      const got = root === null ? null : await look(insideSpace(root, path))
      if (got?.kind === 'gone') return 'gone'
      const text = got?.kind === 'text' ? got.text : ''
      const plane = isCanvasTarget(path) || isPagesTarget(path)
      const note = plane ? scanCanvas(path, text) : isWebTarget(path) ? scanShortcut(path, text) : scanNote(path, text)
      const read = got?.kind === 'text'
      const opened = read || (got?.kind === 'unread' && got.token !== undefined)
      return { note: { ...note, ...(read ? {} : { bare: false }), ...(opened && stamp ? { stamp } : {}) }, read }
    }
    return Promise.all(rows.map(read))
  }
  private readAfter(was: string, now: string): boolean {
    const held = (top: string) => {
      const under = (path: string) => path === top || path.startsWith(`${top}/`)
      return this.notes.some((one) => under(one.path)) || this.files.some(under)
    }
    return held(now) && !held(was)
  }
  async searchBlocks(text: string, most: number, root = this.root): Promise<SpaceBlock[]> {
    const needle = text.trim()
    if (!root || needle.length < 2) return []
    const found: Hit[] = []
    await services()
      .search(
        root,
        parseQuery(`"${needle.replace(/(["\\])/g, '\\$1')}"`),
        [],
        most,
        (batch) => found.push(...batch.hits),
        workspaceNotes().leftOut(root),
      )
      .catch(() => undefined)
    return found
      .filter((hit) => hit.page === undefined && isMarkdownPath(hit.path))
      .slice(0, most)
      .map((hit) => ({
        path: within(root, hit.path) ?? hit.path,
        line: hit.line,
        text: withoutBlockIds(hit.text).trim(),
        id: blockIdOf(hit.text),
      }))
  }
  async nameBlock(relative: string, line: number, from: string | null): Promise<string | null> {
    if (!isMarkdownPath(relative)) return null
    const root = (from === null ? null : this.spaceOf(from)) ?? this.root
    if (root === null) return null
    const absolute = insideSpace(root, relative)
    const { canWriteAt } = await import('../../sharing/src/api')
    if (!canWriteAt(absolute)) return null
    const open = (path: string) => workspaceNotes().documentAt(path)
    const { namedBlock } = await import('@orden/markdown/block-names')
    const doc = open(absolute)
    const name = async (turn?: Turn): Promise<string | null> => {
      const read = await wordsOf(doc, absolute)
      if (read.kind !== 'text') return null
      const before = read.text
      const named = namedBlock(before, line, () => freeBlockId(new Set(blockIds(before).map((one) => one.id))))
      if (!named) return null
      if (named.source === before) return named.id
      const id = named.id
      const after = named.source
      const keepIt = () => keepVersion(absolute, before)
      const edit = oneEdit(before, after)
      if (doc) {
        if (edit) doc.edited([edit], after)
        const saved = await workspaceNotes().saveNow(doc, absolute, keepIt)
        switch (saved.kind) {
          case 'written':
          case 'deferred':
            return id
          case 'refused':
          case 'gone':
            return null
          default:
            return absurd(saved)
        }
      }
      const write = async () => {
        await keepIt()
        await writeInTurn(absolute, after, read)
      }
      await (turn ? turn.write(write) : write())
      this.noteSaved(absolute, after)
      return id
    }
    return doc ? name() : oneWriteAt(absolute, (turn) => name(turn))
  }
  async embedSource(target: string, from: string | null, inSpaceOf: string | null = from): Promise<string | null> {
    return (await this.embedded(target, from, inSpaceOf))?.text ?? null
  }
  async embedNote(target: string, from: string | null, inSpaceOf: string | null = from): Promise<EmbeddedNote | null> {
    const [found, { trustsHtmlAt }] = await Promise.all([
      this.embedded(target, from, inSpaceOf),
      import('../../sharing/src/api'),
    ])
    return found && { text: found.text, escapeHtml: !trustsHtmlAt(found.path), path: found.path }
  }
  private async embedded(
    target: string,
    from: string | null,
    inSpaceOf: string | null,
  ): Promise<{ path: string; text: string } | null> {
    const other = inSpaceOf === null ? null : this.otherHolding(inSpaceOf)
    let root = this.root
    let found: string | null
    if (inSpaceOf !== null && other !== null) {
      await this.otherRead(other)
      const index = this.otherIndex(other, inSpaceOf)
      const at = from === null ? '' : (within(other, from) ?? '')
      found = resolvedIn({ ...index, path: at }, { kind: 'wikilink', target })
      root = other
    } else {
      const source = from === null ? null : this.relative(from)
      found = this.resolveFrom(source ?? '', { kind: 'wikilink', target })
    }
    if (found === null || root === null) return null
    const path = insideSpace(root, found)
    if (this.lockedAt(path)) return null
    const text = root === other ? await readText(path) : await this.readNote(found)
    return text === null ? null : { path, text }
  }
  relativeTarget(link: FoundLink, from: string | null): string | null {
    const other = from === null ? null : this.otherHolding(from)
    const source = from === null ? null : other !== null ? within(other, from) : this.relative(from)
    if (source === null) return null
    const found =
      from !== null && other !== null ? this.otherReached(other, from, link) : this.reachedFrom(source, link)
    return found === null ? null : relativePath(folderOf(source), found)
  }
  fileNamed(name: string): string | null {
    return resolveFile(this.spaceFiles(null), name, 'wikilink')
  }
  topOf(path: string | null): string | null {
    return (path === null ? null : this.spaceOf(path)) ?? this.root
  }
  holdsFile(path: string): boolean {
    const other = this.otherHolding(path)
    const root = other ?? this.root
    const at = root === null ? null : within(root, path)
    if (root === null || at === null) return false
    const files = other === null ? this.files : this.otherIndex(other, path).files
    return (filesByKey(files).get(pathKeyAs(at, true)) ?? []).some((one) => samePath(one, at))
  }
  private filesFound = new Map<string, string | null>()
  fileFor(name: string, notePath: string | null, kind: LinkKind = 'wikilink'): string | null {
    const key = `${String(this.version)}\n${this.root ?? ''}\n${notePath ?? ''}\n${kind}\n${name}`
    if (this.filesFound.has(key)) return this.filesFound.get(key) ?? null
    const found = this.fileFound(name, notePath, kind)
    this.filesFound.set(key, found)
    return found
  }
  private fileFound(name: string, notePath: string | null, kind: LinkKind): string | null {
    const other = notePath === null ? null : this.otherHolding(notePath)
    const root = other ?? this.root
    if (root === null) return null
    const { files, path } = this.index(notePath)
    const target = kind === 'markdown' ? decodeTarget(name) : name
    const found = fileNamed(files, path, { kind, target })
    return found === null ? null : insideSpace(root, found)
  }
  fileWritten(root: string, relative: string) {
    if (isHiddenPath(relative) || isChatTarget(relative)) return
    if (this.root !== null && samePath(root, this.root)) {
      this.fileAdded(relative)
      return
    }
    const space = this.others.get(root)
    if (typeof space !== 'object' || space.files.includes(relative)) return
    this.others.set(root, { ...space, files: [...space.files, relative].sort() })
    this.changed()
  }
  fileAdded(...relative: string[]) {
    this.editFiles((files) => {
      const fresh = relative.filter((one) => one && !isChatTarget(one) && !files.includes(one))
      return fresh.length ? [...files, ...fresh].sort() : files
    })
  }
}
export const nothing = () => Promise.resolve(null)
function heldAs(path: string): 'note' | 'plane' | 'web' | 'elsewhere' | 'file' {
  if (isMarkdownPath(path)) return 'note'
  if (isCanvasTarget(path) || isPagesTarget(path)) return 'plane'
  if (isWebTarget(path)) return 'web'
  if (isChatTarget(path) || isTermTarget(path)) return 'elsewhere'
  return 'file'
}
const LINKED_TEXT = /!?\[\[[^\]\n]*\]\]|!?\[[^\]\n]*\]\([^)\n]*\)/g
const prose = (line: string): string => withoutCode(line).replace(LINKED_TEXT, ' ')
function standsAlone(line: string, name: string): boolean {
  const word = /[\p{L}\p{N}]/u
  let at = line.indexOf(name)
  while (at !== -1) {
    const before = line[at - 1]
    const after = line[at + name.length]
    if (!(before && word.test(before)) && !(after && word.test(after))) return true
    at = line.indexOf(name, at + 1)
  }
  return false
}
export async function wordsOf(doc: OpenNote | null, file: string): Promise<Read> {
  if (doc) {
    doc.flush()
    return { kind: 'text', text: doc.text }
  }
  return look(file)
}
export const links = new Links()
export const spaceLinks = (): Links => new Links()
