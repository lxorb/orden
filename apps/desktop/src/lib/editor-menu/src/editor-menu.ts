import SeparatorHorizontal from 'lucide/dist/esm/icons/separator-horizontal.mjs'
import Minus from 'lucide/dist/esm/icons/minus.mjs'
import AppWindow from 'lucide/dist/esm/icons/app-window.mjs'
import ArrowDownToLine from 'lucide/dist/esm/icons/arrow-down-to-line.mjs'
import ArrowDownWideNarrow from 'lucide/dist/esm/icons/arrow-down-wide-narrow.mjs'
import ArrowDown from 'lucide/dist/esm/icons/arrow-down.mjs'
import ArrowLeftToLine from 'lucide/dist/esm/icons/arrow-left-to-line.mjs'
import ArrowRightToLine from 'lucide/dist/esm/icons/arrow-right-to-line.mjs'
import ArrowUpNarrowWide from 'lucide/dist/esm/icons/arrow-up-narrow-wide.mjs'
import ArrowUpToLine from 'lucide/dist/esm/icons/arrow-up-to-line.mjs'
import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs'
import AudioLines from 'lucide/dist/esm/icons/audio-lines.mjs'
import Bold from 'lucide/dist/esm/icons/bold.mjs'
import ChevronsDownUp from 'lucide/dist/esm/icons/chevrons-down-up.mjs'
import ChevronsUpDown from 'lucide/dist/esm/icons/chevrons-up-down.mjs'
import Code from 'lucide/dist/esm/icons/code.mjs'
import Columns2 from 'lucide/dist/esm/icons/columns-2.mjs'
import CopyPlus from 'lucide/dist/esm/icons/copy-plus.mjs'
import Copy from 'lucide/dist/esm/icons/copy.mjs'
import Crop from 'lucide/dist/esm/icons/crop.mjs'
import Eraser from 'lucide/dist/esm/icons/eraser.mjs'
import ExternalLink from 'lucide/dist/esm/icons/external-link.mjs'
import FileCode from 'lucide/dist/esm/icons/file-code.mjs'
import Highlighter from 'lucide/dist/esm/icons/highlighter.mjs'
import Italic from 'lucide/dist/esm/icons/italic.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import IndentDecrease from 'lucide/dist/esm/icons/list-indent-decrease.mjs'
import IndentIncrease from 'lucide/dist/esm/icons/list-indent-increase.mjs'
import ListOrdered from 'lucide/dist/esm/icons/list-ordered.mjs'
import List from 'lucide/dist/esm/icons/list.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Pilcrow from 'lucide/dist/esm/icons/pilcrow.mjs'
import Quote from 'lucide/dist/esm/icons/quote.mjs'
import RemoveFormatting from 'lucide/dist/esm/icons/remove-formatting.mjs'
import Repeat2 from 'lucide/dist/esm/icons/repeat-2.mjs'
import Send from 'lucide/dist/esm/icons/send.mjs'
import SquareArrowOutUpRight from 'lucide/dist/esm/icons/square-arrow-out-up-right.mjs'
import SquareCode from 'lucide/dist/esm/icons/square-code.mjs'
import Strikethrough from 'lucide/dist/esm/icons/strikethrough.mjs'
import StarOff from 'lucide/dist/esm/icons/star-off.mjs'
import Star from 'lucide/dist/esm/icons/star.mjs'
import Table from 'lucide/dist/esm/icons/table.mjs'
import TextAlignCenter from 'lucide/dist/esm/icons/text-align-center.mjs'
import TextAlignEnd from 'lucide/dist/esm/icons/text-align-end.mjs'
import TextAlignStart from 'lucide/dist/esm/icons/text-align-start.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import Unlink from 'lucide/dist/esm/icons/unlink.mjs'
import WandSparkles from 'lucide/dist/esm/icons/wand-sparkles.mjs'
import type { IconNode } from 'lucide'
import {
  type BlockKind,
  type BlockShape,
  type EditorState,
  type EditorView,
  linkNameAt,
  type NoteJump,
  calloutSign,
  tableLinkAt,
  tableMenuAt,
  editableCellAt,
  pasteHere,
  pasteIntoCell,
  type StateCommand,
  type TableIcon,
  setCalloutSign,
  type Transaction,
} from '@orden/editor'
import {
  blocksFor,
  blockTargets,
  deleteBlocks,
  deletePicture,
  drawnPicture,
  duplicateBlocks,
  editLink,
  indentBlocks,
  jumpAt,
  linkPartsAt,
  moveBlocks,
  outdentBlocks,
  pictureReplacer,
  pictureUrl,
  pressedPicture,
  removeLink,
  showPicture,
  turnBlocksInto,
} from '@orden/editor/menu'
import { type CommandPlace, commandRows, sayNotice } from '@orden/contracts'
import { copyPicture, copyText } from '../../ui-controls/src/api'
import { countText } from '../../documents/src/api'
import { linkTo } from '../../link-format/src/api'
import { composerCommands, highlightRows, inFront, rowOf, sourceRow } from '../../commands/src/api'
import { clipboardRows } from '../../context-menu/src/api'
import { DIVIDER, type MenuEntry, type MenuItem, menu, prompt, viewport } from '../../ui-kit/src/api'
import { modes } from '../../modes/src/api'
import { openOutside, webHref, workspace } from '../../workspace/src/api'
import { isMarkdownPath, noteName, relativeTo, quietly } from '../../platform/src/api'
import { unlocks } from '../../protect/src/api'
import { croppable, cropPicture } from '../../picture-crop/src/api'

