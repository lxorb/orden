import {
  defaultKeymap,
  indentSelection,
  insertBlankLine,
  insertNewlineAndIndent,
  toggleBlockComment,
} from '@codemirror/commands'
import { deleteMarkupBackward, insertNewlineContinueMarkupCommand } from '@codemirror/lang-markdown'
import { ensureSyntaxTree, foldable, syntaxTree } from '@codemirror/language'
import {
  type EditorState,
  type Line,
  type Range,
  type SelectionRange,
  type StateCommand,
  type Text,
  Transaction,
} from '@codemirror/state'
import {
  type Decoration,
  type DecorationSet,
  type EditorView,
  type KeyBinding,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view'
import type { SyntaxNode, Tree } from '@lezer/common'

const covers = (tree: Tree, { doc }: EditorState, to: number): boolean =>
  tree.length >= doc.length || (tree.topNode.lastChild?.from ?? 0) > to
export const isRead = (state: EditorState, to: number): boolean => covers(syntaxTree(state), state, to)
export function readWithin(state: EditorState, ms: number): EditorState {
  ensureSyntaxTree(state, state.doc.length, ms)
  return state.update({}).state
}
export interface Span {
  from: number
  to: number
}
export function linesIn({ doc }: { doc: Text }, ranges: readonly Span[]): Line[] {
  const lines = new Map<number, Line>()
  for (const { from, to } of ranges) {
    for (let line = doc.lineAt(from); line.from <= to; line = doc.line(line.number + 1)) {
      lines.set(line.from, line)
      if (line.number === doc.lines) break
    }
  }
  return [...lines.values()]
}
export function keepingUnread(
  fresh: DecorationSet,
  drawn: DecorationSet,
  { state, changes }: ViewUpdate,
): DecorationSet {
  const read = syntaxTree(state).length
  if (read >= state.doc.length) return fresh
  const kept: Range<Decoration>[] = []
  const asLong = (from: number, to: number, { point }: Decoration) =>
    !point || from === to || changes.mapPos(to, -1) - changes.mapPos(from, 1) === to - from
  const inOneLine = (from: number, to: number) => to <= state.doc.lineAt(from).to
  const besideCaret = (from: number, to: number) =>
    state.selection.ranges.some((range) => range.from <= to && range.to >= from)
  const moved = drawn.update({ filter: asLong }).map(changes)
  moved.between(read, state.doc.length, (from, to, one) => {
    if (from < read) return
    if (!one.point || from === to || (inOneLine(from, to) && !besideCaret(from, to))) kept.push(one.range(from, to))
  })
  return fresh.update({ filter: (from) => from < read, add: kept, sort: true })
}
interface Sight {
  state: EditorState
  visible: readonly Span[]
  tree: Tree
  opens: (line: Line) => boolean
}
export function drawnAsRead(
  draw: (sight: Sight) => DecorationSet,
  moved: (update: ViewUpdate) => boolean = () => false,
) {
  const drawn = ({ state, visibleRanges: visible }: EditorView) =>
    draw({ state, visible, tree: syntaxTree(state), opens: ({ from, to }) => foldable(state, from, to) !== null })
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = drawn(view)
      }
      update(update: ViewUpdate) {
        const read = syntaxTree(update.startState) !== syntaxTree(update.state)
        if (moved(update)) this.decorations = drawn(update.view)
        else if (read || update.docChanged || update.viewportChanged)
          this.decorations = keepingUnread(drawn(update.view), this.decorations, update)
      }
    },
    { decorations: (plugin) => plugin.decorations },
  )
}
export function oncePerTree<Value extends object>(read: (state: EditorState, tree: Tree) => Value) {
  const known = new WeakMap<Tree, Value>()
  return (state: EditorState): Value => {
    const tree = syntaxTree(state)
    const value = known.get(tree) ?? read(state, tree)
    known.set(tree, value)
    return value
  }
}
const trees = new WeakMap<EditorState, Tree>()
export function treeTo(state: EditorState, to: number): Tree {
  const { length } = state.doc
  let tree = trees.get(state) ?? syntaxTree(state)
  for (let end = to; !covers(tree, state, to); end = 2 * end + 1000) {
    tree = ensureSyntaxTree(state, Math.min(end, length), Infinity) ?? tree
    trees.set(state, tree)
    if (end >= length) break
  }
  return tree
}
const caughtUp = new WeakMap<EditorState, EditorState>()
function readTo(state: EditorState, to: number): EditorState {
  const { length } = treeTo(state, to)
  const held = caughtUp.get(state) ?? state
  if (syntaxTree(held).length >= length) return held
  const read = state.update({ filter: false }).state
  caughtUp.set(state, read)
  return read
}
export function foldAsRead(state: EditorState, line: Line): Span | null | undefined {
  if (!isRead(state, line.to)) return undefined
  const fold = foldable(state, line.from, line.to)
  return !fold || isRead(state, fold.to) ? fold : undefined
}
export function foldAt(state: EditorState, line: Line): Span | null {
  const { length } = state.doc
  for (let to = line.to; ; to = Math.min(2 * to - line.from + 1000, length)) {
    const fold = foldAsRead(readTo(state, to), line)
    if (fold !== undefined) return fold
  }
}
const onRead =
  (command: StateCommand): StateCommand =>
  ({ state, dispatch }) => {
    const read = readTo(state, state.selection.ranges.at(-1)?.to ?? 0)
    if (read === state) return command({ state, dispatch })
    return command({
      state: read,
      dispatch: (made) => {
        const { changes, newSelection: selection, scrollIntoView } = made
        const userEvent = made.annotation(Transaction.userEvent)
        dispatch(
          state.update({ changes, selection, scrollIntoView, ...(userEvent ? { userEvent } : {}), filter: false }),
        )
      },
    })
  }
