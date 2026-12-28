import { imageResolver } from '../images'
import { syntaxTree } from '@codemirror/language'
import type { SyntaxNode, Tree } from '@lezer/common'
import {
  type ChangeDesc,
  type EditorState,
  type Range,
  type SelectionRange,
  StateEffect,
  StateField,
  type Text,
  type Transaction,
} from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, type WidgetType } from '@codemirror/view'
import { isWritten } from '../block/span'
import { isExternal } from '../external'
import { fenceCode, fenceLanguage } from '../fence'
import { given } from '../given'
import { mathsOf } from '../markdown/maths'
import type { Span } from '../nodes'
import { readChart } from '@orden/markdown/chart-read'
import { ANSWERED_LANGUAGES } from '@orden/markdown/diagrams'
import { htmlBlockCard } from '@orden/markdown/html-block'
import { leadOf } from '@orden/markdown/lead'
import { iframeCard } from '@orden/markdown/web-embed'
import { type EmbedKind, embedKind } from '@orden/markdown/links'
import { coverOf } from '@orden/markdown/cover'
import { CoverWidget } from './cover'
import { keptCover, keptCoverChanged } from './kept-cover'
import { drawnAsLink, embedOfBlock, embedWidget } from '../wikilink/embed'
import { trustChanged, trustsMarkup } from '../markup'
import { noteIndex, type NoteIndex } from '../wikilink/notes'
import { type Place, placeOf, selectedOver, standsAlone, tableWrite } from '../table/navigation'
import { parseLedTable } from '../table/model'
import { TableWidget } from '../table/widget'
import { dragging } from './dragging'
import { caretTaken, noReveal, overlaps } from './reveal'
import {
  BaseWidget,
  ChartWidget,
  DiagramWidget,
  type Gaps,
  labelOf,
  MathWidget,
  QueryWidget,
  RENDERED_LANGUAGES,
} from './render'
import { headings, TocWidget } from './toc'
import { WebEmbedWidget } from './web'

