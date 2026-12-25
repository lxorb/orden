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
import {
  blockIdOf,
  blockIds,
  decodeTarget,
  foldName,
  freeBlockId,
  isChatTarget,
  isPagesTarget,
  isPlaneTarget,
  isTabFile,
  isTermTarget,
  isWebTarget,
  type LinkKind,
  paperOf,
  PDF_SIDECAR,
  withoutBlockIds,
  withoutCode,
} from '@orden/markdown/links'
import { sought } from '@orden/markdown/words'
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
  readDisk,
  readText,
  look,
  keptShaped,
  log,
  mark,
  isOwnFile,
  isNative,
  quietly,
} from '../../platform/src/api'
import { startup } from '../../launch/src/api'
import type { Hit } from '@orden/scan/search/match'
import { parseQuery } from '@orden/scan/search/query'
import { tagUnder } from '@orden/scan/search/tags'
import { type ScannedNote, scanNote, scanShortcut, type SpaceLinks } from '@orden/scan/note'
import { frontOf } from '@orden/markdown/front-matter'
import { elsewhere } from './marks-elsewhere.svelte'
import { type Cause, needPort, type OpenNote, type SyncFileOp, unawaited, workspaceNotes } from '@orden/contracts'
import { pressQueryRow, queryRowsHtml, services } from './services'
import { carried, filesByName, type Found, grouped, Told } from './told'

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
export const readsWords = (path: string): boolean => ['note', 'plane', 'web'].includes(heldAs(path))
const noteRead = (path: string, content: string): ScannedNote => ({
  ...scanNote(path, content),
  front: frontOf(content),
})
async function scanner(): Promise<(path: string, content: string) => ScannedNote> {
  const { scanCanvas } = await import('@orden/scan/canvas')
  return (path, content) => {
    const as = heldAs(path)
    return (as === 'plane' ? scanCanvas : as === 'web' ? scanShortcut : noteRead)(path, content)
  }
}
export function comparable(path: string): string {
  return foldName(path.replace(/\\/g, '/').replace(OWN, ''))
}
export function namesOf(note: { path: string; aliases: readonly string[] }): ReadonlySet<string> {
  const folded = note.aliases.map((alias) => comparable(alias.trim())).filter(Boolean)
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the call
  return new Set([comparable(nameOf(note.path)), ...folded])
}
export type Saved = 'arrived' | 'here' | { before: { toString: () => string } | null; after: string }
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- listeners, never rendered
export const hearing = new Set<(path: string, content: string, by: Saved) => void>()
const showing: ((root: string) => void)[] = []
interface Own {
  cause?: Cause | null | undefined
}
const owning: ((root: string, note: ScannedNote, was?: ScannedNote | null, cause?: Own['cause']) => void)[] = []
const moving: ((from: string, to: string, own: Own | null) => boolean)[] = []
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
  back?: Retargeting['wrote']
  part?: string
}
function asWritten<Link extends { kind: LinkKind; target: string }>(source: string | null, link: Link): Link {
  if (source === null || link.target.startsWith('/')) return link
  if (heldAs(source) !== 'plane') return link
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
type Marked = Omit<Stamp, 'ctime'> & { ctime?: number }
interface OnDisk<S = Stamp> {
  path: string
  stamp?: S
}
const unchanged = (held: Stamp | null | undefined, now: Marked): boolean => !!now.mark && held?.mark === now.mark
const keysInOrder = (_: string, value: unknown): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([one], [other]) => (one < other ? -1 : 1)))
    : value
const canonical = (value: unknown): string => JSON.stringify(value, keysInOrder)
const wordsOfNote = (one: ScannedNote): string => canonical({ ...one, stamp: null, front: null, tasks: null })
const sameNote = (held: ScannedNote | undefined, read: ScannedNote): boolean =>
  !!held &&
  ((!!read.stamp && unchanged(held.stamp, read.stamp)) ||
    ((!read.stamp || canonical(held.stamp) === canonical(read.stamp)) && wordsOfNote(held) === wordsOfNote(read)))
const webRead = ({ path, words, stamp }: NonNullable<SpaceLinks['webs']>[number]): ScannedNote => ({
  ...scanShortcut(path, words),
  stamp,
})
const scanLinks = (root: string): Promise<SpaceLinks | null> =>
  invoke('scan_links', { root }).then(
    (found: SpaceLinks | null) =>
      found
        ? {
            ...found,
            notes: [...found.notes, ...(found.webs ?? []).map(webRead)],
            files: found.files.filter((one) => !isChatTarget(one)),
          }
        : null,
    (error: unknown) => {
      quietly(error)
      return null
    },
  )