const TABLE_ICONS: Record<TableIcon, IconNode> = {
  'row-above': ArrowUpToLine,
  'row-below': ArrowDownToLine,
  'column-left': ArrowLeftToLine,
  'column-right': ArrowRightToLine,
  'align-left': TextAlignStart,
  'align-centre': TextAlignCenter,
  'align-right': TextAlignEnd,
  'sort-up': ArrowUpNarrowWide,
  'sort-down': ArrowDownWideNarrow,
  duplicate: CopyPlus,
  clear: Eraser,
  delete: Trash2,
}
function runCommand(view: EditorView | undefined, command: StateCommand) {
  if (!view) return
  command({ state: view.state, dispatch: (transaction: Transaction) => view.dispatch(transaction) })
  view.focus()
}
const BLOCK_NAMES: Record<BlockKind, string> = {
  heading: 'Heading',
  paragraph: 'Paragraph',
  list: 'List item',
  quote: 'Quote',
  code: 'Code block',
  table: 'Table',
  math: 'Equation',
  'front-matter': 'Front matter',
  rule: 'Horizontal rule',
  block: 'Block',
}
export const blockLinkName = (path: string | null | undefined): string | null =>
  path && isMarkdownPath(path) ? noteName(path) : null
function blockEntries(view: EditorView | undefined, at: number | null, path: string | null | undefined): MenuEntry[] {
  if (!view || at === null || view.state.readOnly) return []
  const spans = blocksFor(view, at)
  if (!spans.length) return []
  const { words } = countText(spans.map((span) => view.state.doc.sliceString(span.from, span.to)).join('\n'))
  const name = blockLinkName(path)
  const said = spans.length > 1 ? `${spans.length} blocks` : BLOCK_NAMES[spans[0]?.kind ?? 'block']
  return [
    DIVIDER,
    { label: `${said}, ${words} words`, icon: Pilcrow, disabled: true, run: () => undefined },
    { label: 'Turn into', icon: Repeat2, run: () => void turnInto(view, at) },
    DIVIDER,
    { label: 'Indent', icon: IndentIncrease, run: () => indentBlocks(view, at) },
    { label: 'Outdent', icon: IndentDecrease, run: () => outdentBlocks(view, at) },
    { label: 'Move up', icon: ArrowUp, run: () => moveBlocks(view, at, -1) },
    { label: 'Move down', icon: ArrowDown, run: () => moveBlocks(view, at, 1) },
    ...calloutEntries(view),
    DIVIDER,
    { label: 'Duplicate', icon: CopyPlus, run: () => duplicateBlocks(view, at) },
    {
      label: 'Copy link',
      icon: Link,
      disabled: !name,
      run: () => {
        const targets = name ? blockTargets(view, at) : []
        if (!name || !targets.length) return
        const root = path ? workspace.rootHolding(path) : null
        const relative = root !== null && path?.startsWith(root) ? relativeTo(root, path) : null
        void copyText(
          targets
            .map((target) =>
              linkTo((relative ? linkNameAt(view.state, relative) : null) ?? name, null, {
                fragment: target.slice(1),
                ...(relative ? { path: relative, from: relative } : {}),
              }),
            )
            .join('\n'),
        )
      },
    },
    { label: 'Delete', icon: Trash2, danger: true, run: () => deleteBlocks(view, at) },
    ...blockBookmark(view, at, path),
  ]
}
function calloutEntries(view: EditorView): MenuEntry[] {
  const sign = calloutSign(view.state)
  if (sign === null) return []
  const turn = (label: string, icon: IconNode, checked: boolean, to: '+' | '-'): MenuEntry => ({
    label,
    icon,
    checked,
    run: () => runCommand(view, setCalloutSign(to)),
  })
  return [
    DIVIDER,
    turn('Foldable', ChevronsUpDown, sign !== '', '+'),
    turn('Starts folded', ChevronsDownUp, sign === '-', '-'),
  ]
}
const SHAPES: readonly { id: BlockShape; label: string }[] = [
  { id: 'heading1', label: 'Heading 1' },
  { id: 'heading2', label: 'Heading 2' },
  { id: 'heading3', label: 'Heading 3' },
  { id: 'paragraph', label: 'Paragraph' },
  { id: 'bullet', label: 'Bulleted list' },
  { id: 'numbered', label: 'Numbered list' },
  { id: 'task', label: 'Task list' },
  { id: 'quote', label: 'Quote' },
]
async function turnInto(view: EditorView, at: number) {
  const chosen = await prompt.find({ title: 'Turn into', options: [...SHAPES] })
  const shape = SHAPES.find((one) => one.id === chosen)
  if (shape) turnBlocksInto(view, at, shape.id)
}
function firstWords(text: string): string {
  const line = text.split('\n')[0] ?? ''
  return line
    .replace(/^\s*(?:#{1,6}|[-*+]|\d+[.)]|>|`{3,}|~{3,})\s*/, '')
    .trim()
    .slice(0, 60)
}
function blockBookmark(view: EditorView, at: number, path: string | null | undefined): MenuEntry[] {
  const root = workspace.activeSpace?.root
  if (!path || root === undefined || !path.startsWith(root)) return []
  const relative = relativeTo(root, path)
  const spans = blocksFor(view, at)
  const span = spans[0]
  if (!span) return []
  const words = firstWords(view.state.doc.sliceString(span.from, span.to))
  const held = workspace.bookmarks.list.find(
    (one) => one.kind === 'block' && one.path.startsWith(`${relative}#`) && one.text === words,
  )
  return [
    held
      ? { label: 'Remove from Essentials', icon: StarOff, run: () => workspace.bookmarks.toggle(held) }
      : {
          label: spans.length > 1 ? 'Add blocks to Essentials' : 'Add block to Essentials',
          icon: Star,
          run: () => {
            const said = blocksFor(view, at).map((one) => firstWords(view.state.doc.sliceString(one.from, one.to)))
            for (const [index, target] of blockTargets(view, at).entries()) {
              const mark = workspace.bookmarks.forBlock(relative, target, said[index] ?? words)
              if (mark) workspace.bookmarks.toggle(mark)
            }
          },
        },
  ]
}
const rowsFor = (place: CommandPlace, on: object | undefined, icon: IconNode): MenuEntry[] =>
  commandRows(place, on).map(({ label, run }) => ({ label, icon, run }))
function pasteInto(view: EditorView, cell: HTMLElement | null): void {
  if (cell) {
    void navigator.clipboard
      .readText()
      .then((text) => pasteIntoCell(cell, text))
      .catch(quietly)
    return
  }
  pasteHere(view)
  view.focus()
}
function editorMenu(
  view: EditorView | undefined,
  block: MenuEntry[],
  cell: HTMLElement | null = null,
  picked = false,
): MenuEntry[] {
  const selected = cell
    ? picked || !(cell.ownerDocument.getSelection()?.isCollapsed ?? true)
    : !!view && !view.state.selection.main.empty
  const locked = !!view && view.state.readOnly
  const row = (id: string, icon: IconNode): MenuItem => ({ ...rowOf(id, inFront(view)), icon })
  const clipboard = clipboardRows({ selected, locked, paste: () => view && pasteInto(view, cell) })
  if (cell && block.length === 0) return clipboard
  if (viewport.touch) return [...clipboard, ...block]
  if (locked) return clipboard
  return [
    ...clipboard,
    ...block,
    ...(selected ? [DIVIDER, ...rowsFor('rewrite', view, WandSparkles), ...rowsFor('send', view, Send)] : []),
    DIVIDER,
    row('format.bold', Bold),
    row('format.italic', Italic),
    row('format.strikethrough', Strikethrough),
    { ...row('format.highlight', Highlighter), more: () => Promise.resolve(highlightRows(view)) },
    row('format.code', Code),
    row('format.link', Link),
    row('format.clear', RemoveFormatting),
    DIVIDER,
    row('paragraph.quote', Quote),
    row('paragraph.bullet-list', List),
    row('paragraph.ordered-list', ListOrdered),
    row('paragraph.table', Table),
    row('paragraph.code-block', SquareCode),
    row('paragraph.rule', Minus),
    row('page-break', SeparatorHorizontal),
    DIVIDER,
    ...composerCommands(view),
    ...(modes.sourceable(view) ? [DIVIDER, { ...sourceRow(view), icon: FileCode }] : []),
  ]
}
function recordingEntries(view: EditorView | undefined, at: number | null): MenuEntry[] {
  const rows = view && at !== null ? rowsFor('transcribe', { view, at }, AudioLines) : []
  return rows.length ? [DIVIDER, ...rows] : []
}
function linkEntries(view: EditorView | undefined, event: MouseEvent, path: string | null | undefined): MenuEntry[] {
  const target = event.target
  const link = target instanceof Element ? target.closest('.orden-link, .orden-table a') : null
  if (!link) return []
  const href = link.getAttribute('data-href')
  const cell = tableLinkAt(link)
  if (!cell && !link.classList.contains('orden-link')) return []
  const at = !cell && view?.contentDOM.contains(link) ? view.posAtDOM(link) : null
  const written = view && at !== null && !view.state.readOnly ? linkPartsAt(view.state, at) : null
  const parts = cell ? cell.parts : written
  const jump = cell?.jump ?? (view && at !== null && link.hasAttribute('data-note') ? jumpAt(view.state, at) : null)
  const run = (command: StateCommand) => (cell ? cell.run(command) : runCommand(view, command))
  return [
    ...(jump && view ? noteEntries(jump, path ?? null, view.state) : []),
    ...(href && webHref(href) !== null
      ? [{ label: 'Open in the browser', icon: ExternalLink, run: () => void openOutside(href) }]
      : []),
    ...(href ? [{ label: 'Copy link address', icon: Link, run: () => void copyText(href) }] : []),
    ...(view && parts
      ? [
          { label: 'Edit link', icon: Pencil, run: () => run(editLink(parts.from)) },
          ...(parts.words === null
            ? []
            : [{ label: 'Remove link', icon: Unlink, run: () => run(removeLink(parts.from)) }]),
        ]
      : []),
    DIVIDER,
  ]
}
const noteEntries = (jump: NoteJump, from: string | null, state: EditorState): MenuEntry[] => [
  { label: 'Open in new tab', icon: AppWindow, run: () => void workspace.followLink(jump, 'behind', from) },
  ...(viewport.touch
    ? []
    : [{ label: 'Open to the side', icon: Columns2, run: () => void workspace.followLink(jump, 'aside', from) }]),
  { label: 'Copy link', icon: Link, run: () => void copyText(linkOf(jump, state)) },
]
function linkOf(jump: NoteJump, state: EditorState): string {
  const fragment =
    jump.block !== null ? `^${jump.block}` : (jump.heading ?? (jump.page === null ? null : `page=${String(jump.page)}`))
  const name = jump.path ? (linkNameAt(state, jump.path) ?? noteName(jump.path)) : jump.target
  return linkTo(name, null, { path: jump.path, fragment })
}
function pictureEntries(view: EditorView | undefined, event: MouseEvent, path: string | null | undefined): MenuEntry[] {
  const picture = view ? pressedPicture(view, event.target) : null
  if (!view || !picture) return []
  const drawn = drawnPicture(event.target)
  return [
    {
      label: 'Copy picture',
      icon: Copy,
      run: () =>
        void copyPicture(pictureUrl(view.state, picture)).catch((error: unknown) => {
          quietly(error)
          sayNotice('That picture could not be read.')
        }),
    },
    { label: 'Open picture', icon: SquareArrowOutUpRight, run: () => showPicture(view, picture) },
    ...(view.state.readOnly
      ? []
      : [
          ...(path && croppable(picture.src, drawn)
            ? [{ label: 'Crop', icon: Crop, run: () => void cropPicture(drawn, path, pictureReplacer(view, picture)) }]
            : []),
          {
            label: 'Delete picture',
            icon: Trash2,
            danger: true,
            run: () => runCommand(view, deletePicture(picture)),
          },
        ]),
    DIVIDER,
  ]
}
export function showEditorMenu(event: MouseEvent, view: EditorView | undefined, path?: string | null) {
  if (view && !view.dom.isConnected) return
  const at = view ? view.posAtCoords({ x: event.clientX, y: event.clientY }, false) : null
  const table = view ? tableMenuAt(event.target) : null
  if (table) {
    const clipboard = table.cell ? [DIVIDER, ...editorMenu(view, [], table.cell, table.picked)] : []
    const entries = table.entries.map((one) => one && { ...one, icon: TABLE_ICONS[one.icon] })
    menu.show(event, [...linkEntries(view, event, path), ...entries, ...clipboard], { near: true, until: unlocks.held })
    return
  }
  menu.show(
    event,
    [
      ...pictureEntries(view, event, path),
      ...linkEntries(view, event, path),
      ...editorMenu(view, blockEntries(view, at, path), view ? editableCellAt(view, event.target) : null),
      ...recordingEntries(view, at),
    ],
    { near: true, until: unlocks.held },
  )
}
