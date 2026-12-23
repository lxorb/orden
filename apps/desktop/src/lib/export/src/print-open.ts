import { EVERYWHERE } from '@orden/contracts'
import { busy } from '../../ui-kit/src/api'
import { openTarget } from './context'
import { picker } from './picker.svelte'
import { printNote } from './print'

export async function printOpen(): Promise<void> {
  const open = openTarget()
  if (open.kind !== 'canvas' && open.kind !== 'pages') {
    await printNote(open)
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
