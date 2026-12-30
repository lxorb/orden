import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import { MapMode, StateEffect, StateField } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { headingWords } from '@orden/markdown/sections'
import { isHeading } from '@orden/markdown/lead'
import { headingText, type Row, rowsOf } from '@orden/markdown/links'
import { blocksOf } from '@orden/markdown/note-blocks'
import { matterEdits } from '@orden/markdown/matter-edits'
import { sought } from '@orden/markdown/words'
import { inCode } from '../code'
import { bestShown } from './best-shown'
import {
  blockNamer,
  about,
  fuzzy,
  type LinkWrite,
  linkWriter,
  type NoteIndex,
  nameFor,
  noteIndex,
  type NoteRef,
  resolveNote,
  shownNote,
  type SpaceBlock,
} from './notes'

function opened(view: EditorView, from: number): number {
  const line = view.state.doc.lineAt(from)
  const at = view.state.doc.sliceString(line.from, from).lastIndexOf('[[')
  return at === -1 ? from : line.from + at
}
const MOST_SHOWN = 40
const LEAST_SEARCHED = 2
const MARKER = 2
const MARKDOWN = /\.(md|markdown|mdown|mkd)$/i
const typing = (context: CompletionContext) => context.matchBefore(/\[\[[^[\]\n]*/)
const REST_OF_LINK = /^([^[\]\n]*)\]\]/
const insert = (linkTo: () => LinkWrite) => (view: EditorView, _completion: Completion, from: number, to: number) => {
  const target = linkTo()
  const start = opened(view, from)
  const line = view.state.doc.lineAt(to)
  const rest = REST_OF_LINK.exec(view.state.doc.sliceString(to, line.to))?.[1] ?? null
  const kept = rest === null ? '' : keptOf(rest, !!target.fragment)
  const fragment = target.fragment ?? (kept.startsWith('#') ? headingOf(kept) : null)
  const shown = target.shown ?? shownOf(kept)
  const linked = view.state.facet(linkWriter)({
    ...target,
    fragment,
    ...(shown ? { shown } : {}),
  })
  const wiki = linked.startsWith('[[') && linked.endsWith(']]')
  const bar = linked.lastIndexOf('|')
  const inTable = wiki && bar !== -1 && kept.includes('\\|')
  const written = inTable ? `${linked.slice(0, bar)}\\${linked.slice(bar)}` : linked
  const end = rest === null ? to : to + rest.length + 2
  const text = view.state.doc.toString()
  const changes = matterEdits(text, [{ from: start, to: end, insert: written }])
  const { from: opens, to: closes, insert } = changes[0] ?? { from: start, to: end, insert: written }
  const after = text.slice(end, closes).replace(/["']$/, '')
  const at = after ? insert.lastIndexOf(after) : insert.length
  view.dispatch({
    changes,
    selection: { anchor: opens + (at === -1 ? insert.length : at) },
    userEvent: 'input.complete',
  })
}
function keptOf(rest: string, fragmentChosen: boolean): string {
  const marks = fragmentChosen ? ['|'] : ['#', '|']
  const at = marks
    .map((mark) => rest.indexOf(mark))
    .filter((one) => one !== -1)
    .reduce((first, one) => Math.min(first, one), rest.length)
  return rest.slice(rest[at] === '|' && rest[at - 1] === '\\' ? at - 1 : at)
}
const ESCAPED_BAR = /\\(?=\|)/g
function headingOf(written: string): string | null {
  const kept = written.replace(ESCAPED_BAR, '')
  const bar = kept.indexOf('|')
  const heading = (bar === -1 ? kept : kept.slice(0, bar)).slice(1)
  return heading || null
}
function shownOf(written: string): string | null {
  const kept = written.replace(ESCAPED_BAR, '')
  const bar = kept.indexOf('|')
  return bar === -1 ? null : kept.slice(bar + 1) || null
}
export function offeredBlocks(source: string) {
  const rows = rowsOf(source)
  return blocksOf(source).filter((block) => block.text !== '' && !rows[block.line]?.hidden)
}
function folderOf(path: string): string | undefined {
  const at = path.lastIndexOf('/')
  return at === -1 ? undefined : path.slice(0, at)
}
export interface NoteRow extends Completion {
  path: string
}
interface Fit {
  label: string
  note: NoteRef
  alias?: boolean
}
function fitting(index: NoteIndex, needle: string, fits: (note: NoteRef) => Fit[]): Fit[] {
  const found: Fit[] = []
  for (const note of index.notes) {
    found.push(...fits(note))
    if (!needle && found.length > MOST_SHOWN) break
  }
  return bestShown(found, needle, MOST_SHOWN)
}
function namesOf(note: NoteRef, needle: string): Fit[] {
  const fits = (name: string) => (note.archived ? sought(name) === needle : sought(name).includes(needle))
  const aliases = note.aliases.filter((alias) => alias.trim() && fits(alias))
  const named = fits(note.name) || (!note.archived && (aliases.length > 0 || sought(note.path).includes(needle)))
  return [
    ...(named ? [{ label: note.name.normalize('NFC'), note }] : []),
    ...aliases.map((label) => ({ label, note, alias: true })),
  ]
}
function noteRow(index: NoteIndex, { label, note, alias }: Fit): NoteRow {
  const shown = shownNote(note)
  const row = { label, path: note.path, type: 'text' }
  if (alias) {
    const target = () =>
      resolveNote(index, label)?.path === note.path
        ? { ...about(index, note), name: label, file: nameFor(index, note) }
        : { ...about(index, note), shown: label }
    return { ...row, detail: shown, apply: insert(target) }
  }
  const detail = note.archived ? 'Archived' : folderOf(note.path)
  return {
    ...row,
    ...(shown === label ? {} : { displayLabel: shown }),
    ...(detail === undefined ? {} : { detail }),
    apply: insert(() => about(index, note)),
  }
}
function noteOptions(index: NoteIndex, typed: string): NoteRow[] {
  const needle = sought(typed.trim())
  return fitting(index, needle, (note) => namesOf(note, needle)).map((one) => noteRow(index, one))
}
function headingLabel(heading: string): { label: string; displayLabel?: string } {
  const words = headingWords(heading)
  return words === heading ? { label: heading } : { label: heading, displayLabel: words }
}
function headingOptions(target: LinkWrite, note: NoteRef, typed: string): Completion[] {
  const needle = sought(typed.trim())
  return note.headings
    .filter((heading) => !needle || sought(heading).includes(needle))
    .slice(0, MOST_SHOWN)
    .map((heading) => ({
      ...headingLabel(heading),
      apply: insert(() => ({ ...target, fragment: heading })),
      type: 'keyword',
    }))
}
async function blockOptions(index: NoteIndex, target: LinkWrite, note: NoteRef, typed: string): Promise<Completion[]> {
  const source = await index.read(note.path)
  if (source === null) return []
  const needle = sought(typed.trim())
  const rows = rowsOf(source)
  return offeredBlocks(source)
    .filter((block) => !needle || sought(block.text).includes(needle))
    .slice(0, MOST_SHOWN)
    .map((block) => ({
      label: block.text,
      apply: linked(note.path, block.line, headingRow(rows[block.line]), block.id, target),
      type: 'property',
    }))
}
const headingRow = (row: Pick<Row, 'text' | 'shown' | 'code' | 'matter'> | undefined): string | null =>
  row && !row.code && !row.matter && isHeading(row.text) ? headingText(row.shown) : null
function linked(path: string, line: number, heading: string | null, id: string | null, target: LinkWrite) {
  if (id) return insert(() => ({ ...target, fragment: `^${id}` }))
  if (heading !== null) return insert(() => ({ ...target, fragment: heading }))
  return name(path, line, target)
}
interface Held {
  key: object
  from: number
  to: number
}
const holdTyped = StateEffect.define<Held>()
const dropTyped = StateEffect.define<object>()
const heldTyped = StateField.define<readonly Held[]>({
  create: () => [],
  update(held, transaction) {
    let kept: readonly Held[] = held
    if (transaction.docChanged) {
      kept = held.flatMap((one) => {
        const from = transaction.changes.mapPos(one.from, 1, MapMode.TrackDel)
        const to = transaction.changes.mapPos(one.to, -1, MapMode.TrackDel)
        return from === null || to === null ? [] : [{ ...one, from, to }]
      })
    }
    for (const effect of transaction.effects) {
      if (effect.is(holdTyped)) kept = [...kept, effect.value]
      else if (effect.is(dropTyped)) kept = kept.filter((one) => one.key !== effect.value)
    }
    return kept
  },
})
function held(view: EditorView, from: number, to: number): object {
  if (view.state.field(heldTyped, false) === undefined)
    view.dispatch({ effects: StateEffect.appendConfig.of(heldTyped) })
  const key = {}
  view.dispatch({ effects: holdTyped.of({ key, from, to }) })
  return key
}
function released(view: EditorView, key: object): Held | null {
  const found = view.state.field(heldTyped, false)?.find((one) => one.key === key) ?? null
  view.dispatch({ effects: dropTyped.of(key) })
  return found
}
const name =
  (path: string, line: number, target: LinkWrite) =>
  (view: EditorView, completion: Completion, from: number, to: number) => {
    const start = opened(view, from)
    const typed = view.state.doc.sliceString(start, to)
    const key = held(view, start, to)
    void view.state
      .facet(blockNamer)(path, line)
      .then((id) => {
        const now = released(view, key)
        if (!id || !now || view.state.doc.sliceString(now.from, now.to) !== typed) return
        const shift = now.from - start
        insert(() => ({ ...target, fragment: `^${id}` }))(view, completion, from + shift, to + shift)
      })
      .catch(() => undefined)
  }
function fragments(index: NoteIndex, needle: string, of: (note: NoteRef) => readonly string[]): NoteRow[] {
  const fits = (note: NoteRef) =>
    note.archived
      ? []
      : of(note)
          .filter((fragment) => fuzzy(fragment, needle))
          .map((label) => ({ label, note }))
  return fitting(index, needle, fits).map(({ label, note }) => ({
    label,
    path: note.path,
    detail: shownNote(note),
    apply: insert(() => ({ ...about(index, note), fragment: label })),
  }))
}
const spaceHeadings = (index: NoteIndex, typed: string): NoteRow[] =>
  fragments(index, sought(typed.trim()), (note) => note.headings).map((row) => ({
    ...row,
    ...headingLabel(row.label),
    type: 'keyword',
  }))
const namedBlocks = (index: NoteIndex, needle: string): NoteRow[] =>
  fragments(index, needle, (note) => note.blocks.map((id) => `^${id}`)).map((row) => ({
    ...row,
    type: 'property',
    boost: 1,
  }))
async function foundHeading(index: NoteIndex, block: SpaceBlock): Promise<string | null> {
  if (!isHeading(block.text)) return null
  const source = await index.read(block.path).catch(() => null)
  return source === null
    ? headingText(block.text)
    : headingRow(rowsOf(source)[block.line] ?? { text: block.text, shown: block.text, code: null, matter: false })
}
function foundBlock(index: NoteIndex, block: SpaceBlock, heading: string | null): Completion {
  const note = index.notes.find((one) => one.path === block.path)
  const target: LinkWrite = note
    ? about(index, note)
    : { name: block.path.replace(MARKDOWN, ''), path: block.path, from: index.path }
  return {
    label: block.text,
    ...(note ? { detail: shownNote(note) } : {}),
    apply: linked(block.path, block.line, heading, block.id, target),
    type: 'property',
  }
}
async function foundBlocks(
  index: NoteIndex,
  ids: readonly Completion[],
  found: readonly SpaceBlock[],
): Promise<Completion[]> {
  const rows = [...ids]
  const named = new Set(rows.map((row) => row.label))
  for (const block of found) {
    if (!block.text.trim()) continue
    if (block.path === index.path) continue
    if (block.id && named.has(`^${block.id}`)) continue
    rows.push(foundBlock(index, block, await foundHeading(index, block)))
    if (rows.length >= MOST_SHOWN) break
  }
  return rows
}
const offer = (from: number, options: Completion[]): CompletionResult | null =>
  options.length ? { from, options } : null
export function wikilinkCompletions(
  context: CompletionContext,
): CompletionResult | Promise<CompletionResult | null> | null {
  const typed = typing(context)
  if (!typed || inCode(context.state, typed.from)) return null
  const index = context.state.facet(noteIndex)
  const inner = typed.text.slice(2)
  const hash = inner.indexOf('#')
  const across = typed.from + 2 + MARKER
  if (inner.startsWith('##')) return offer(across, spaceHeadings(index, inner.slice(MARKER)))
  if (inner.startsWith('^^')) {
    const needle = sought(inner.slice(MARKER).trim())
    const ids = namedBlocks(index, needle)
    if (!index.searchBlocks || needle.length < LEAST_SEARCHED) return offer(across, ids)
    return index
      .searchBlocks(needle, MOST_SHOWN)
      .catch(() => [])
      .then((found) => foundBlocks(index, ids, found))
      .then((options) => offer(across, options))
  }
  if (hash === -1) {
    const found = offer(typed.from + 2, noteOptions(index, inner))
    return found && inner.includes('/') ? { ...found, filter: false } : found
  }
  const named = inner.slice(0, hash).trim()
  const note = named ? resolveNote(index, named) : (index.notes.find((one) => one.path === index.path) ?? null)
  if (!note) return null
  const after = inner.slice(hash + 1)
  const from = typed.from + 2 + hash + 1
  const target: LinkWrite = {
    name: named,
    path: note.path,
    from: index.path,
    file: nameFor(index, note),
  }
  if (!after.startsWith('^')) return offer(from, headingOptions(target, note, after))
  return blockOptions(index, target, note, after.slice(1)).then((options) => {
    const found = offer(from + 1, options)
    return found && options.length < MOST_SHOWN ? { ...found, validFor: /^[^[\]\n|^]*$/ } : found
  })
}
