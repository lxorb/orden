import { termOf } from '@orden/online/term'
import { isOnlineTab } from '../../online-terms/src/api'
import { invoke } from '../../platform/src/api'
import { isUnsaved, type Tab } from '../../documents/src/api'
import { isPlain } from './remote/plain'
import { ptyOf, sessionEnded } from './running'
import { hostIdOf, readSpec } from './spec'

export const shown = new Set<string>()
export async function endUnseen(tab: Tab): Promise<void> {
  const spec = readSpec(tab.doc)
  if (shown.has(tab.id) || isOnlineTab(tab) || !spec?.key) return
  const { key, shell, via } = spec
  const host = hostIdOf(shell)
  if (host === null || via) {
    await invoke('pty_end', { key }).catch(() => undefined)
    return
  }
  const { remote } = await import('./remote/hosts.svelte')
  await remote.ready()
  if (!isPlain(host) && !remote.byId(host)?.command) await invoke('remote_end', { host, key }).catch(() => undefined)
}

export async function mayEnd(closing: readonly Tab[], every: readonly Tab[] = closing): Promise<boolean> {
  if (!(await mayStop(closing))) return false
  const loose = unkeptOnline(closing, every)
  const [one] = loose
  if (!one) return true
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
  if (answer !== 'keep' && answer !== 'end') return false
  if (answer === 'end') void endSessions(loose)
  return true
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
  const { endSession } = await import('./online/calls')
  const sessions = tabs.flatMap((tab) => termOf(tab.doc)?.session ?? [])
  await Promise.all(sessions.map((one) => endSession(one).catch(() => undefined)))
}
async function mayStop(closing: readonly Tab[]): Promise<boolean> {
  const shells = closing.filter((tab) => tab.kind === 'terminal')
  const busy = await Promise.all(
    shells.map(async (tab) => {
      const id = ptyOf(tab.id)
      if (id === undefined) return null
      const running = await invoke<boolean>('pty_busy', { id }).catch(() => false)
      return running ? tab : null
    }),
  )
  const asking = busy.filter((tab): tab is Tab => tab !== null)
  const [only] = asking
  if (!only) return true
  const { prompt } = await import('../../ui-kit/src/api')
  return prompt.confirm({
    title: asking.length === 1 ? `Stop what is running in ${only.shown}?` : 'Stop what is running in these terminals?',
    confirmLabel: 'Stop',
    danger: true,
  })
}