export const continueMarkup = onRead(insertNewlineContinueMarkupCommand({ nonTightLists: false }))
export const deleteMarkup = onRead(deleteMarkupBackward)
const READING = [insertNewlineAndIndent, insertBlankLine, indentSelection, toggleBlockComment]
export const libraryKeymap: readonly KeyBinding[] = defaultKeymap.map((binding) => {
  const command = READING.find((one) => one === binding.run)
  if (!command) return binding
  const run = onRead(command)
  return { ...binding, run, ...(binding.shift && { shift: run }) }
})

export const LISTS: ReadonlySet<string> = new Set(['BulletList', 'OrderedList'])
const MARKED = ['Emphasis', 'Strikethrough', 'Subscript', 'Superscript', 'Highlight']
export const RUNS: ReadonlySet<string> = new Set([...MARKED, 'StrongEmphasis'])
export const RUN_MARKS: ReadonlySet<string> = new Set(MARKED.map((name) => `${name}Mark`))
export const loneCaret = ({ selection: { ranges, main } }: EditorState): SelectionRange | null =>
  ranges.length === 1 && main.empty ? main : null
export function* enclosing(node: SyntaxNode): Generator<SyntaxNode> {
  for (let found: SyntaxNode | null = node; found; found = found.parent) yield found
}
export const nodeAt = (state: EditorState, pos: number, side: -1 | 0 | 1 = 0): SyntaxNode =>
  treeTo(state, pos).resolveInner(pos, side)
export const nodesAt = (state: EditorState, pos: number, side: -1 | 0 | 1 = 0): Generator<SyntaxNode> =>
  enclosing(nodeAt(state, pos, side))
export const topBlockAt = (state: EditorState, pos: number, side: -1 | 1): SyntaxNode | null =>
  [...nodesAt(state, pos, side)].at(-2) ?? null
export const depthIn = (name: string, node: SyntaxNode): number =>
  [...enclosing(node)].filter((found) => found.name === name).length
export function enclosingNamed(node: SyntaxNode, wanted: ReadonlySet<string> | string): SyntaxNode | null {
  for (const found of enclosing(node)) {
    const hit = typeof wanted === 'string' ? found.name === wanted : wanted.has(found.name)
    if (hit) return found
  }
  return null
}
export const labelKey = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase().toUpperCase()
export function linkAddress(node: SyntaxNode): SyntaxNode | null {
  const opening = node.getChildren('LinkMark')[2]
  if (!opening) return null
  return node.getChildren('URL').find((url) => url.from >= opening.to) ?? null
}
export function linkBrackets(node: SyntaxNode): { open: SyntaxNode; close: SyntaxNode } | null {
  const [open, close] = node.getChildren('LinkMark')
  if (!open || !close || open.from !== node.from) return null
  return { open, close }
}
