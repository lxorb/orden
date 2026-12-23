import { isLeaving, leave, settleUp, trayKeeper, tuckedAway, writeOwed } from '../../parting/src/api'
import { currentWindow, isDesktop, isMobile } from '../../platform/src/api'
import { install, settled, settledForInstaller, updates } from '../../updates/src/api'
import { agentMarks } from './agent-marks.svelte'
import { workspace } from './workspace.svelte'

interface Quitting {
  holdToQuit(): Promise<void>
}
export async function guardClose(quitting: () => Promise<Quitting>): Promise<void> {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (isMobile) settleUp()
      else writeOwed()
    } else if (isMobile) void workspace.loadTree()
  })
  addEventListener('blur', () => writeOwed())
  addEventListener('pagehide', () => settleUp())
  const window = await currentWindow()
  await window.onCloseRequested((event) => void onClose(event, window))
  if (isDesktop) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const own = getCurrentWindow()
    await own.listen('orden://quit', () => void quit(window))
    await own.listen('orden://update-settle', () => void settledForInstaller())
    await own.listen('orden://quit-hold', () => void (async () => (await quitting()).holdToQuit())())
  }
}
interface Closing {
  preventDefault(): void
}
interface Closable {
  destroy(): Promise<void>
}
async function onClose(event: Closing, window: Closable) {
  if (isDesktop) event.preventDefault()
  writeOwed()
  if (!isDesktop) return
  const hide = agentMarks.holding ? agentMarks.hide : trayKeeper()
  if (hide && (await hide())) tuckedAway()
  else await quit(window)
}
async function quit(window: Closable): Promise<void> {
  if (isLeaving()) return
  leave(true)
  try {
    await settled()
    await install(updates.channel, true)
  } finally {
    await window.destroy().catch((error: unknown) => {
      leave(false)
      throw error
    })
  }
}