export const numberEquations = given(false)
const TOC_MAX = 16
const MEDIA: ReadonlySet<EmbedKind | null> = new Set<EmbedKind>(['image', 'audio', 'video'])
const mathIn = (doc: Text, node: SyntaxNode): string => mathsOf((from, to) => doc.sliceString(from, to), node).tex
interface Equations {
  numbers: ReadonlyMap<number, number>
  labels: ReadonlyMap<string, number>
}
const UNNUMBERED: Equations = { numbers: new Map(), labels: new Map() }
const counted = new WeakMap<Text, { tree: Tree; equations: Equations }>()
export function equationsOf(state: EditorState): Equations {
  if (!state.facet(numberEquations)) return UNNUMBERED
  const tree = syntaxTree(state)
  const known = counted.get(state.doc)
  if (known?.tree === tree) return known.equations
  const numbers = new Map<number, number>()
  const labels = new Map<string, number>()
  let counter = 0
  tree.iterate({
    enter: (node) => {
      if (node.name !== 'BlockMath') return node.type.is('Block')
      counter += 1
      numbers.set(node.from, counter)
      const label = labelOf(mathIn(state.doc, node.node))
      if (label !== undefined) labels.set(label, counter)
      return false
    },
  })
  const equations = { numbers, labels }
  counted.set(state.doc, { tree, equations })
  return equations
}
function holdsEquations(tree: Tree, from: number, to: number): boolean {
  let found = false
  tree.iterate({
    from,
    to,
    enter: (node) => {
      found ||= node.name === 'BlockMath'
      return !found && node.type.is('Block')
    },
  })
  return found
}
interface Blocks {
  decorations: DecorationSet
  spans: readonly Span[]
  toc: boolean
  chosen: boolean
}
interface Scanned {
  ranges: Range<Decoration>[]
  spans: Span[]
  toc: boolean
}
function drawnAt(place: Place, widget: WidgetType, from: number, span: Span): Range<Decoration> {
  return place === 'box'
    ? Decoration.replace({ widget }).range(from, span.to)
    : Decoration.replace({ widget, block: true }).range(span.from, span.to)
}
const FORMULA_OPENS = /^[\s>]*\$\$/
function gapsAround(state: EditorState, { from, to }: Span): Gaps {
  const first = state.doc.lineAt(from)
  const after = state.doc.lineAt(to).number + 1
  return {
    above: isWritten(state, first.number - 1) && !leadOf(first.text).marker,
    below: isWritten(state, after) && !FORMULA_OPENS.test(state.doc.line(after).text),
  }
}
function scan(state: EditorState, reveals: boolean, region: Span, equations: Equations, out: Scanned) {
  const { ranges, spans } = out
  const doc = state.doc
  const kept = keptCover(state)
  const wholeLines = (from: number, to: number) => ({
    from: doc.lineAt(from).from,
    to: doc.lineAt(to).to,
  })
  const found = (from: number, to: number) => {
    const span = wholeLines(from, to)
    spans.push(span)
    return { ...span, revealed: reveals && overlaps(state, span.from, span.to) }
  }
  if (kept && region.from === 0) {
    ranges.push(
      Decoration.widget({
        widget: new CoverWidget(kept, state.facet(imageResolver)(kept.src)),
        block: true,
        side: -1,
      }).range(0),
    )
  }
  syntaxTree(state).iterate({
    from: region.from,
    to: region.to,
    enter: (node) => {
      if (node.to < region.from || node.from > region.to) return false
      switch (node.name) {
        case 'BlockMath': {
          const span = found(node.from, node.to)
          if (span.revealed) return false
          const widget = new MathWidget(
            mathIn(doc, node.node),
            true,
            equations.numbers.get(node.from),
            equations.labels,
            gapsAround(state, span),
          )
          ranges.push(
            standsAlone(state, node.from)
              ? Decoration.replace({ widget, block: true }).range(span.from, span.to)
              : Decoration.replace({ widget }).range(node.from, node.to),
          )
          return false
        }
        case 'FrontMatter': {
          const span = found(node.from, node.to)
          const cover = kept ? null : coverOf(doc.sliceString(node.from, node.to))
          if (cover) {
            ranges.push(
              Decoration.widget({
                widget: new CoverWidget(cover, state.facet(imageResolver)(cover.src)),
                block: true,
                side: -1,
              }).range(span.from),
            )
          }
          return false
        }
        case 'FencedCode': {
          const place = placeOf(state, node.from)
          if (!place) return true
          const span = found(node.from, node.to)
          const language = fenceLanguage(state, node.node)
          if (!RENDERED_LANGUAGES.has(language)) return false
          if (span.revealed) return false
          const code = fenceCode(state, node.node)
          if (language === 'chart' && readChart(code) === null) return false
          const index = state.facet(noteIndex)
          if (ANSWERED_LANGUAGES.has(language) && !index.query) return false
          if (language === 'base' && !index.mountBase) return false
          ranges.push(drawnAt(place, widgetFor(language, code, index), node.from, span))
          return false
        }
        case 'Paragraph': {
          const last = doc.lineAt(node.to).number
          for (let number = doc.lineAt(node.from).number; number <= last; number++) {
            const line = doc.line(number)
            const start = line.from + leadOf(line.text).indent
            const place = placeOf(state, start) ?? 'lines'
            const embed = embedOfBlock(state, start, line.to)
            if (embed && !MEDIA.has(embedKind(embed.target)) && !drawnAsLink(state, embed)) {
              const span = found(line.from, line.to)
              if (!span.revealed) ranges.push(drawnAt(place, embedWidget(state, embed), start, span))
              continue
            }
            if (line.to - start > TOC_MAX || !/\[toc\]/i.test(line.text)) continue
            const span = found(line.from, line.to)
            if (!/^\[toc\]\s*$/i.test(state.doc.sliceString(start, line.to))) continue
            out.toc = true
            if (span.revealed) continue
            ranges.push(drawnAt(place, new TocWidget(headings(state)), start, span))
          }
          return false
        }
        case 'HTMLBlock': {
          if (!standsAlone(state, node.from)) return false
          const text = doc.sliceString(node.from, node.to)
          const card = (trustsMarkup(state) ? htmlBlockCard(text) : null) ?? frameOverLines(text)
          if (card === null) return false
          const span = found(node.from, node.to)
          if (span.revealed) return false
          ranges.push(Decoration.replace({ widget: new WebEmbedWidget(card), block: true }).range(span.from, span.to))
          return false
        }
        case 'Table': {
          const place = placeOf(state, node.from)
          if (!place) return true
          const span = found(node.from, node.to)
          if (span.revealed && !selectedOver(state, span)) return true
          const widget = new TableWidget(doc.sliceString(span.from, span.to), !state.readOnly)
          ranges.push(drawnAt(place, widget, node.from, span))
          return false
        }
        default:
          return node.type.is('Block')
      }
    },
  })
}
const FRAME_CLOSED = /<\/iframe\s*>/i
function frameOverLines(text: string): string | null {
  const closed = FRAME_CLOSED.exec(text)
  const end = closed ? closed.index + closed[0].length : text.length
  const frame = text.slice(0, end)
  if (!frame.includes('\n') || text.slice(end).trim()) return null
  return iframeCard(closed ? frame : text)
}
function chosenFor(state: EditorState, reveals: boolean, spans: readonly Span[]) {
  const wholeNoteParsed = syntaxTree(state).length === state.doc.length
  return reveals || (wholeNoteParsed && !crosses(spans, state.selection.ranges))
}
function buildBlocks(state: EditorState, reveals = true): Blocks {
  const out: Scanned = { ranges: [], spans: [], toc: false }
  scan(state, reveals, { from: 0, to: state.doc.length }, equationsOf(state), out)
  return {
    decorations: Decoration.set(out.ranges, true),
    spans: out.spans,
    toc: out.toc,
    chosen: chosenFor(state, reveals, out.spans),
  }
}
interface Placed extends Span {
  tree: Tree
}
function childrenOf(tree: Tree, at: number, out: Placed[] = []): Placed[] {
  tree.children.forEach((child, index) => {
    if (!('children' in child)) return
    const from = at + (tree.positions[index] ?? 0)
    if (child.type.isAnonymous) childrenOf(child, from, out)
    else out.push({ tree: child, from, to: from + child.length })
  })
  return out
}
function readAgain({ startState, state, changes }: Transaction): Span[] {
  const out: Span[] = []
  const compare = (old: Placed, now: Placed) => {
    const gone = childrenOf(old.tree, old.from)
    const made = childrenOf(now.tree, now.from)
    const start = made.findIndex(({ tree }, at) => tree !== gone[at]?.tree)
    const first = start < 0 ? made.length : start
    while (made.length > first && gone.length > first && made.at(-1)?.tree === gone.at(-1)?.tree) {
      made.pop()
      gone.pop()
    }
    const left = new Map(gone.slice(first).map((one) => [one.tree, one]))
    const fresh = made.slice(first).filter(({ tree }) => !left.delete(tree))
    const holders = [...left.values()].filter(({ tree }) => HOLDERS.has(tree.type.name)).slice(0, MOST_SETTLED)
    const was = new Map(holders.map((one) => [changes.mapPos(one.from, -1), one]))
    for (const one of fresh) {
      const before = was.get(one.from)
      if (before?.tree.type === one.tree.type && left.delete(before.tree)) compare(before, one)
      else out.push({ from: one.from, to: one.to })
    }
    for (const { from, to } of fewer([...left.values()]))
      out.push({ from: changes.mapPos(from, -1), to: changes.mapPos(to, 1) })
  }
  const top = (tree: Tree) => ({ tree, from: 0, to: tree.length })
  compare(top(syntaxTree(startState)), top(syntaxTree(state)))
  return out
}
function merged(regions: Span[]): Span[] {
  const sorted = [...regions].sort((one, other) => one.from - other.from)
  const out: Span[] = []
  for (const region of sorted) {
    const last = out[out.length - 1]
    if (last && region.from <= last.to + 1) last.to = Math.max(last.to, region.to)
    else out.push({ ...region })
  }
  return out
}
function touching(regions: readonly Span[], from: number, to: number): Span | null {
  let low = 0
  let high = regions.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((regions[middle]?.to ?? to) < from) low = middle + 1
    else high = middle
  }
  const near = regions[low]
  return near !== undefined && near.from <= to ? near : null
}
const touched = (regions: readonly Span[], from: number, to: number) => touching(regions, from, to) !== null
const MOST_SETTLED = 64
const HOLDERS = new Set(['BulletList', 'OrderedList', 'ListItem', 'Blockquote'])
function withNeighbourLines(doc: Text, from: number, to: number): Span {
  const first = doc.lineAt(from)
  const last = doc.lineAt(to)
  return {
    from: first.number > 1 ? doc.line(first.number - 1).from : first.from,
    to: last.number < doc.lines ? doc.line(last.number + 1).to : last.to,
  }
}
function fewer(wanted: readonly Span[]): readonly Span[] {
  if (wanted.length <= MOST_SETTLED) return wanted
  let from = Infinity
  let to = -Infinity
  for (const one of wanted) {
    from = Math.min(from, one.from, one.to)
    to = Math.max(to, one.from, one.to)
  }
  return [{ from, to }]
}
function rebuiltAround(value: Blocks, transaction: Transaction, chosen: boolean): Blocks | null {
  const state = transaction.state
  const oldTree = syntaxTree(transaction.startState)
  const newTree = syntaxTree(state)
  const changes = transaction.changes
  const oldEnd = changes.mapPos(oldTree.length, 1)
  const wanted =
    oldTree === newTree ? [] : readAgain(transaction).map(({ from, to }) => withNeighbourLines(state.doc, from, to))
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => wanted.push(withNeighbourLines(state.doc, fromB, toB)))
  if (oldEnd !== newTree.length) {
    const from = Math.min(oldEnd, newTree.length)
    wanted.push({ from: withNeighbourLines(state.doc, from, from).from, to: state.doc.length })
  }
  if (value.toc) {
    value.decorations.between(0, transaction.startState.doc.length, (from, to, decoration) => {
      if (!((decoration.spec as { widget?: unknown }).widget instanceof TocWidget)) return
      wanted.push({ from: changes.mapPos(from, -1), to: changes.mapPos(to, 1) })
    })
  }
  const was = transaction.startState.selection.ranges
  const now = state.selection.ranges
  const spans = mapSpans(value.spans, changes)
  spans.forEach((span, at) => {
    const before = value.spans[at]
    if ((before && crosses([before], was)) || crosses([span], now)) wanted.push(span)
  })
  const regions = merged(wanted)
  const first = regions[0]
  const last = regions[regions.length - 1]
  if (!first || !last) return { ...value, spans, chosen }
  if (oldTree !== newTree && state.facet(numberEquations)) {
    const back = changes.invertedDesc
    const renumbered = regions.some(
      ({ from, to }) =>
        holdsEquations(newTree, from, to) || holdsEquations(oldTree, back.mapPos(from, -1), back.mapPos(to, 1)),
    )
    if (renumbered) return null
  }
  const out: Scanned = { ranges: [], spans: [], toc: value.toc }
  for (const region of regions) {
    const found: Scanned = { ranges: [], spans: [], toc: false }
    scan(state, chosen, region, equationsOf(state), found)
    const mine = ({ from, to }: Span) => touching(regions, from, to) === region
    out.ranges.push(...found.ranges.filter(mine))
    out.spans.push(...found.spans.filter(mine))
    out.toc ||= found.toc
  }
  const kept = spans.filter((span) => !touched(regions, span.from, span.to))
  const all = [...kept, ...out.spans].sort((one, other) => one.from - other.from)
  return {
    decorations: value.decorations.map(changes).update({
      filter: (from, to) => !touched(regions, from, to),
      filterFrom: first.from,
      filterTo: last.to,
      add: out.ranges,
      sort: true,
    }),
    spans: all,
    toc: out.toc,
    chosen: chosenFor(state, chosen, all),
  }
}
function stillUnread(value: Blocks, { changes, state }: Transaction, chosen: boolean): Range<Decoration>[] {
  const read = syntaxTree(state).length
  const kept: Range<Decoration>[] = []
  if (read >= state.doc.length) return kept
  value.decorations.between(changes.invertedDesc.mapPos(read, -1), changes.length, (from, to, drawn) => {
    const start = changes.mapPos(from, 1)
    const span = { from: state.doc.lineAt(start).from, to: state.doc.lineAt(changes.mapPos(to, 1)).to }
    if (span.from < Math.max(read, (kept.at(-1)?.to ?? -1) + 1)) return
    if (chosen && overlaps(state, span.from, span.to) && !selectedOver(state, span)) return
    const { widget, block } = drawn.spec as { widget?: WidgetType; block?: boolean }
    if (!changes.touchesRange(from, to)) kept.push(drawn.range(start, changes.mapPos(to, 1)))
    else if (widget instanceof TableWidget) {
      const source = state.doc.sliceString(span.from, span.to)
      if (!parseLedTable(source) || !source.split('\n').every((line) => line.includes('|'))) return
      kept.push(drawnAt(block ? 'lines' : 'box', new TableWidget(source, !state.readOnly), start, span))
    }
  })
  return kept
}
function withUnread(built: Blocks, kept: Range<Decoration>[]): Blocks {
  if (!kept.length) return built
  const spans = kept.map(({ from, to }) => ({ from, to }))
  return {
    ...built,
    decorations: built.decorations.update({ filter: (from, to) => !touched(spans, from, to), add: kept, sort: true }),
    spans: [...built.spans.filter(({ from, to }) => !touched(spans, from, to)), ...spans],
  }
}
export const buildBlockDecorations = (state: EditorState): DecorationSet => buildBlocks(state).decorations
function widgetFor(language: string, code: string, index: NoteIndex) {
  if (language === 'chart') return new ChartWidget(code)
  if (ANSWERED_LANGUAGES.has(language)) return new QueryWidget(code, index, language)
  if (language === 'base') return new BaseWidget({ code }, index)
  return new DiagramWidget(code, language)
}
const crosses = (spans: readonly Span[], ranges: readonly SelectionRange[]) =>
  spans.some((span) => ranges.some((range) => range.from <= span.to && range.to >= span.from))
