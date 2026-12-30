import { choices } from '../../modes/src/api'
import type { CommandExtension, DialogAnswer, ExportRun, Into, Reach } from '@orden/contracts'
import { EVERYWHERE, pathOf } from '@orden/contracts'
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
import { picturesWrittenOut } from '../../link-index/src/late'
import { frontShut, openTarget, type OpenTarget, renderOptions } from './context'
import { pdfAsk } from './pdf-ask.svelte'
import { picker } from './picker.svelte'

type Row = CommandExtension
type Way = (open: OpenTarget, answer: DialogAnswer | undefined, reach: Reach) => Promise<unknown>
const kindOf = ({ kind, path }: { kind: TabKind; path: Into }) =>
  exportKindOf({ exports: TAB_KINDS[kind].exports, path: pathOf(path) })
const noteOut =
  (id: Exportable): Way =>
  async (open, answer, reach) => {
    const m = await import('./exporters')
    await m.runExport(id, open, await renderOptions(open, reach), answer)
  }
const DRAWN = { png: 'Png', svg: 'Svg', pdf: 'Pdf' } as const
type Drawn = (typeof DRAWN)[keyof typeof DRAWN]
const drawingOut =
  (as: Drawn): Way =>
  async (open, answer, reach) => {
    const plane = await import('../../plane/src/api')
    await plane[`exportCanvas${as}`](plane.drawingOf(open, reach), answer)
  }
const pagesOut =
  (as: Drawn): Way =>
  async (open, answer, reach) => {
    const out = await (await import('../../pages/src/api')).pagesOut()
    await out[`exportPages${as}`](out.pagesOutOf(open, reach), answer)
  }
const copyOut: Way = async ({ path, name }, answer) => {
  if (typeof path !== 'string') return
  const m = await import('../../files-out/src/api')
  await m.saveCopy(path, name, answer)
}
const pandocOut =
  (format: PandocFormat): Way =>
  async ({ source, name, path, root }, answer, reach) => {
    const m = await import('./exporters')
    const beside = reach === EVERYWHERE || protection.agentsMayAllOf(root)
    await m.exportPandoc(picturesWrittenOut(source, path), name, format, beside ? pathOf(path) : null, answer)
  }
function wayOut(id: ExportId, open: OpenTarget): Way | null {
  const kind = kindOf(open)
  if (kind === 'canvas' || kind === 'pages') {
    const as = Object.entries(DRAWN).find(([format]) => format === id)?.[1]
    return as ? (kind === 'canvas' ? drawingOut : pagesOut)(as) : null
  }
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
  const { active, placeInFront: path } = workspace
  const kind = active ? kindOf({ kind: active.kind, path }) : 'none'
  const offered = offeredBy(kind)
  const nothing = offered.length === 0
  const rows: Row[] = (nothing ? offeredBy('note') : offered).map((id) => ({
    id: `export-${id}`,
    touches: 'note-and-space',
    agents: 'notes.read',
    label: labelOf(id),
    hint: shortcuts.hint(`export.${id}`),
    disabled: nothing || frontShut(),
    run: exporting(id, (open) => wayOut(id, open), id === 'pdf'),
  }))
  if (!choices.pandoc || (kind !== 'note' && !nothing)) return rows
  const pandoc = PANDOC_FORMATS.map((format) => ({
    id: `export-${format.id}`,
    touches: 'note-and-space' as const,
    agents: 'notes.read' as const,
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
      touches: 'nothing',
      agents: 'reader',
      label: 'Export…',
      also: [...formats.map((one) => one.label), ...[...EXPORT_FORMATS, ...PANDOC_FORMATS].map((one) => one.label)],
      disabled: formats.every((one) => one.disabled === true),
      run: () => picker.show(),
    },
  ]
}
