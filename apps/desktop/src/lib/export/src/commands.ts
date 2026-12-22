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
} from '../../export-formats/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { protection } from '../../protect/src/api'
import { busy } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'
import { picturesWrittenOut } from '../../link-index/src/api'
import { frontShut, openOut, openTarget, renderOptions } from './context'
import { pdfAsk } from './pdf-ask.svelte'
import { picker } from './picker.svelte'

type Row = CommandExtension
export function exportCommands(): Row[] {
  const note = () => workspace.active
  const source = () => openTarget().source
  const name = () => note()?.name ?? 'Untitled.md'
  const shut = (rows: Row[]) => (frontShut() ? rows.map((one) => ({ ...one, disabled: true })) : rows)
  const open = note()
  const kind = exportKindOf(open ? { exports: TAB_KINDS[open.kind].exports, path: open.path } : null)
  const noteOut = async (id: Exportable, answer: DialogAnswer | undefined, reach: Reach) => {
    const m = await import('./exporters')
    const target = openTarget()
    await m.runExport(id, target, await renderOptions(target, reach), answer)
  }
  const drawingOut = async (id: ExportId, answer: DialogAnswer | undefined, reach: Reach) => {
    const picture = await import('../../plane/src/api')
    const drawing = picture.drawingOf(openOut(), reach)
    if (id === 'png') await picture.exportCanvasPng(drawing, answer)
    else if (id === 'svg') await picture.exportCanvasSvg(drawing, answer)
    else if (id === 'pdf') await picture.exportCanvasPdf(drawing, answer)
  }
  const pagesOut = async (id: ExportId, answer: DialogAnswer | undefined, reach: Reach) => {
    const out = await (await import('../../pages/src/api')).pagesOut()
    const about = out.pagesOutOf(openOut(), reach)
    if (id === 'pdf') await out.exportPagesPdf(about, answer)
    else if (id === 'png') await out.exportPagesPng(about, answer)
    else if (id === 'svg') await out.exportPagesSvg(about, answer)
  }
  const copyOut = async (answer: DialogAnswer | undefined) => {
    const path = openTarget().path
    if (path === null) return
    const m = await import('../../files-out/src/api')
    await m.saveCopy(path, name(), answer)
  }
  const run =
    (id: ExportId): ExportRun =>
    async (answer, reach = EVERYWHERE) => {
      if (id === 'pdf' && kind === 'note' && !answer && !(await pdfAsk.ask())) return null
      return busy.doing(
        'Exporting',
        async () => {
          if (kind === 'canvas') await drawingOut(id, answer, reach)
          else if (kind === 'pages') await pagesOut(id, answer, reach)
          else if (id === 'copy') await copyOut(answer)
          else if (isNoteFormat(id)) await noteOut(id, answer, reach)
        },
        `export-${id}`,
      )
    }
  const offered = offeredBy(kind)
  const nothing = offered.length === 0
  const asNote = kind === 'note' || nothing
  const commands: Row[] = (nothing ? offeredBy('note') : offered).map((id) => ({
    id: `export-${id}`,
    label: labelOf(id),
    hint: shortcuts.hint(`export.${id}`),
    disabled: nothing,
    run: run(id),
  }))
  if (!choices.pandoc || !asNote) return shut(commands)
  for (const format of PANDOC_FORMATS) {
    commands.push({
      id: `export-${format.id}`,
      label: `Export as ${format.label}`,
      disabled: nothing,
      run: ((answer, reach = EVERYWHERE) =>
        busy.doing(
          'Exporting',
          async () => {
            const m = await import('./exporters')
            const path = note()?.path ?? null
            const open = reach === EVERYWHERE || protection.agentsMayAllOf(workspace.rootHolding(path))
            await m.exportPandoc(picturesWrittenOut(source(), path), name(), format.id, open ? path : null, answer)
          },
          `export-${format.id}`,
        )) satisfies ExportRun,
    })
  }
  return shut(commands)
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
