import { commandRows, webPages } from '@orden/contracts'
import { DIVIDER, type MenuGroup, type MenuRow } from '../../ui-kit/src/api'
import { accountCommands, highlightRows, mediaCommands, plain, rowOf } from '../../commands/src/api'
import { clipboardRows } from '../../context-menu/src/api'
import { pasteHere } from '@orden/editor'
import { canPrint, EXPORT_EXTRAS, EXPORT_FORMATS, EXPORT_VARIANTS } from '../../export-formats/src/api'
import { hiddenKinds } from '../../gates/src/api'
import type { AppContext } from '../../shortcuts/src/api'
import { workspace } from '../../workspace/src/api'

const asks = <Row extends object>(row: Row) => ({ ...row, asks: true })
function exportRows(): MenuRow[] {
  const formats = new Set<string>([...EXPORT_FORMATS, ...EXPORT_EXTRAS].map((one) => `export-${one.id}`))
  const variants = new Set<string>(EXPORT_VARIANTS.map((one) => `export-${one.id}`))
  const rows: MenuRow[] = []
  let last: string | null = null
  for (const command of commandRows('export')) {
    const kind = formats.has(command.id) ? 'format' : variants.has(command.id) ? 'variant' : 'rest'
    if (last !== null && kind !== last) rows.push(DIVIDER)
    last = kind
    rows.push(asks({ ...command, command: command.id.replace(/^export-/, 'export.') }))
  }
  return rows
}
export function appMenu(context: AppContext): MenuGroup[] {
  const { view } = context
  const web = workspace.active?.kind === 'web'
  const locked = !view || view.state.readOnly
  const selected = !!view && !view.state.selection.main.empty
  const row = (id: string, more?: Parameters<typeof rowOf>[2]) => rowOf(id, context, more)
  const rows = (...ids: string[]) => ids.map((id) => row(id))
  const media = (id: string) => mediaCommands(view).filter((one) => one.id === id)
  const reload = (id: string, how: 'reload' | 'fresh') =>
    row(id, {
      disabled: !web,
      run: () => {
        const tab = workspace.active
        if (tab?.kind === 'web') void webPages().step(tab.id, how)
      },
    })
  const step = (id: string, run: () => void): MenuRow => {
    const { command, ...kept } = row(id, { disabled: !web, run })
    return web && command ? { ...kept, command } : kept
  }
  return [
    {
      id: 'file',
      label: 'File',
      rows: [
        ...rows(...(hiddenKinds.offers('note') ? ['app.new'] : []), 'app.new-kind', 'app.new-window'),
        ...rows(...(hiddenKinds.offers('private') ? ['app.new-private'] : [])),
        DIVIDER,
        { label: 'Export', rows: exportRows() },
        ...(canPrint ? [asks(row('app.print'))] : []),
        DIVIDER,
        asks(plain.history()),
        DIVIDER,
        row('app.close', { disabled: !workspace.active }),
        ...rows('app.reopen', 'app.close-window'),
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      rows: [
        ...rows('edit.undo', 'edit.redo'),
        DIVIDER,
        ...clipboardRows({ selected, locked, paste: () => view && pasteHere(view) }),
        row('edit.paste-plain'),
        DIVIDER,
        row('edit.select-all'),
        DIVIDER,
        {
          label: 'Find',
          rows: [asks(row('edit.find')), asks(row('edit.replace')), ...rows('edit.find-next', 'edit.find-previous')],
        },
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
        ...media('picture').map((one) => ({ ...asks(one), command: one.id })),
        ...media('record').map((one) => ({ ...one, command: one.id })),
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
        { label: 'Highlight colour', disabled: locked, rows: highlightRows(view) },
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
        asks(row('app.palette')),
        DIVIDER,
        ...rows('app.reading', 'app.source', 'app.fullscreen', 'app.fill-tab'),
        plain.onTop(),
        DIVIDER,
        ...rows('pane.split-right', 'pane.split-down', 'pane.focus-next'),
        DIVIDER,
        ...rows('app.sidebar', 'app.right-sidebar', 'app.files', 'app.outline', ...(__AI__ ? ['app.ask'] : [])),
        DIVIDER,
        ...rows('view.fold', 'view.fold-all', 'view.fold-more', 'view.fold-less', 'view.unfold-all'),
        DIVIDER,
        ...rows('app.zoom-in', 'app.zoom-out', 'app.zoom-reset'),
        DIVIDER,
        reload('web.reload', 'reload'),
        reload('web.fresh', 'fresh'),
        step('web.back', () => workspace.goBack()),
        step('web.forward', () => workspace.goForward()),
      ],
    },
    {
      id: 'help',
      label: 'Help',
      rows: [
        row('app.keys'),
        DIVIDER,
        ...accountCommands().map((one) => (one.id === 'signin' ? asks(one) : { ...one, label: 'Sign out' })),
        DIVIDER,
        asks(plain.update()),
        plain.news(),
        plain.report(),
        plain.source(),
      ],
    },
  ]
}
