import { EVERYWHERE } from '@orden/contracts'
import { busy } from '../../ui-kit/src/api'
import { openTarget, renderOptions } from './context'
import { picker } from './picker.svelte'

export async function printOpen(): Promise<void> {
  const open = openTarget()
  if (open.kind !== 'canvas' && open.kind !== 'pages') {
    const { printNoteSheet } = await import('./exporters')
    await printNoteSheet(open, await renderOptions(open, EVERYWHERE))
    return
  }
  if (open.kind === 'canvas') {
    const { drawingOf, printCanvas } = await import('../../plane/src/api')
    await printCanvas(drawingOf(open, EVERYWHERE))
    return
  }
  const out = await (await import('../../pages/src/api')).pagesOut()
  await out.printPages(out.pagesOutOf(open, EVERYWHERE))
}
export const exportRuns = {
  'export.print': () => busy.start('Printing', () => printOpen(), 'print'),
  'export.picker': () => picker.show(),
}
