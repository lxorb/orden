import { pasteHere, runHere, toggleHighlight } from '@orden/editor'
import { commandRows } from '@orden/contracts'
import { HIGHLIGHT_COLOURS } from '@orden/markdown/highlights'
import { DIVIDER, type MenuGroup, type MenuRow, viewport } from '../../ui-kit/src/api'
import { copySelection, cutSelection } from '../../ui-controls/src/api'
import { accountCommands, mediaCommands, plainRow, rowOf } from '../../commands/src/api'
import { isDesktop, isNative, openExternal } from '../../platform/src/api'
import { canPrint, EXPORT_EXTRAS, EXPORT_FORMATS, EXPORT_VARIANTS } from '../../export-formats/src/api'
import { modes } from '../../modes/src/api'
import type { AppContext } from '../../shortcuts/src/api'
import { DOWNLOAD_URL } from '../../updates/src/api'

function exportRows(): MenuRow[] {
  const formats = new Set<string>([...EXPORT_FORMATS, ...EXPORT_EXTRAS].map((one) => `export-${one.id}`))
  const variants = new Set<string>(EXPORT_VARIANTS.map((one) => `export-${one.id}`))
  const rows: MenuRow[] = []
  let last: string | null = null
  for (const command of commandRows('export')) {
    const kind = formats.has(command.id) ? 'format' : variants.has(command.id) ? 'variant' : 'rest'
    if (last !== null && kind !== last) rows.push(DIVIDER)
    last = kind
    rows.push({
      label: command.label,
      hint: command.hint,
      asks: true,
      command: command.id.replace(/^export-/, 'export.'),
      disabled: !!command.disabled,
      run: command.run,
    })
  }
  return rows
}
export function appMenu(context: AppContext): MenuGroup[] {
  const { view } = context
  const selected = !!view && !view.state.selection.main.empty
  const writable = !!view && !view.state.readOnly
  const row = (id: string, more?: Parameters<typeof rowOf>[2]) => rowOf(id, context, more)
  const rows = (...ids: string[]) => ids.map((id) => row(id))
  const unlessTouch = (some: MenuRow[]) => (viewport.touch ? [] : some)
  const media = mediaCommands(view).map((one) => ({ ...one, command: one.id }))
  return [
    {
      id: 'file',
      label: 'File',
      rows: [
        { label: 'Export', rows: exportRows() },
        ...(canPrint ? [row('app.print', { asks: true })] : []),
        DIVIDER,
        plainRow('history', { asks: true }),
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      rows: [
        ...rows('edit.undo', 'edit.redo'),
        DIVIDER,
        row('fixed.cut', { disabled: !selected || !writable, run: cutSelection }),
        row('fixed.copy', { disabled: !selected, run: copySelection }),
        row('fixed.paste', { disabled: !writable, run: () => view && pasteHere(view) }),
        row('edit.paste-plain'),
        DIVIDER,
        row('edit.select-all'),
        DIVIDER,
        row('edit.find', { asks: true }),
        row('edit.replace', { asks: true }),
        ...unlessTouch(rows('edit.find-next', 'edit.find-previous')),
        row('app.search', { label: 'Search' }),
      ],
    },
    {
      id: 'paragraph',
      label: 'Paragraph',
      rows: [
        ...rows('paragraph.heading-1', 'paragraph.heading-2', 'paragraph.heading-3'),
        ...rows('paragraph.heading-4', 'paragraph.heading-5', 'paragraph.heading-6'),
        ...rows('paragraph.body', 'paragraph.heading-up', 'paragraph.heading-down'),
        DIVIDER,
        ...rows('paragraph.table', 'paragraph.code-block', 'paragraph.quote', 'paragraph.math-block'),
        row('paragraph.callout'),
        DIVIDER,
        ...rows('paragraph.bullet-list', 'paragraph.ordered-list', 'paragraph.task-list'),
        DIVIDER,
        ...media.flatMap((one) => (one.id === 'picture' ? [{ ...one, asks: true }] : [])),
        ...media.filter((one) => one.id === 'record'),
        ...rows('paragraph.footnote', 'paragraph.toc'),
        DIVIDER,
        ...rows('paragraph.rule', 'page-break'),
      ],
    },
    {
      id: 'format',
      label: 'Format',
      rows: [
        ...rows('format.bold', 'format.italic', 'format.strikethrough', 'format.highlight'),
        {
          label: 'Highlight colour',
          disabled: !writable,
          rows: HIGHLIGHT_COLOURS.map((colour) => ({
            label: colour.name,
            checked: colour.tone === modes.highlightTone,
            run: () => {
              modes.set('highlightTone', colour.tone)
              if (view) runHere(view, toggleHighlight(colour))
            },
          })),
        },
        DIVIDER,
        ...rows('format.code', 'format.inline-math', 'format.superscript', 'format.subscript'),
        DIVIDER,
        ...rows('format.link', 'format.comment'),
        DIVIDER,
        row('format.clear'),
      ],
    },
    {
      id: 'view',
      label: 'View',
      rows: [
        row('app.palette', { asks: true }),
        DIVIDER,
        ...rows('app.reading', 'app.source', 'app.fullscreen'),
        ...unlessTouch(rows('app.fill-tab')),
        ...(isDesktop ? [plainRow('always-on-top')] : []),
        DIVIDER,
        ...unlessTouch([...rows('pane.split-right', 'pane.split-down', 'pane.focus-next'), DIVIDER]),
        ...rows('app.sidebar', 'app.right-sidebar', 'app.files', 'app.outline'),
        ...(__AI__ ? unlessTouch(rows('app.ask')) : []),
        DIVIDER,
        ...rows('view.fold', 'view.fold-all', 'view.fold-more', 'view.fold-less', 'view.unfold-all'),
        DIVIDER,
        ...rows('app.zoom-in', 'app.zoom-out', 'app.zoom-reset'),
      ],
    },
    {
      id: 'help',
      label: 'Help',
      rows: [
        ...accountCommands().flatMap((one) => [
          one.id === 'signin' ? { ...one, asks: true } : { ...one, label: 'Sign out' },
          DIVIDER,
        ]),
        ...(isDesktop ? [plainRow('update', { asks: true })] : []),
        ...(isNative ? [] : [{ label: 'Download the app', run: () => void openExternal(DOWNLOAD_URL) }]),
        plainRow('whats-new'),
        plainRow('report-issue'),
        plainRow('source-code'),
      ],
    },
  ]
}
