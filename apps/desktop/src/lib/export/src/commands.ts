import { choices } from '../../modes/src/api'
import { type CommandExtension, type DialogAnswer, EVERYWHERE, type ExportRun, type Reach } from '@orden/contracts'
import {
  EXPORT_FORMATS,
  type Exportable,
  type ExportId,
  exportKindOf,
  isNoteFormat,
  labelOf,
  offeredBy,
  PANDOC_FORMATS,
  type PandocFormat,
} from '../../export-formats/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { protection } from '../../protect/src/api'
import { busy } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'
import { TAB_KINDS, type TabKind } from '../../tab-kinds/src/api'
import { picturesWrittenOut } from '../../link-index/src/api'
import { frontShut, openTarget, type OpenTarget, renderOptions } from './context'
import { pdfAsk } from './pdf-ask.svelte'
import { picker } from './picker.svelte'

type Row = CommandExtension
type Way = (open: OpenTarget, answer: DialogAnswer | undefined, reach: Reach) => Promise<unknown>
const kindOf = (open: { kind: TabKind; path: string | null } | null) =>
  exportKindOf(open ? { exports: TAB_KINDS[open.kind].exports, path: open.path } : null)
const noteOut =
  (id: Exportable): Way =>
  async (open, answer, reach) => {
    const m = await import('./exporters')
    await m.runExport(id, open, await renderOptions(open, reach), answer)
  }
const drawingOut =
  (id: ExportId): Way =>
  async (open, answer, reach) => {
    const picture = await import('../../plane/src/api')
    const drawing = picture.drawingOf(open, reach)
    if (id === 'png') await picture.exportCanvasPng(drawing, answer)
    else if (id === 'svg') await picture.exportCanvasSvg(drawing, answer)
    else if (id === 'pdf') await picture.exportCanvasPdf(drawing, answer)
  }
const pagesOut =
  (id: ExportId): Way =>
  async (open, answer, reach) => {
    const out = await (await import('../../pages/src/api')).pagesOut()
    const about = out.pagesOutOf(open, reach)
    if (id === 'pdf') await out.exportPagesPdf(about, answer)
    else if (id === 'png') await out.exportPagesPng(about, answer)
    else if (id === 'svg') await out.exportPagesSvg(about, answer)
  }
const copyOut: Way = async ({ path, name }, answer) => {
  if (path === null) return
  const m = await import('../../files-out/src/api')
  await m.saveCopy(path, name, answer)
}
const pandocOut =
  (format: PandocFormat): Way =>
  async ({ source, name, path, root }, answer, reach) => {
    const m = await import('./exporters')
    const beside = reach === EVERYWHERE || protection.agentsMayAllOf(root)
    await m.exportPandoc(picturesWrittenOut(source, path), name, format, beside ? path : null, answer)
  }
function wayOut(id: ExportId, open: OpenTarget): Way | null {
  const kind = kindOf(open)
  if (kind === 'canvas') return drawingOut(id)
  if (kind === 'pages') return pagesOut(id)
  if (id === 'copy') return copyOut
  return isNoteFormat(id) ? noteOut(id) : null
}
const exporting =
  (id: string, way: (open: OpenTarget) => Way | null, asks = false): ExportRun =>
  async (answer, reach = EVERYWHERE) => {
    const open = frontShut() ? null : openTarget()
    if (asks && open && kindOf(open) === 'note' && !answer && !(await pdfAsk.ask(open))) return null
    return busy.doing(
      'Exporting',
      async () => {
        if (!open) throw new Error('Protected')
        await way(open)?.(open, answer, reach)
      },
      `export-${id}`,
    )
  }
export function exportCommands(): Row[] {
  const kind = kindOf(workspace.active)
  const offered = offeredBy(kind)
  const nothing = offered.length === 0
  const rows: Row[] = (nothing ? offeredBy('note') : offered).map((id) => ({
    id: `export-${id}`,
    label: labelOf(id),
    hint: shortcuts.hint(`export.${id}`),
    disabled: nothing || frontShut(),
    run: exporting(id, (open) => wayOut(id, open), id === 'pdf'),
  }))
  if (!choices.pandoc || (kind !== 'note' && !nothing)) return rows
  const pandoc = PANDOC_FORMATS.map((format) => ({
    id: `export-${format.id}`,
    label: `Export as ${format.label}`,
    disabled: nothing || frontShut(),
    run: exporting(format.id, (open) => (kindOf(open) === 'note' ? pandocOut(format.id) : null)),
  }))
  return [...rows, ...pandoc]
}
export function exportPicker(): Row[] {
  const formats = exportCommands()
  return [
    {
      id: 'export',
      label: 'Export…',
      also: [...formats.map((one) => one.label), ...[...EXPORT_FORMATS, ...PANDOC_FORMATS].map((one) => one.label)],
      disabled: formats.every((one) => one.disabled === true),
      run: () => picker.show(),
    },
  ]
}
