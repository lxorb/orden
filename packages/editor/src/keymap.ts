import { addCursorAbove, addCursorBelow, historyKeymap, selectLine } from '@codemirror/commands'
import { EditorSelection, type EditorState, type SelectionRange, type StateCommand } from '@codemirror/state'
import type { Command, KeyBinding } from '@codemirror/view'
import {
  insertCallout,
  insertChart,
  insertCodeFence,
  insertFootnote,
  insertHorizontalRule,
  insertImage,
  insertLink,
  insertMathBlock,
  insertPageBreak,
  insertToc,
  setHeading,
  shiftHeading,
  toggleBulletList,
  toggleOrderedList,
  toggleQuote,
  toggleTask,
  toggleTaskList,
} from './commands'
import {
  findNext,
  findPrevious,
  gotoLine,
  openFind,
  openReplace,
  selectNextOccurrence,
  selectSelectionMatches,
} from './find'
import { foldHeadings, foldLess, foldMore, toggleFold, unfoldEverything } from './fold'
import { highlightSelection } from './highlight'
import { copyMarkdown } from './copy'
import {
  copyLineOver,
  deleteLine,
  duplicateBlock,
  expandSelection,
  insertLineAbove,
  joinLines,
  lowerCase,
  moveBlockDown,
  moveBlockUp,
  reverseLines,
  shrinkSelection,
  sortLines,
  titleCase,
  upperCase,
  clearFormatting,
  indentItems,
  moveLineOver,
  outdentItems,
} from './line-door'
import { insertComment, toggleWrap } from './marking'
import { imageBindings } from './live-preview/image/selection'
import { itemStartBindings } from './live-preview/item-start'
import { libraryKeymap } from './nodes'
import { pastePlain } from './paste'
import { runFenceAtCursor } from './run/door'
import { redoEdit, undoEdit } from './shared'
import type { Acts, BindingSpec, Rest } from './shortcuts'
import { insertTableToEdit, tableBindings } from './table/keymap'
import { selectAllInCell, stepInCell } from './table/widget'
import { followNoteAtCaret } from './wikilink/follow'
import { type WritingCommand, wordsChosen } from './writing'

const WORD = /[\p{L}\p{N}_]/u
function isWord(state: EditorState, range: SelectionRange): boolean {
  if (range.empty) return false
  const line = state.doc.lineAt(range.from)
  if (range.to > line.to) return false
  const text = line.text
  const from = range.from - line.from
  const to = range.to - line.from
  if (WORD.test(text.charAt(from - 1)) || WORD.test(text.charAt(to))) return false
  for (let at = from; at < to; at++) if (!WORD.test(text.charAt(at))) return false
  return true
}
export const selectWord: StateCommand = (target) => {
  const { state, dispatch } = target
  if (state.selection.ranges.every((range) => isWord(state, range))) return selectNextOccurrence(target)
  const update = state.changeByRange((range) => {
    const line = state.doc.lineAt(range.head)
    const text = line.text
    const offset = range.head - line.from
    let from = offset
    let to = offset
    while (from > 0 && WORD.test(text.charAt(from - 1))) from--
    while (to < text.length && WORD.test(text.charAt(to))) to++
    return { range: EditorSelection.range(line.from + from, line.from + to) }
  })
  dispatch(state.update(update))
  return true
}
const over =
  (on: 'text' | 'selection') =>
  (id: string, label: string, key: string | null, run: WritingCommand, rest: Rest = {}): BindingSpec => ({
    ...{ id, label, key, run, on, preventDefault: true },
    ...rest,
  })