export const BREATHE_EVERY = 500
const filled = (said: string | null | undefined): string | null => (said === '' ? null : (said ?? null))
export function fileNamed(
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
const alike = (one: readonly unknown[], other: readonly unknown[]): boolean =>
  one === other || (!one.length && !other.length)
const noAnswersYet = (_names: unknown, _files: unknown) => new Map<string, string | null>()
class Links {
  private notes = $state.raw<readonly ScannedNote[]>([])
  private files = $state.raw<readonly string[]>([])
  private told = new Told(null)
  private landed = false
  private readonly kept = new Map<string, Links>()
  private readonly vaults: Map<string, { is: boolean }>
  version = $state(0)
  private words = new Map<string, string>()
  archivedIn: (root: string) => ReadonlySet<string> = () => NOTHING
  spaceOf: (path: string) => string | null = () => null
  lockedAt: (path: string) => boolean = () => false
  locksSeen: () => string = () => ''
  constructor(private readonly top: Links | null = null) {
    this.vaults = top?.vaults ?? new Map<string, { is: boolean }>()
    if (!top) return
    this.archivedIn = (root) => top.archivedIn(root)
    this.spaceOf = (path) => top.spaceOf(path)
    this.lockedAt = (path) => top.lockedAt(path)
    this.locksSeen = () => top.locksSeen()
  }
  private get root(): string | null {
    return this.told.root
  }
  get scanning(): boolean {
    return this.version >= 0 && this.root !== null && !this.told.read
  }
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
  private readonly seen = $derived.by((): readonly ScannedNote[] => {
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
  private say(found: Found) {
    this.told.say(found)
    this.show()
  }
  private carry(was: string, now: string | null) {
    this.told.carry(was, now)
    this.show()
  }
  private show() {
    const { told } = this
    const notes = told.notes.list()
    const files = told.files.list()
    if (told.read === this.landed && alike(notes, this.notes) && alike(files, this.files)) return
    this.landed = told.read
    this.notes = notes
    this.files = files
    this.changed()
    if (told.root !== null && (this.top ?? this) === links) for (const hear of showing) hear(told.root)
  }
  private hold(told: Told) {
    this.told = told
    told.shown = () => this.show()
    this.show()
  }
  private at(root: string): Links | null {
    if (this.top) return this.top.at(root)
    if (this.root !== null && samePath(root, this.root)) return this
    return this.kept.get(pathKey(root)) ?? null
  }
  private keep(told: Told, root: string): Links {
    const made = new Links(this)
    made.hold(told)
    this.kept.set(pathKey(root), made)
    return made
  }
  private in(root: string): Links {
    const held = this.at(root)
    if (held) return held
    const made = this.keep(new Told(root), root)
    unawaited(made.readIn(root))
    return made
  }
  private of(path: string | null): Links {
    const other = path === null || this.top ? null : this.otherHolding(path)
    return other === null ? this : this.in(other)
  }
  async readOf(root: string): Promise<Links> {
    const index = this.in(root)
    await index.scanned()
    return index
  }
  notesIn(root: string): readonly ScannedNote[] | null {
    const index = this.at(root)
    return index?.told.read ? index.notes : null
  }
  async build(root: string) {
    elsewhere.clear()
    const was = this.told
    const known = this.kept.get(pathKey(root))
    this.kept.delete(pathKey(root))
    this.hold(known?.told ?? new Told(root))
    this.changed()
    if (was.root !== null && !samePath(was.root, root) && this.spaceOf(was.root) !== null) this.keep(was, was.root)
    await (known?.told.read ? this.catchUp(root) : known ? this.scanned() : this.readIn(root))
  }
  private readIn(root: string): Promise<void> {
    const { told } = this
    told.landing = told.arrive('', async () => {
      try {
        if (!this.top) await startup.turn('index')
        mark('scan_links asked')
        unawaited(this.seeVault(root))
        return await scanLinks(root)
      } finally {
        mark('scan_links answered')
        told.read = true
      }
    })
    return told.landing
  }
  async seeVault(root: string): Promise<void> {
    const seen = { is: this.vaults.get(root)?.is ?? false }
    this.vaults.set(root, seen)
    const is = await isVault(root)
    if (this.vaults.get(root) !== seen || seen.is === is) return
    seen.is = is
    this.at(root)?.changed()
  }
  private dueReads(root: string | null): Pick<NoteIndex, 'dueReads'> {
    return root !== null && this.vaults.get(root)?.is ? { dueReads: 'deadline' } : {}
  }
  async wearing(tag: string): Promise<(path: string) => boolean> {
    await this.scanned()
    const held = this.seen.filter((note) => note.tags.some((one) => tagUnder(one, tag)))
    const keys = new Set(held.map((note) => this.keyOf(note.path)))
    return (path) => keys.has(this.keyOf(this.relative(path) ?? path))
  }
  private keyOf(path: string): string {
    return pathKey(path, this.root ?? undefined)
  }
  scanned(): Promise<void> {
    return this.told.landing
  }
  rootOf(): string | null {
    return this.root
  }
  private readonly notesByPath = $derived.by(() => new Map(this.notes.map((one) => [one.path, one])))
  private noteAt(path: string): ScannedNote | undefined {
    return this.notesByPath.get(this.relative(path) ?? path.replace(/\\/g, '/'))
  }
  saysNothing(path: string): boolean {
    return this.noteAt(path)?.bare === true
  }
  iconOf(path: string): string | null {
    return filled(this.noteAt(path)?.icon)
  }
  coverOf(path: string): string | null {
    return filled(this.noteAt(path)?.cover)
  }
  tintOf(path: string): string | null {
    const note = this.noteAt(path)
    return note?.icon ? filled(note.iconColor) : null
  }
  urlOf(path: string): string | null {
    return filled(this.noteAt(path)?.url)
  }
  faviconOf(path: string): string | null {
    return this.noteAt(path)?.favicon ?? null
  }
  shortcutOf(path: string): string | null {
    return this.noteAt(path)?.address ?? null
  }
  readonly websitesHere = $derived.by(
    (): ReadonlyMap<string, { address: string | null; favicon: string | null }> =>
      new Map(
        this.notes.flatMap(({ path, favicon = null, address = null }) =>
          favicon || address ? [[path, { address, favicon }]] : [],
        ),
      ),
  )
  readonly websiteNotes = $derived.by(() => this.notes.some((one) => !!one.url))
  clear() {
    this.kept.clear()
    this.hold(new Told(null))
  }
  private changed() {
    this.words = new Map()
    this.filesFound.clear()
    this.version++
    if (this.top) this.top.version++
  }
  noteSaved(path: string, content: string, by: Saved = 'arrived', cause?: Own['cause']) {
    this.heard(path, content, by)
    for (const other of this.kept.values()) other.saved(path, content, by, cause)
    if (this.relative(path)) this.saved(path, content, by, cause)
    else elsewhere.saved(path, content)
  }
  private saved(path: string, content: string, by: Saved, cause: Own['cause']) {
    const relative = this.relative(path)
    if (!relative || isHiddenPath(relative)) return
    const { told } = this
    const first = () => toldHere(told, relative, content, by, cause)
    if (isNative && told.notes.get(relative)?.path !== relative) {
      unawaited(
        this.told.arrive(relative, async () =>
          (await isOwnFile(path)) === false
            ? { away: [relative] }
            : { ...(await wordsOf(told, path, relative, content)), first },
        ),
      )
      return
    }
    const words = wordsOf(told, path, relative, content)
    if (words instanceof Promise) {
      this.fileAdded([relative])
      unawaited(this.told.arrive(relative, () => words))
      return
    }
    first()
    this.say(words)
    if (isMarkdownPath(relative)) this.words.set(relative, content)
  }
  private heard(path: string, content: string, by: Saved) {
    if (this === links) for (const hear of hearing) hear(path, content, by)
  }
  hearSaves(hear: (path: string, content: string, by: Saved) => void): () => void {
    hearing.add(hear)
    return () => hearing.delete(hear)
  }
  indexed(root: string, scans: readonly ScannedNote[]) {
    if (scans.length) this.at(root)?.say({ notes: scans, files: scans.map((one) => one.path).filter(isBeside) })
  }
  named(root: string, paths: readonly string[]) {
    this.at(root)?.fileAdded(paths.filter((path) => isBeside(path) && !isHiddenPath(path)))
  }
  hearShown(hear: (root: string) => void): void {
    showing.push(hear)
  }
  hearOwn(hear: (typeof owning)[number]): void {
    owning.push(hear)
  }
  hearMoves(hear: (typeof moving)[number]): void {
    moving.push(hear)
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
    if (!relative || isHiddenPath(relative) || heldAs(relative) !== 'plane' || this.told.leadsAway(relative)) return
    unawaited(
      this.told.arrive(relative, async () => {
        const scan = await scanner()
        return { notes: [scan(relative, content)] }
      }),
    )
  }
  noteGone(path: string) {
    const relative = this.relative(path)
    if (relative) this.carry(relative, null)
  }
  async cameBack(path: string, folder: boolean, by: Saved = 'here'): Promise<void> {
    const own = by === 'arrived' ? null : {}
    await Promise.all([this, ...this.kept.values()].map((one) => one.back(path, folder, by, own)))
  }
  private async back(path: string, folder: boolean, by: Saved, own: Own | null): Promise<void> {
    const relative = this.relative(path)
    if (!relative || isHiddenPath(relative)) return
    const { told } = this
    await told.arrive(relative, async () => {
      const heard = (content: string) => this.heard(path, content, by)
      const found = await (folder ? folderBack(path, relative) : fileBack(told, path, relative, heard))
      const first = () => {
        for (const note of found?.notes ?? []) tellOwn(told, note, undefined, own?.cause)
      }
      return found && own ? { ...found, first } : found
    })
  }
  notesMoved(
    from: string,
    to: string,
    folder: boolean,
    by: Saved = 'here',
    own: Own | null = by === 'arrived' ? null : {},
  ): Promise<void> | undefined {
    const was = this.relative(from)
    const now = this.relative(to)
    if (!was || !now) return undefined
    const known = this.told.knows(was)
    this.carry(was, isHiddenPath(now) ? null : now)
    return known ? undefined : this.back(to, folder, by, own)
  }
  private crossed(from: string, to: string): boolean {
    return (this.relative(from) === null) !== (this.relative(to) === null)
  }
  private cameOut(from: string, to: string): boolean {
    const was = this.relative(from)
    const now = this.relative(to)
    return !!was && !!now && isHiddenPath(was) && !isHiddenPath(now)
  }
  private relative(path: string): string | null {
    const root = this.root
    return root ? within(root, path) : null
  }
  follow(op: SyncFileOp, cause?: Own['cause']): Promise<void> | undefined {
    elsewhere.forget(op.op === 'moved' ? op.from : op.path)
    if (op.op === 'moved') elsewhere.forget(op.to)
    if (op.kind === 'space') {
      const was = op.op === 'moved' ? op.from : op.path
      const told = this.at(was)?.told
      this.kept.delete(pathKey(was))
      if (op.op === 'moved' && told?.read && !this.at(op.to)) {
        this.keep(told.under(op.to), op.to)
        unawaited(this.catchUp(op.to))
      }
    }
    let own: Own | null = op.arrived ? null : { cause }
    if (op.op === 'moved' && this === links) for (const hear of moving) if (hear(op.from, op.to, own)) own = null
    if (op.kind === 'space') return undefined
    const by = op.arrived ? 'arrived' : 'here'
    const following = [this, ...this.kept.values()].flatMap((one) => one.followed(op, by, own) ?? [])
    return following.length ? Promise.all(following).then(() => undefined) : undefined
  }
  private followed(op: SyncFileOp, by: Saved, own: Own | null): Promise<void> | undefined {
    if (op.op === 'moved' && this.crossed(op.from, op.to)) {
      if (this.relative(op.to) !== null) return this.back(op.to, op.kind === 'folder', by, own)
      this.noteGone(op.from)
      return undefined
    }
    if (op.op === 'moved' && this.cameOut(op.from, op.to)) {
      return this.back(op.to, op.kind === 'folder', by, own)
    }
    if (op.op === 'moved' && op.kind === 'file' && heldAs(op.from) !== heldAs(op.to)) {
      this.noteGone(op.from)
      return this.back(op.to, false, by, own)
    }
    if (op.op === 'moved') return this.notesMoved(op.from, op.to, op.kind === 'folder', by, own)
    if (op.op === 'removed') this.noteGone(op.path)
    else return this.back(op.path, op.kind === 'folder', by, own)
    return undefined
  }
  index(openPath: string | null, stranger: boolean | 'vault' = false): NoteIndex {
    const at = this.of(openPath)
    if (at !== this) return at.index(openPath)
    const path = openPath === null ? null : this.relative(openPath)
    const locks = this.locksSeen()
    if (this.handedAt !== this.version || this.handedArchived !== this.archived || this.handedLocks !== locks) {
      if (this.handedLocks !== locks) this.words = new Map()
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
      searchBlocks: (text, most) => this.searchBlocks(text, most),
      render: (source, from) => this.shownHtml(source, from),
      ...(!this.top && {
        tags: this.spaceTags,
        query: (code) => queryRowsHtml(code, 'Nothing found', this.root),
        pressRow: pressQueryRow,
        drawFile: (card, file) => this.drawnFile(card, file),
        mountBase: (host, ask) => this.mountedBase(host, ask, path, !!stranger),
      }),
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
  private shownHtml(source: string, from: string | null): Promise<string> {
    const { root } = this
    return services().html(source, from === null || root === null ? null : insideSpace(root, from))
  }
  private readonly handed = new Map<string, NoteIndex>()
  private handedAt = -1
  private handedArchived: ReadonlySet<string> = NOTHING
  private handedLocks = ''
  private async readNote(relative: string): Promise<string | null> {
    const root = this.root
    if (!root || this.lockedAt(insideSpace(root, relative))) return null
    const { words } = this
    const held = words.get(relative)
    if (held !== undefined) return held
    const text = await readText(insideSpace(root, relative))
    if (text === null) return null
    if (words.size >= CACHED) {
      const oldest = words.keys().next().value
      if (oldest !== undefined) words.delete(oldest)
    }
    words.set(relative, text)
    return text
  }
  private readonly byName = $derived.by(() => {
    this.namesBuilt++
    return grouped(this.refs, namesOf)
  })
  private readonly resolved = $derived(noAnswersYet(this.byName, this.files))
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
    const at = this.of(from)
    return at.reachedFrom(from === null ? null : at.relative(from), link)
  }
  private reachedFrom(source: string | null, link: { kind: LinkKind; target: string }): string | null {
    return this.resolveFrom(source, link) ?? fileNamed(this.files, source ?? '', link)
  }
  targetOf(from: string | null, link: { kind: LinkKind; target: string }): string | null {
    const at = this.of(from)
    return at.resolveFrom(from === null ? null : at.relative(from), link)
  }
  async targetWhenRead(from: string | null, link: { kind: LinkKind; target: string }): Promise<string | null> {
    const at = this.of(from)
    if (at === this) return null
    await at.scanned()
    return at.targetOf(from, link)
  }
  async spaceRead(path: string | null): Promise<void> {
    const at = this.of(path)
    if (at !== this) await at.scanned()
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
    return namesOf(this.notesByPath.get(relative) ?? { path: relative, aliases: [] })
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
    if (!relative || this.notesByPath.has(relative)) return false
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
    const note = relative ? this.notesByPath.get(relative) : undefined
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
    const note = this.notesByPath.get(relative)
    const written = [shownName(nameOf(relative)), ...(note?.aliases ?? [])]
      .map((one) => one.trim())
      .filter((one) => one.length >= 2)
    if (!written.length) return []
    const linked = new Set(this.backlinks(path).map((reference) => `${reference.path}\0${reference.line}`))
    const needles = written.map(sought)
    const { shownWhole } = await import('@orden/scan/search/match')
    const read: Record<string, Promise<string[] | undefined>> = {}
    const linesOf = (at: string) => (read[at] ??= this.readNote(at).then((words) => words?.split('\n')))
    const lineOf = async ({ path: at, line, text }: Reference) =>
      (shownWhole(text) || !isMarkdownPath(at) ? null : (await linesOf(at))?.[line]) ?? text
    for (let most = MOST_MENTIONS; ; most *= 4) {
      const found = await Promise.all(written.map((one) => heldBy(root, one, most)))
      const others = found.flat().flatMap(({ path: at, name, line, text }): [string, Reference][] => {
        const place = within(root, at) ?? at
        const key = `${place}\0${line}`
        return place === relative || linked.has(key) ? [] : [[key, { path: place, name, line, text }]]
      })
      const once = Object.values(Object.fromEntries(others))
      const said = await Promise.all(once.map(async (one) => ({ one, words: await lineOf(one) })))
      const rows = said.flatMap(({ one, words }) => {
        const folded = sought(prose(words))
        return needles.some((needle) => standsAlone(folded, needle)) ? [one] : []
      })
      if (rows.length >= MOST_MENTIONS || found.every((hits) => hits.length < most))
        return rows.slice(0, MOST_MENTIONS * written.length)
    }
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
    const told = this.at(root)?.told
    const back = beforeMove(was, now, how)
    if (told && !told.read && startup.reached('index')) await told.landing
    const indexed = () => !!told?.read && !readAfter(told, was, now)
    const reads = { only: how.only, stamps: !isNative }
    const scanned = told && indexed() ? await caughtUp(told, root, back, reads) : null
    if (told && indexed()) {
      const [notes, files] = [told.notes.list(), told.files.list()]
      const rescanned: [string, string][] = []
      let touched = 0
      await told.arrive('', async () => {
        touched = await retargetIn(
          notes,
          (source, link) => this.at(root)?.resolveFrom(source, link, false) ?? fileNamed(files, source, link),
          (note, after) => rescanned.push([note.path, after]),
          { was, now, root, open, how, files, listed: (path) => told.notes.get(path) },
        )
        const scan = await scanner()
        return {
          notes: rescanned.map(([path, after]) => ({ ...scan(path, after), stamp: stampNow(told, path, after) })),
        }
      })
      if (touched) this.at(root)?.changed()
      return touched
    }
    const there = scanned ?? (await scanLinks(root))
    if (!there) return 0
    const notes = there.notes.map(back.note)
    const index: NoteIndex = {
      notes: notes.map(refOf),
      files: there.files.map(back.path),
      path: null,
      read: nothing,
    }
    return retargetIn(
      notes,
      (source, link) => resolvedIn({ ...index, path: source }, link) ?? fileNamed(index.files, source, link),
      () => undefined,
      { was, now, root, open, how, files: index.files },
    )
  }
  catchUp(root: string): Promise<void> {
    const told = this.at(root)?.told
    if (!told) return Promise.resolve()
    const held = told.catching
    if (held) return (held.next ??= held.now.then(() => this.catchUp(root)))
    const run = { now: caughtUpAll(told, root), next: null }
    told.catching = run
    const done = () => {
      told.catching = null
    }
    run.now.then(done, done)
    return run.now
  }
  async searchBlocks(text: string, most: number, root = this.root): Promise<SpaceBlock[]> {
    const needle = text.trim()
    if (!root || needle.length < 2) return []
    const found = await heldBy(root, needle, most)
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
    const { canWriteWordsAt } = await import('../../sharing/src/api')
    if (!canWriteWordsAt(absolute)) return null
    const { namedBlock } = await import('@orden/markdown/block-names')
    const named: { id: string | null } = { id: null }
    const naming = (now: string) => {
      const block = namedBlock(now, line, () => freeBlockId(new Set(blockIds(now).map((one) => one.id))))
      named.id = block?.id ?? null
      return block?.source ?? null
    }
    try {
      await workspaceNotes().changeText(absolute, naming, { keep: true })
      return named.id
    } catch (error) {
      log('warn', `a block in ${absolute} was not named: ${String(error)}`)
      return null
    }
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
    const at = this.of(inSpaceOf)
    if (at !== this) await at.scanned()
    const { root } = at
    const found = at.resolveFrom((from === null ? null : at.relative(from)) ?? '', { kind: 'wikilink', target })
    if (found === null || root === null) return null
    const text = await at.readNote(found)
    return text === null ? null : { path: insideSpace(root, found), text }
  }
  relativeTarget(link: { kind: LinkKind; target: string }, from: string | null): string | null {
    const at = this.of(from)
    const source = from === null ? null : at.relative(from)
    if (source === null) return null
    const found = at.reachedFrom(source, link)
    return found === null ? null : relativePath(folderOf(source), found)
  }
  fileNamed(name: string): string | null {
    return resolveFile(this.spaceFiles(null), name, 'wikilink')
  }
  topOf(path: string | null): string | null {
    return (path === null ? null : this.spaceOf(path)) ?? this.root
  }
  holdsFile(path: string): boolean {
    const index = this.of(path)
    const at = index.relative(path)
    if (at === null) return false
    return (filesByName(index.files).keyed.get(pathKeyAs(at, true)) ?? []).some((one) => samePath(one, at))
  }
  private filesFound = new Map<string, string | null>()
  fileFor(name: string, notePath: string | null, kind: LinkKind = 'wikilink'): string | null {
    const at = this.of(notePath)
    if (at !== this) return at.fileFor(name, notePath, kind)
    const key = `${String(this.version)}\n${notePath ?? ''}\n${kind}\n${name}`
    if (this.filesFound.has(key)) return this.filesFound.get(key) ?? null
    const found = this.fileFound(name, notePath, kind)
    this.filesFound.set(key, found)
    return found
  }
  private fileFound(name: string, notePath: string | null, kind: LinkKind): string | null {
    const { root } = this
    if (root === null) return null
    const target = kind === 'markdown' ? decodeTarget(name) : name
    const found = fileNamed(this.files, notePath === null ? null : this.relative(notePath), { kind, target })
    return found === null ? null : insideSpace(root, found)
  }
  fileWritten(root: string, relative: string) {
    if (isHiddenPath(relative) || isChatTarget(relative)) return
    this.at(root)?.fileAdded([relative])
  }
  fileAdded(relative: readonly string[]) {
    this.say({ files: relative })
  }
}
function wordsOf(
  told: Told,
  path: string,
  relative: string,
  content: string,
  onDisk?: Stamp | null,
): Found | Promise<Found> {
  const files = [relative]
  switch (heldAs(relative)) {
    case 'note':
      return { notes: [{ ...noteRead(relative, content), stamp: onDisk ?? stampNow(told, relative, content) }] }
    case 'web':
      return { notes: [scanShortcut(relative, content)], files }
    case 'plane':
      return scanner().then((scan) => ({ notes: [scan(relative, content)], files }))
    case 'elsewhere':
      elsewhere.saved(path, content)
      return { files }
    case 'file':
      return { files }
  }
}
function tellOwn({ root }: Told, note: ScannedNote, was: ScannedNote | null | undefined, cause: Own['cause']) {
  if (root !== null && isMarkdownPath(note.path)) for (const hear of owning) hear(root, note, was, cause)
}
function toldHere(told: Told, relative: string, content: string, by: Saved, cause: Own['cause']) {
  if (by === 'arrived' || !isMarkdownPath(relative)) return
  const read = (words: string) => ({ ...noteRead(relative, words), stamp: stampNow(told, relative, words) })
  if (by === 'here') tellOwn(told, read(content), undefined, cause)
  else tellOwn(told, read(by.after), by.before === null ? null : read(by.before.toString()), cause)
}
function stampNow(told: Told, relative: string, content: string): Stamp {
  const now = Date.now()
  return { size: bytesOf(content), mtime: now, ctime: told.notes.get(relative)?.stamp?.ctime ?? now }
}
async function fileBack(
  told: Told,
  path: string,
  relative: string,
  heard: (content: string) => void,
): Promise<Found | null> {
  if ((await isOwnFile(path)) === false) return { away: [relative] }
  if (!readsWords(relative)) return { files: [relative] }
  const content = await readText(path)
  if (content !== null) heard(content)
  const words = content === null ? null : await wordsOf(told, path, relative, content, await stampOf(path, content))
  const paper = isPagesTarget(relative) && (await onDisk(paperOf(path))) === 'there'
  return { ...words, files: [...(words?.files ?? []), ...(paper ? [paperOf(relative)] : [])] }
}
async function folderBack(path: string, relative: string): Promise<Found | null> {
  const all = await scanLinks(path)
  const inside = (one: string) => `${relative}/${one}`
  return (
    all && {
      notes: all.notes.map((note) => ({ ...note, path: inside(note.path) })),
      files: all.files.map(inside),
      away: all.away?.map(inside) ?? [],
    }
  )
}
async function caughtUpAll(told: Told, root: string): Promise<void> {
  await Promise.allSettled(told.arriving)
  if (!told.read) return
  const { moved } = told
  await caughtUp(told, root, beforeMove('', '', {}), { stamps: true })
  if (told.moved !== moved) await caughtUpAll(told, root)
}
async function caughtUp(
  told: Told,
  root: string,
  back: ReturnType<typeof beforeMove>,
  how: { only?: readonly string[] | undefined; stamps?: boolean },
): Promise<SpaceLinks | null> {
  let all: SpaceLinks | null = null
  await told.arrive('', async () => {
    const entries = new Map(told.notes.list().map((one) => [told.keyOf(one.path), one]))
    const every: OnDisk<Marked>[] | null = how.only
      ? how.only.flatMap((path) => within(root, path) ?? []).map((path) => ({ path }))
      : how.stamps
        ? await listedIn(root)
        : null
    all = every ? null : await scanLinks(root)
    if (!every && !all) return null
    const listed = every?.filter((one) => readsWords(one.path))
    const beside = how.only ? null : (all?.files ?? every?.map((one) => one.path) ?? []).filter(isBeside).map(back.path)
    const heldFor = (path: string) => entries.get(told.keyOf(back.path(path)))
    const stale = (listed ?? []).flatMap((one) => {
      const was = heldFor(one.path)?.stamp
      if (!one.stamp) return [{ path: one.path }]
      return unchanged(was, one.stamp)
        ? []
        : [{ ...one, stamp: { ...one.stamp, ctime: one.stamp.ctime ?? was?.ctime ?? one.stamp.mtime } }]
    })
    const seen = new Set((listed ?? all?.notes ?? []).map((one) => told.keyOf(back.path(one.path))))
    const lost = how.only ? [] : [...entries].flatMap(([key, { path }]) => (seen.has(key) ? [] : [{ path }]))
    const rows: OnDisk[] = [...stale, ...lost]
    const reads = await readEach(root, rows)
    const gone = lost.flatMap(({ path }, at) => (reads[stale.length + at] === 'gone' ? [path] : []))
    const got = reads.flatMap((one, at) =>
      one !== 'gone' && (one.read || (rows[at]?.stamp && !heldFor(one.note.path))) ? [one.note] : [],
    )
    const missing = beside ? await missingOf(told, root, beside) : []
    gone.push(...missing.flatMap(({ path, left }) => (left === 'gone' ? [path] : [])))
    const kept = [...lost, ...missing].filter(({ path }) => !gone.includes(path))
    const owned = await Promise.all(kept.map(({ path }) => isOwnFile(insideSpace(root, path))))
    const led = kept.flatMap(({ path }, at) => (owned[at] === false ? [path] : []))
    const notes = [...(all?.notes ?? []), ...got].map(back.note)
    const news = notes.flatMap((one) => {
      const was = told.notes.get(one.path)
      if (sameNote(was, one)) return []
      return [was ? { ...one, path: was.path, name: was.name } : one]
    })
    const away = how.only ? undefined : [...(all?.away?.map(back.path) ?? told.awayBut(every ?? [])), ...led]
    return { notes: news, files: beside ?? [], gone, ...(away && { away }) }
  })
  return all
}
async function missingOf(told: Told, root: string, found: readonly string[]) {
  const there = new Set(found.map((path) => told.keyOf(path)))
  const missing = told.files.list().filter((path) => !there.has(told.keyOf(path)))
  return Promise.all(missing.map(async (path) => ({ path, left: await onDisk(insideSpace(root, path)) })))
}
async function listedIn(root: string): Promise<OnDisk<Marked>[] | null> {
  const asked = isNative
    ? stampedIn(root)
    : needPort('backend.web').invoke<OnDisk<Marked>[] | null>('list_stamps', { root })
  const all = await asked.catch(quietly)
  return (
    all?.flatMap((one) => {
      const relative = within(root, one.path)
      return relative && !isHiddenPath(relative) ? [{ ...one, path: relative }] : []
    }) ?? null
  )
}
async function stampedIn(root: string): Promise<OnDisk<Marked>[] | null> {
  if (keptShaped(root)) return null
  const { scanSpace } = await import('../../crate/src/api')
  return (await scanSpace(root)).flatMap(({ path, dir, size, mtime, mark }) =>
    dir ? [] : [{ path, stamp: { size, mtime, ...(mark ? { mark } : {}) } }],
  )
}
async function readEach(
  root: string,
  rows: readonly OnDisk[],
): Promise<({ note: ScannedNote; read: boolean } | 'gone')[]> {
  const scan = await scanner()
  const read = async ({ path, stamp }: OnDisk): Promise<{ note: ScannedNote; read: boolean } | 'gone'> => {
    const got = await look(insideSpace(root, path))
    if (got.kind === 'gone') return 'gone'
    const note = scan(path, got.kind === 'text' ? got.text : '')
    const read = got.kind === 'text'
    const opened = got.kind === 'text' || got.token !== undefined
    return { note: { ...note, ...(read ? {} : { bare: false }), ...(opened && stamp ? { stamp } : {}) }, read }
  }
  return Promise.all(rows.map(read))
}
function readAfter(told: Told, was: string, now: string): boolean {
  const held = (top: string) => {
    const under = (path: string) => path === top || path.startsWith(`${top}/`)
    return told.notes.list().some((one) => under(one.path)) || told.files.list().some(under)
  }
  return held(now) && !held(was)
}
const encoder = new TextEncoder()
const bytesOf = (text: string): number => encoder.encode(text).length
async function stampOf(path: string, content: string): Promise<Stamp | null> {
  const read = await readDisk('file_stamp', { path }).catch(quietly)
  if (read?.kind !== 'there') return null
  const { modified: mtime, created } = read.value
  return { size: bytesOf(content), mtime, ctime: created }
}
const isBeside = (path: string): boolean => !isMarkdownPath(path) && !path.endsWith(PDF_SIDECAR)
export const nothing = () => Promise.resolve(null)
function heldAs(path: string): 'note' | 'plane' | 'web' | 'elsewhere' | 'file' {
  if (isMarkdownPath(path)) return 'note'
  if (isPlaneTarget(path)) return 'plane'
  if (isWebTarget(path)) return 'web'
  if (isChatTarget(path) || isTermTarget(path)) return 'elsewhere'
  return 'file'
}
async function heldBy(root: string, words: string, most: number): Promise<Hit[]> {
  const query = parseQuery(`"${words.replace(/(["\\])/g, '\\$1')}"`)
  const answer = await services().search(root, query, most, workspaceNotes().leftOut(root))
  return answer.ended === 'whole' ? answer.hits : answer.some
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
export const links = new Links()
export const spaceLinks = (): Links => new Links()
