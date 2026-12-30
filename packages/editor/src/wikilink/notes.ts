import { type EditorState, type Extension, StateEffect, StateField } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import type { Source } from '@orden/contracts'
import {
  decodeFragment,
  decodeTarget,
  endsAs,
  foldName,
  isTabFile,
  type LinkKind,
  pageFragment,
  type Wikilink,
} from '@orden/markdown/links'
import { shownName } from '@orden/markdown/note-name'
import { folderOf, noteAt, noteNamed, partsFrom } from '@orden/markdown/resolve'
import { sought } from '@orden/markdown/words'
import { given } from '../given'
import type { LinkPress } from '../links'

export interface NoteRef {
  path: string
  name: string
  headings: readonly string[]
  blocks: readonly string[]
  aliases: readonly string[]
  archived?: boolean
}
export interface SpaceTag {
  tag: string
  notes: number
}
export interface FileDrawing {
  kind: 'pdf' | 'canvas'
  path: string
  page: number | null
}
export interface SpaceBlock {
  path: string
  line: number
  text: string
  id: string | null
}
export interface PersonOffered {
  id: string
  name: string
  face: () => Node
}
export interface PeopleHere {
  ids: readonly string[]
  offered: () => readonly PersonOffered[] | Promise<readonly PersonOffered[]>
  show: (id: string, at: Element) => void
}
export interface NoteIndex {
  notes: readonly NoteRef[]
  files: readonly string[]
  path: string | null
  dueReads?: 'deadline'
  tags?: readonly SpaceTag[] | undefined
  people?: PeopleHere | undefined
  searchBlocks?: ((text: string, most: number) => Promise<readonly SpaceBlock[]>) | undefined
  read: (path: string) => Promise<string | null>
  locked?: ((path: string) => boolean) | undefined
  query?: ((code: string, language?: string) => Promise<string | null>) | undefined
  pressRow?: ((target: EventTarget | null) => boolean) | undefined
  render?: ((source: string, path: string | null) => Promise<string>) | undefined
  drawFile?: ((card: HTMLElement, file: FileDrawing) => () => void) | undefined
  mountBase?: ((host: HTMLElement, ask: BaseAsk) => () => void) | undefined
}
export interface PlacedIndex extends NoteIndex {
  source: (path: string | null) => Source
}
export type BaseAsk = { code: string } | { target: string; view: string | null }
const EMPTY: PlacedIndex = {
  notes: [],
  files: [],
  path: null,
  source: () => 'names',
  read: () => Promise.resolve(null),
}
export const noteIndex = given(EMPTY)
export const sourceHere = (state: EditorState): Source => state.facet(noteIndex).source(null)
const setIndex = StateEffect.define<PlacedIndex>()
const indexField = StateField.define<PlacedIndex>({
  create: () => EMPTY,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setIndex)) return effect.value
    return value
  },
  provide: (field) => noteIndex.from(field),
})
export const noteIndexExtension = (index: PlacedIndex | undefined): Extension => indexField.init(() => index ?? EMPTY)
export const noteIndexEffect = (index: PlacedIndex): StateEffect<unknown> => setIndex.of(index)
export function setNoteIndex(view: EditorView, index: PlacedIndex) {
  view.dispatch({ effects: setIndex.of(index) })
}
export interface NoteJump {
  path: string | null
  target: string
  heading: string | null
  block: string | null
  page: number | null
  kind?: LinkKind
}
export type NoteOpener = (jump: NoteJump, press?: LinkPress) => void
export const noteOpener = given<NoteOpener>(() => undefined)
export interface LinkWrite {
  name: string
  markdown?: string | null
  path?: string | null
  from?: string | null
  fragment?: string | null
  shown?: string | null
  file?: string | null
}
export const blockNamer = given<(path: string, line: number) => Promise<string | null>>(() => Promise.resolve(null))
export const linkWriter = given<(target: LinkWrite) => string>(wikilinkFor)
function wikilinkFor(target: LinkWrite): string {
  const inner = target.fragment ? `${target.name}#${target.fragment}` : target.name
  return `[[${inner}${target.shown ? `|${target.shown}` : ''}]]`
}
export function fuzzy(text: string, needle: string): boolean {
  if (!needle) return true
  const folded = sought(text)
  let at = 0
  for (const character of needle) {
    at = folded.indexOf(character, at)
    if (at === -1) return false
    at++
  }
  return true
}
function targetOf(folded: string): { wanted: string; anchored: boolean } {
  const anchored = folded.startsWith('/')
  return { wanted: anchored ? folded.slice(1) : folded, anchored }
}
export const resolveNote = (index: NoteIndex, target: string): NoteRef | null =>
  noteNamed(index.notes, index.path, target)
export function shortestReaching(path: string, reaches: (written: string) => boolean): string {
  const parts = path.split('/')
  for (let from = parts.length - 1; from >= 0; from--) {
    const written = parts.slice(from).join('/')
    if (reaches(written)) return written
  }
  return `/${path}`
}
export const resolveRelative = (index: NoteIndex, target: string): NoteRef | null =>
  noteAt(index.notes, index.path, target)
