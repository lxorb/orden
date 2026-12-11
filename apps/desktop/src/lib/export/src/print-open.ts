import { EVERYWHERE } from '@orden/contracts'
import { busy } from '../../ui-kit/src/api'
import { openOut } from './context'
import { picker } from './picker.svelte'
import { printNote } from './print'
import { workspace } from '../../workspace/src/api'

export async function printOpen(): Promise<void> {
  const kind = workspace.active?.kind
  if (kind !== 'canvas' && kind !== 'pages') {
    await printNote()
    return
  }
  const open = openOut()
  if (kind === 'canvas') {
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
