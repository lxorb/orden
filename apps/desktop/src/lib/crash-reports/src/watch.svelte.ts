import { listen } from '@tauri-apps/api/event'
import { heardElsewhere, log, invoke } from '../../platform/src/api'
import { CRASH_REPORTS, crashAsk, crashAskDue } from '../../surfaces/src/api'
import { updates } from '../../updates/src/api'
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
  const beating = setInterval(alive, ALIVE)
  document.addEventListener('visibilitychange', alive)
  const unheard = heardElsewhere([CRASH_REPORTS], () => crashReports.heard())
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
    clearInterval(beating)
    clearTimeout(shaping)
    stopShape()
    document.removeEventListener('visibilitychange', alive)
    unheard()
  }
  if (!sending) return stopWatching
  const how = nativeSending(
    () => crashReports.on,
    () => updates.channel,
  )
  let going = false
  let ended = false
  const send = () => {
    if (ended || going || crashAskDue() || crashReports.asking) return
    going = true
    void sendWaiting(how)
      .catch((error: unknown) => log('warn', `crash reports: ${String(error)}`))
      .finally(() => (going = false))
  }
  let stopAnswer: (() => void) | null = null
  void invoke<boolean>('crash_hang_ended')
    .catch(() => false)
    .then((hung) => {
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
  const again = setInterval(send, AGAIN)
  let unlisten: (() => void) | null = null
  void listen(TOLD, send).then((stop) => (unlisten = stop))
  return () => {
    ended = true
    stopWatching()
    clearInterval(again)
    stopAnswer?.()
    unlisten?.()
  }
}
