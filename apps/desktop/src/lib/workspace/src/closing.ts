import { GIVE_UP, isLeaving, leave, settleUp, trayKeeper, tuckedAway, writeOwed, written } from '../../parting/src/api'
import { currentWindow, isDesktop, isMobile, waited } from '../../platform/src/api'
import { installStaged, settledForInstaller } from '../../updates/src/api'
import { agentMarks } from './agent-marks.svelte'
import { workspace } from './workspace.svelte'

interface Quitting {
  quitAsked(): Promise<void>
  holdToQuit(): Promise<void>
}
export async function guardClose(quitting: () => Promise<Quitting>): Promise<void> {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (isMobile) settle()
      else writeOwed()
    } else if (isMobile) void workspace.loadTree()
  })
  addEventListener('pagehide', () => settle())
  const window = await currentWindow()
  await window.onCloseRequested((event) => void onClose(event, window))
  if (isDesktop) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const own = getCurrentWindow()
    await own.listen('orden://quit', () => void quit(window))
    await own.listen('orden://update-settle', () => {
      settle()
      void settledForInstaller(owed)
    })
    await own.listen('orden://quit-ask', () => void (async () => (await quitting()).quitAsked())())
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
export const settle = settleUp
function owed() {
  return Promise.all([workspace.writesSettled(), written()])
}
async function quit(window: Closable): Promise<void> {
  if (isLeaving()) return
  leave(true)
  try {
    settle()
    await Promise.race([owed(), waited(GIVE_UP)])
    await installStaged(true)
  } finally {
    await window.destroy().catch((error: unknown) => {
      leave(false)
      throw error
    })
  }
}
