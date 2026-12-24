import { pressLoaded } from '@orden/contracts'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import { passOn } from '../../gates/src/api'
import { asked, type PassIntent } from './asked.svelte'
import { FIRST_VIEW, writeView } from './view'

function passTab(): Tab | null {
  return workspace.singleHere('pass')
}
export function openPass(intent: PassIntent | null = null): Tab | null {
  if (!passOn()) return null
  if (intent) asked.intent = intent
  const open = passTab()
  if (open) {
    workspace.activate(open.id)
    return open
  }
  return workspace.openUnsaved('pass', writeView(FIRST_VIEW), 'Pass')
}
export async function lockPass(): Promise<void> {
  const { pass } = await pressLoaded(() => import('./store.svelte'))
  pass.lock()
}
export async function quietPass(): Promise<void> {
  const [{ pass }, { autofill }] = await Promise.all([import('./store.svelte'), import('./autofill')])
  autofill.quiet()
  pass.lock()
}