export function spacePathOf(index: NoteIndex, written: string): string {
  return partsFrom(index.path, written).join('/')
}
const LINK_MARKS = /[#|[\]^]/
const fileNameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export function fileLinkName(index: NoteIndex, path: string): string {
  const name = fileNameOf(path)
  const shared = index.files.some(
    (other) => foldName(other) !== foldName(path) && foldName(fileNameOf(other)) === foldName(name),
  )
  return shared && path && !LINK_MARKS.test(path) ? path : name
}
export function resolveFile(index: NoteIndex, target: string, kind: LinkKind): string | null {
  const written = target.trim().replace(/\\/g, '/')
  if (kind !== 'markdown') return fileAt(index, written)
  return (
    fileAt(index, `/${partsFrom(index.path, target).join('/')}`) ??
    (/^\.{0,2}\//.test(written) ? null : (fileAt(index, `/${written}`) ?? fileAt(index, written)))
  )
}
function fileAt(index: NoteIndex, target: string): string | null {
  const { wanted, anchored } = targetOf(foldName(target))
  if (!wanted) return null
  const here = index.path === null ? null : folderOf(index.path)
  const found = index.files.filter((path) => {
    const held = foldName(path)
    return held === wanted || (!anchored && held.endsWith(`/${wanted}`))
  })
  const beside = (path: string) => (folderOf(path) === here ? 0 : 1)
  const respelled = (path: string) => (endsAs(path, target) ? 0 : 1)
  return (
    [...found].sort(
      (one, other) =>
        beside(one) - beside(other) ||
        one.split('/').length - other.split('/').length ||
        respelled(one) - respelled(other) ||
        (one < other ? -1 : 1),
    )[0] ?? null
  )
}
export function resolveLink(index: NoteIndex, link: Wikilink, kind: LinkKind): NoteRef | null {
  if (!link.target) return null
  return kind === 'markdown' ? resolveRelative(index, link.target) : resolveNote(index, link.target)
}
export function resolves(index: NoteIndex, link: Wikilink, kind: LinkKind): boolean {
  if (!link.target) return true
  if (isTabFile(link.target)) return resolveFile(index, link.target, kind) !== null
  return resolveLink(index, link, kind) !== null
}
export function archivedLink(index: NoteIndex, link: Wikilink, kind: LinkKind): boolean {
  if (!link.target || isTabFile(link.target)) return false
  return resolveLink(index, link, kind)?.archived === true
}
export function jumpFor(index: NoteIndex, link: Wikilink, kind: LinkKind): NoteJump {
  if (link.target && isTabFile(link.target)) {
    return {
      path: resolveFile(index, link.target, kind),
      target: link.target,
      heading: null,
      block: null,
      page: pageFragment(link.heading),
      kind,
    }
  }
  if (!link.target) {
    return {
      path: index.path,
      target: '',
      heading: link.heading,
      block: link.block,
      page: null,
      kind,
    }
  }
  const note = resolveLink(index, link, kind)?.path ?? null
  const file = note === null ? resolveFile(index, link.target, kind) : null
  return {
    path: note ?? file,
    target: link.target,
    heading: file === null ? link.heading : null,
    block: file === null ? link.block : null,
    page: null,
    kind,
  }
}
export function jumpForHref(index: NoteIndex, href: string, wiki: boolean, makes = false): NoteJump | null {
  const hash = href.indexOf('#')
  const target = decodeTarget(hash === -1 ? href : href.slice(0, hash))
  const said = hash === -1 ? null : decodeFragment(href.slice(hash + 1)) || null
  if (!target) return null
  if (isTabFile(target)) {
    const path = wiki ? target : resolveFile(index, target, 'markdown')
    return path === null ? null : { path, target, heading: null, block: null, page: pageFragment(said) }
  }
  const found = wiki ? { path: target } : (resolveRelative(index, target) ?? resolveNote(index, target))
  if (!found && !makes) return null
  const block = said?.startsWith('^') ? said.slice(1) : null
  const at = { target, heading: block === null ? said : null, block, page: null }
  return found ? { path: found.path, ...at } : { path: null, ...at, kind: 'markdown' }
}
const MARKDOWN_NAME = /\.(md|markdown|mdown|mkd)$/i
const shownFile = (path: string): string => shownName(path.slice(path.lastIndexOf('/') + 1))
export const shownNote = (note: NoteRef): string => shownFile(note.path).normalize('NFC')
export function shownTarget(link: Wikilink, path: string | null): string {
  const name = link.target && path !== null ? shownFile(path) : link.target
  if (link.block !== null) return `${name}#^${link.block}`
  return link.heading === null ? name : `${name}#${link.heading}`
}
export function nameFor(index: NoteIndex, note: NoteRef): string {
  const own = MARKDOWN_NAME.exec(note.path)?.[0] ?? ''
  const spelled = (written: string) => (isTabFile(written) ? `${written}${own}` : written)
  const opened = index.files.includes(note.path)
  const reaches = (written: string) =>
    (opened && isTabFile(written) ? resolveFile(index, written, 'wikilink') : resolveNote(index, written)?.path) ===
    note.path
  const name = spelled(note.name)
  if (reaches(name)) return name.normalize('NFC')
  const parts = note.path.replace(MARKDOWN_NAME, '').split('/')
  for (let from = parts.length - 1; from >= 0; from--) {
    const written = spelled(parts.slice(from).join('/'))
    if (reaches(written)) return written.normalize('NFC')
  }
  const fromTop = spelled(`/${parts.join('/')}`)
  return (reaches(fromTop) ? fromTop : name).normalize('NFC')
}
export function about(index: NoteIndex, note: NoteRef): LinkWrite {
  const markdown = shortestReaching(note.path, (written) => resolveRelative(index, written)?.path === note.path)
  return { name: nameFor(index, note), markdown, path: note.path, from: index.path }
}
export function linkNameAt(state: EditorState, path: string): string | null {
  const index = state.facet(noteIndex)
  const note = index.notes.find((one) => one.path === path)
  return note ? nameFor(index, note) : null
}
