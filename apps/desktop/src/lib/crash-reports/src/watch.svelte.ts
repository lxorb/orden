import { every, log, invoke, oneAtATime } from '../../platform/src/api'
import { crashAsk, crashAskDue } from '../../surfaces/src/api'
import { updates } from '../../updates/src/api'
import { hearHere } from '../../windows/src/api'
import { workspace } from '../../workspace/src/api'
import { crashReports } from './choice.svelte'
import { nativeSending, sendWaiting } from './send'

const ALIVE = 2000
const SHAPED = 2000
const AGAIN = 6 * 60 * 60 * 1000
const TOLD = 'orden://crash-report'
function kindsOf(tabs: readonly { kind: string }[]): Record<string, number> {
  const kinds: Record<string, number> = {}
  for (const tab of tabs) {
    if (/^[a-z][a-z-]{0,23}$/.test(tab.kind)) kinds[tab.kind] = (kinds[tab.kind] ?? 0) + 1
  }
  return kinds
}
export function watchForCrashes(sending: boolean): () => void {
  const alive = () => {
    void invoke('crash_alive', { visible: document.visibilityState === 'visible' }).catch(() => undefined)
  }
  alive()
  const stopBeating = every(alive, ALIVE)
  document.addEventListener('visibilitychange', alive)
  let shaping: ReturnType<typeof setTimeout> | undefined
  const stopShape = $effect.root(() => {
    $effect(() => {
      const kinds = kindsOf(workspace.tabs)
      clearTimeout(shaping)
      shaping = setTimeout(() => {
        void invoke('crash_context', { kinds }).catch(() => undefined)
      }, SHAPED)
    })
  })
  const stopWatching = () => {
    stopBeating()
    clearTimeout(shaping)
    stopShape()
    document.removeEventListener('visibilitychange', alive)
  }
  if (!sending) return stopWatching
  const how = nativeSending(
    () => crashReports.on,
    () => updates.channel,
  )
  let ended = false
  const sendAll = oneAtATime(() =>
    sendWaiting(how).catch((error: unknown) => log('warn', `crash reports: ${String(error)}`)),
  )
  const send = () => {
    if (!ended && !crashAskDue() && !crashReports.asking) void sendAll()
  }
  let stopAnswer: (() => void) | null = null
  const listening = hearHere(TOLD, send).catch(() => () => undefined)
  void Promise.all([invoke<boolean>('crash_hang_ended').catch(() => false), listening]).then(([hung]) => {
    if (ended) return
    if (hung) {
      crashReports.askAfterHang()
      void crashAsk.ask()
    }
    stopAnswer = $effect.root(() => {
      $effect(() => {
        if (!crashReports.asking) send()
      })
    })
  })
  const stopSending = every(send, AGAIN)
  return () => {
    ended = true
    stopWatching()
    stopSending()
    stopAnswer?.()
    void listening.then((stop) => stop())
  }
}