const writes = over('text')
const picks = over('selection')
const acts = (id: string, label: string, key: string | null, run: Command, rest: Rest & Acts = {}): BindingSpec => ({
  ...{ id, label, key, run, preventDefault: true },
  ...rest,
})
export const ordenBindings: BindingSpec[] = [
  writes('format.bold', 'Bold', 'Mod-b', toggleWrap('**')),
  writes('format.italic', 'Italic', 'Mod-i', toggleWrap('*')),
  writes('format.underline', 'Underline', 'Mod-u', toggleWrap('<u>', '</u>')),
  writes('format.code', 'Code', 'Mod-Shift-`', toggleWrap('`'), { mac: 'Ctrl-`' }),
  writes('format.strikethrough', 'Strikethrough', 'Alt-Shift-5', toggleWrap('~~'), { mac: 'Ctrl-Shift-`' }),
  writes('format.highlight', 'Highlight', 'Mod-Shift-h', highlightSelection),
  writes('format.link', 'Link', 'Mod-k', insertLink, {
    preventDefault: false,
    when: wordsChosen,
  }),
  writes('format.image', 'Image', 'Mod-Shift-i', insertImage),
  writes('format.clear', 'Clear formatting', 'Mod-\\', clearFormatting),
  writes('format.comment', 'Comment', null, insertComment),
  writes('paragraph.body', 'Paragraph', null, setHeading(0)),
  ...[1, 2, 3, 4, 5, 6].map((level) =>
    writes(`paragraph.heading-${level}`, `Heading ${level}`, `Mod-${level}`, setHeading(level), {
      mac: `Mod-Alt-${level}`,
    }),
  ),
  writes('paragraph.heading-up', 'One heading level up', 'Mod-Shift-=', shiftHeading(1)),
  writes('paragraph.heading-down', 'One heading level down', 'Mod-Shift--', shiftHeading(-1)),
  acts('paragraph.table', 'Table', 'Mod-Alt-t', insertTableToEdit, { on: 'block', asks: true }),
  writes('paragraph.code-block', 'Code block', 'Mod-Shift-k', insertCodeFence),
  writes('paragraph.math-block', 'Math block', 'Mod-Shift-m', insertMathBlock),
  writes('paragraph.quote', 'Quote', 'Mod-Shift-q', toggleQuote, { mac: 'Mod-Alt-q' }),
  writes('paragraph.ordered-list', 'Numbered list', 'Mod-Shift-[', toggleOrderedList, { mac: null }),
  writes('paragraph.bullet-list', 'Bulleted list', 'Mod-Shift-]', toggleBulletList, { mac: null }),
  writes('paragraph.rule', 'Horizontal rule', 'Mod-Shift-r', insertHorizontalRule),
  writes('paragraph.task-list', 'Task list', null, toggleTaskList),
  writes('paragraph.callout', 'Callout', null, insertCallout),
  writes('paragraph.footnote', 'Footnote', null, insertFootnote),
  writes('paragraph.toc', 'Table of contents', null, insertToc),
  writes('edit.indent', 'Indent', 'Mod-[', indentItems),
  writes('edit.outdent', 'Outdent', 'Mod-]', outdentItems),
  acts('view.fold', 'Fold', 'Mod-Alt-[', toggleFold),
  acts('view.unfold-all', 'Unfold everything', 'Mod-Alt-]', unfoldEverything),
  acts('view.fold-all', 'Fold everything', null, foldHeadings),
  acts('view.fold-more', 'Fold more', null, foldMore),
  acts('view.fold-less', 'Fold less', null, foldLess),
  acts('edit.run-fence', 'Run this code block', 'Mod-Enter', runFenceAtCursor, { preventDefault: false }),
  acts('paragraph.task', 'Tick the task', 'Mod-Enter', toggleTask, { preventDefault: false, contextual: true }),
  writes('edit.insert-line-above', 'Insert a line above', 'Mod-Shift-Enter', insertLineAbove),
  acts('edit.replace', 'Replace', 'Mod-h', openReplace, { mac: 'Mod-Alt-f', on: 'writable', asks: true }),
  acts('edit.find-previous', 'Find previous', 'Mod-Shift-g', findPrevious),
  acts('edit.find-previous.alt', 'Find previous', 'Shift-F3', findPrevious, { alias: true }),
  picks('edit.select-word', 'Select the word, then the next', null, selectWord),
  picks('edit.select-line', 'Select the line', 'Mod-l', selectLine),
  picks('edit.expand-selection', 'Expand the selection', 'Shift-Alt-ArrowRight', expandSelection, {
    mac: 'Ctrl-Shift-Mod-ArrowRight',
  }),
  picks('edit.shrink-selection', 'Shrink the selection', 'Shift-Alt-ArrowLeft', shrinkSelection, {
    mac: 'Ctrl-Shift-Mod-ArrowLeft',
  }),
  writes('edit.delete-line', 'Delete the line', null, deleteLine),
  writes('edit.join-lines', 'Join the lines', 'Mod-j', joinLines),
  writes('edit.sort-lines', 'Sort the lines', null, sortLines),
  writes('edit.reverse-lines', 'Reverse the lines', null, reverseLines),
  writes('edit.upper-case', 'Upper case', null, upperCase),
  writes('edit.lower-case', 'Lower case', null, lowerCase),
  writes('edit.title-case', 'Title case', null, titleCase),
  acts('edit.duplicate-block', 'Duplicate the block', null, duplicateBlock, { on: 'block' }),
  acts('edit.move-block-up', 'Move the block up', null, moveBlockUp, { on: 'block' }),
  acts('edit.move-block-down', 'Move the block down', null, moveBlockDown, { on: 'block' }),
  picks('edit.select-all-occurrences', 'Select every one like it', null, selectSelectionMatches),
  acts('edit.cursor-above', 'Add a cursor above', 'Mod-Alt-Shift-ArrowUp', addCursorAbove),
  acts('edit.cursor-below', 'Add a cursor below', 'Mod-Alt-Shift-ArrowDown', addCursorBelow),
  acts('edit.copy-markdown', 'Copy as markdown', 'Mod-Shift-c', copyMarkdown),
  acts('edit.paste-plain', 'Paste as plain text', 'Mod-Shift-v', pastePlain, { on: 'writable' }),
  acts('edit.follow-link', 'Follow the link', null, followNoteAtCaret),
]
export const keylessCommands: BindingSpec[] = [
  writes('paragraph.chart', 'Chart', null, insertChart),
  writes('page-break', 'Page break', null, insertPageBreak),
  writes('format.inline-math', 'Inline math', null, toggleWrap('$')),
  writes('format.superscript', 'Superscript', null, toggleWrap('^')),
  writes('format.subscript', 'Subscript', null, toggleWrap('~')),
]
const adopted = new Set<KeyBinding>()
function claim(from: readonly KeyBinding[], match: (binding: KeyBinding) => boolean, what: string) {
  const original = from.find(match)
  if (!original?.run) throw new Error(`no binding for ${what}`)
  adopted.add(original)
  return { ...original, run: original.run }
}
function adopt(
  id: string,
  label: string,
  from: readonly KeyBinding[],
  key: string,
  extra: Rest & Acts & { run?: Command } = {},
): BindingSpec {
  return { id, label, ...claim(from, (binding) => binding.key === key, `${key} to adopt as ${id}`), key, ...extra }
}
const linuxRedo = claim(historyKeymap, (binding) => binding.linux === 'Ctrl-Shift-z', 'the Linux redo')
claim(libraryKeymap, (binding) => binding.key === 'Mod-/', 'the library comment toggle')
claim(libraryKeymap, (binding) => binding.key === 'Shift-Mod-k', 'the library delete line')
claim(libraryKeymap, (binding) => binding.key === 'Mod-i', 'the library parent syntax')
claim(libraryKeymap, (binding) => binding.key === 'Mod-Alt-ArrowUp', 'the library cursor above')
claim(libraryKeymap, (binding) => binding.key === 'Mod-Alt-ArrowDown', 'the library cursor below')
claim(libraryKeymap, (binding) => binding.key === 'Alt-ArrowLeft', 'the library node left')
claim(libraryKeymap, (binding) => binding.key === 'Alt-ArrowRight', 'the library node right')
const ON_A_BOX_TOO = { scope: 'editor box' }
const STEPS = { ...ON_A_BOX_TOO, on: 'writable' } as const
export const standardBindings: BindingSpec[] = [
  adopt('edit.undo', 'Undo', historyKeymap, 'Mod-z', { run: undoEdit, cell: stepInCell(undoEdit), ...STEPS }),
  adopt('edit.redo', 'Redo', historyKeymap, 'Mod-y', { run: redoEdit, cell: stepInCell(redoEdit), ...STEPS }),
  acts('edit.redo.alt', 'Redo', null, redoEdit, {
    ...STEPS,
    cell: stepInCell(redoEdit),
    win: 'Ctrl-Shift-z',
    linux: linuxRedo.linux ?? 'Ctrl-Shift-z',
    alias: true,
  }),
  adopt('edit.select-all', 'Select all', libraryKeymap, 'Mod-a', { cell: selectAllInCell }),
  acts('edit.find', 'Find', 'Mod-f', openFind, { ...ON_A_BOX_TOO, asks: true }),
  acts('edit.find-next', 'Find next', 'Mod-g', findNext),
  acts('edit.find-next.alt', 'Find next', 'F3', findNext, { alias: true }),
  acts('edit.goto-line', 'Go to line', 'Mod-Alt-g', gotoLine, { preventDefault: false, asks: true }),
  adopt('edit.move-line-up', 'Move the line up', libraryKeymap, 'Alt-ArrowUp', { run: moveLineOver(-1) }),
  adopt('edit.move-line-down', 'Move the line down', libraryKeymap, 'Alt-ArrowDown', { run: moveLineOver(1) }),
  adopt('edit.copy-line-up', 'Copy the line up', libraryKeymap, 'Shift-Alt-ArrowUp', { run: copyLineOver(-1) }),
  adopt('edit.copy-line-down', 'Copy the line down', libraryKeymap, 'Shift-Alt-ArrowDown', { run: copyLineOver(1) }),
]
export const editorBindings = [ordenBindings, standardBindings, tableBindings, imageBindings, itemStartBindings].flat()
export const unclaimedKeymap: KeyBinding[] = [
  ...libraryKeymap,
  ...historyKeymap,
  { key: 'Tab', run: indentItems, shift: outdentItems },
].filter((binding) => !adopted.has(binding))