const mapSpans = (spans: readonly Span[], changes: ChangeDesc): Span[] =>
  spans.map((span) => ({
    from: changes.mapPos(span.from, 1),
    to: changes.mapPos(span.to, -1),
  }))
export function settingsChanged({ startState: before, state: after }: Pick<Transaction, 'startState' | 'state'>) {
  return (
    before.facet(noReveal) !== after.facet(noReveal) ||
    before.facet(numberEquations) !== after.facet(numberEquations) ||
    keptCoverChanged(before, after) ||
    before.facet(noteIndex) !== after.facet(noteIndex) ||
    trustChanged(before, after)
  )
}
export const openBlocksHere = StateEffect.define()
function swappedIn(transaction: Transaction): boolean {
  if (!transaction.docChanged) return false
  let kept = false
  transaction.changes.iterGaps((_from, _to, length) => {
    if (length > 0) kept = true
  })
  return !kept
}
export const blockDecorations = StateField.define<Blocks>({
  create: (state) => buildBlocks(state, false),
  update(value, transaction) {
    const moved =
      transaction.selection !== undefined && !transaction.startState.selection.eq(transaction.state.selection)
    const outside = isExternal(transaction)
    const typed = transaction.docChanged && !outside && !transaction.annotation(tableWrite)
    const chosen = value.chosen || typed || moved
    const drawn = (reveals: boolean, near?: Blocks | null) =>
      withUnread(near ?? buildBlocks(transaction.state, reveals), stillUnread(value, transaction, reveals))
    if (settingsChanged(transaction)) return drawn(chosen)
    if (transaction.effects.some((effect) => effect.is(openBlocksHere))) return drawn(true)
    if (outside && swappedIn(transaction)) return buildBlocks(transaction.state, false)
    const reparsed = syntaxTree(transaction.state) !== syntaxTree(transaction.startState)
    const held = transaction.state.field(dragging, false) === true
    if (transaction.startState.field(dragging, false) === true && !held) return drawn(chosen)
    if (!transaction.docChanged && !transaction.selection && !reparsed && !caretTaken(transaction)) return value
    if (!transaction.docChanged && !reparsed) {
      if (held) return chosen === value.chosen ? value : { ...value, chosen }
      const ranges = [...transaction.startState.selection.ranges, ...transaction.state.selection.ranges]
      if (!crosses(value.spans, ranges)) return value
    }
    return drawn(chosen, rebuiltAround(value, transaction, chosen))
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field).decorations),
  ],
})
