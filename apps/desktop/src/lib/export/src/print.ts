import { EVERYWHERE } from '@orden/contracts'
import { renderOptions, type Target } from './context'

export async function printNote(target: Target): Promise<void> {
  const { printNoteSheet } = await import('./exporters')
  await printNoteSheet(target, await renderOptions(target, EVERYWHERE))
}
