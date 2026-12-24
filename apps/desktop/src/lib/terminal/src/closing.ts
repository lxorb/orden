import { untilLoaded } from '@orden/contracts'
import { writing } from '../../parting/src/api'
import { termOf } from '@orden/online/term'
import { isOnlineTab } from '../../online-terms/src/api'
import { invoke, quietly } from '../../platform/src/api'
import { isUnsaved, type Tab } from '../../documents/src/api'
import { gone, left, placeOf, shellTabs } from './leaving.svelte'
import { orMayRun } from './or-say'
import { ptyOf, sessionEnded } from './running'
import { readSpec } from './spec'

const shellsOf = (tabs: readonly Tab[]) => tabs.filter((tab) => tab.kind === 'terminal' && !isOnlineTab(tab))
export async function mayEnd(closing: readonly Tab[], every: readonly Tab[] = closing): Promise<(() => void) | null> {
  if (!(await mayStop(closing))) return null
  const ending = await onlineEnding(closing, every)
  if (!ending) return null
  return () => {
    for (const tab of gone(shellsOf(closing))) left(tab, { by: 'person' })
    writing(endSessions(gone(ending)))
  }
}
async function onlineEnding(closing: readonly Tab[], every: readonly Tab[]): Promise<Tab[] | null> {
  const loose = unkeptOnline(closing, every)
  const [one] = loose
  if (!one) return []
  const { prompt } = await import('../../ui-kit/src/api')
  const answer = await prompt.choose({
    title: loose.length === 1 ? `End ${one.shown}?` : 'End these online terminals?',
    detail: `Saved nowhere, a session kept running is found again in Settings, Terminal.`,
    options: [
      { id: 'cancel', label: 'Cancel' },
      { id: 'end', label: 'End', danger: true },
      { id: 'keep', label: 'Keep running', primary: true },
    ],
  })
  if (answer === 'end') return loose
  return answer === 'keep' ? [] : null
}
function unkeptOnline(closing: readonly Tab[], every: readonly Tab[]): Tab[] {
  const going = new Set(closing.map((one) => one.id))
  return closing.filter(
    (tab) =>
      isOnlineTab(tab) &&
      isUnsaved(tab.note) &&
      !sessionEnded(tab.id) &&
      !every.some((other) => !going.has(other.id) && other.note === tab.note),
  )
}
async function endSessions(tabs: readonly Tab[]): Promise<void> {
  if (!tabs.length) return
  const { endSession } = await untilLoaded(() => import('./online/calls'))
  await Promise.all(
    tabs.flatMap((tab) => {
      const session = termOf(tab.doc)?.session
      return session ? [orMayRun(tab.shown, endSession(session))] : []
    }),
  )
}
async function runs(tab: Tab, closing: readonly Tab[]): Promise<boolean> {
  const spec = readSpec(tab.doc)
  const key = spec?.key
  if (!key || shellTabs().some((one) => !closing.includes(one) && placeOf(one).key === key)) return false
  const id = ptyOf(tab.id)
  const idle = id !== undefined && (await invoke<unknown>('pty_busy', { id }).catch(quietly)) === false
  if (idle) return false
  const [{ heldRows }, { held, onHost }] = await Promise.all([import('./remote/held.svelte'), import('./ending')])
  const row = (await heldRows()).find((one) => one.key === key)
  if (row?.ended || row?.watched) return false
  if (id !== undefined) return true
  if (row) return row.host !== null || row.program !== null
  return (await held(key)) || (await onHost(spec)) !== null
}
async function mayStop(closing: readonly Tab[]): Promise<boolean> {
  const shells = shellsOf(closing)
  const busy = await Promise.all(shells.map((tab) => runs(tab, closing)))
  const asking = shells.filter((_, at) => busy[at])
  const [only] = asking
  if (!only) return true
  const { prompt } = await import('../../ui-kit/src/api')
  return prompt.confirm({
    title: asking.length === 1 ? `Stop what is running in ${only.shown}?` : 'Stop what is running in these terminals?',
    confirmLabel: 'Stop',
    danger: true,
  })
}
