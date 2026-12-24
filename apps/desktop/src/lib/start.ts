import { door } from '@orden/markdown/door'
import { account } from './accounts/src/api'
import type { Overview } from './agent-protocol/src/api'
import { busy, guardDrops, outsideDrops, reloading, viewport } from './ui-kit/src/api'
import { installAiRunner } from './ai-chat/src/api'
import { joining } from './sharing/src/api'
import {
  askWhetherKept,
  collectErrors,
  every,
  forget,
  log,
  isDesktop,
  onTheActivity,
  factsOfLaunch,
  invoke,
  mark,
  stallWatch,
  whileWaiting,
} from './platform/src/api'
import { startup, Stops } from './launch/src/api'
import { choices, modes } from './modes/src/api'
import { warmDoors } from './features'
import { record } from './sync-mirror/src/api'
import { settings } from './settings/src/api'
import { forgetDeveloper, hiddenKinds } from './gates/src/api'
import { gate } from './onboarding/src/api'
import { shortcuts } from './shortcuts/src/api'
import { theme } from './theme/src/api'
import { fetchAcross } from './documents/src/api'
import { settled, updates } from './updates/src/api'
import { acrossStarting, closing, workspace } from './workspace/src/api'
import { providePort, unawaited, untilLoaded, pressLoaded } from '@orden/contracts'

providePort('keys', {
  pressed: (id, event) => shortcuts.pressed(id, event),
  hint: (id) => shortcuts.hint(id),
})
const DAY = 24 * 60 * 60 * 1000
async function openPdfs(paths: readonly string[]) {
  const { showPdfs } = await pressLoaded(() => import('./pdf/src/api').then((one) => one.handed()))
  await showPdfs(paths)
}
async function listenForAgents(): Promise<() => void> {
  if (!__AI__ || !isDesktop) return () => undefined
  const heard = door(() => import('./agents/src/api').then((one) => one.agentsUi()).then(({ start }) => start()))
  const { hearAgents } = await import('./automation/src/api')
  const stop = await hearAgents((event) => void untilLoaded(heard).then((hear) => hear(event)))
  const now = await invoke<Overview | null>('agents_state').catch(() => null)
  if (now?.approvals.length || now?.connected.length) unawaited(untilLoaded(heard))
  return stop
}
export function start(): () => void {
  mark('start')
  collectErrors()
  void startup.turn('doors').then(async () => (await untilLoaded(stallWatch)).watchStalls())
  void startup.turn('doors').then(async () => (await untilLoaded(() => import('./repaints/src/api'))).repaints.watch())
  void startup
    .turn('doors')
    .then(async () => (await import('./theme-looks/src/api')).store.keepUp())
    .catch((error: unknown) => log('warn', `themes: ${String(error)}`))
  factsOfLaunch(() => `${workspace.spaces.length} spaces, ${workspace.tabs.length} tabs`)
  viewport.start()
  theme.init()
  void untilLoaded(() => import('./theme-looks/src/api')).then((one) => one.syncLook())
  modes.restore()
  shortcuts.restore()
  hiddenKinds.restore()
  forgetDeveloper()
  choices.restore()
  gate.restore()
  const settling = setTimeout(() => {
    startup.settled = true
    forget('orden:hints')
    forget('orden:toolbar')
    forget('orden:toolbar-owed')
  }, 20_000)
  if (__AI__) installAiRunner()
  record.restore()
  account.forgetWithSession(() => {
    record.forgetEverything()
    void untilLoaded(() => import('./sync-client/src/api')).then(({ syncTrouble }) => syncTrouble.forget())
  })
  mark('stores restored')
  if (theme.offerContrast) settings.show('appearance')
  const stops = new Stops()
  const guarded = untilLoaded(closing)
    .then((one) => one.guardClose(() => import('./quitting/src/api')))
    .catch((error: unknown) => log('warn', `quit is not heard: ${String(error)}`))
  void workspace
    .restore()
    .then(async () => {
      mark('space restored')
      unawaited(
        startup
          .turn('right')
          .then(() => import('./dictation/src/api'))
          .then((one) => one.finishLeft())
          .catch((error: unknown) => log('warn', `recordings left behind: ${String(error)}`)),
      )
      unawaited(startup.turn('right').then(() => workspace.finishHalves()))
      await guarded
      const { startAutomation } = await (await import('./automation/src/api')).automationStart()
      stops.keep(await startAutomation())
      stops.keep(await listenForAgents())
      if (onTheActivity()) {
        const { startHanded } = await import('./mobile/src/api')
        stops.keep(startHanded())
      }
    })
    .catch((error: unknown) => {
      log('error', `restore: ${error instanceof Error ? error.message : String(error)}`)
    })
  void untilLoaded(() => import('./quitting/src/api')).then(({ residency }) => residency.apply())
  void untilLoaded(() => import('./trash/src/api')).then(({ trash }) => {
    void trash.sweep()
    stops.keep(every(() => void trash.sweep(), DAY))
  })
  whileWaiting((until) => void busy.run('Waiting for another window', () => until))
  void untilLoaded(() => import('./history/src/api')).then(({ recovery }) => stops.keep(recovery.start()))
  const stopStrayDrops = guardDrops((paths) => void openPdfs(paths))
  const stopReloading = reloading.watch(async () => {
    await settled()
    return !workspace.writing && !busy.active
  })
  const stopLooking = updates.start()
  joining.watch()
  void account.restore().then(() => joining.start())
  void warmDoors().catch(() => {
    // Answered by reloading.svelte.ts.
  })
  fetchAcross(() => acrossStarting().then(({ startAcross }) => startAcross()))
  if (isDesktop) {
    void import('./windows/src/api')
      .then(({ hearThenTake }) => hearThenTake('orden://kept-refused', () => unawaited(askWhetherKept())))
      .then(stops.keep)
      .catch((error: unknown) => log('warn', `kept is not heard: ${String(error)}`))
    void outsideDrops()
      .then(({ hearOutsideDrops }) => hearOutsideDrops())
      .then(stops.keep)
      .catch((error: unknown) => log('warn', `outside drops: ${String(error)}`))
  }
  void startup
    .turn('rooms')
    .then(() => untilLoaded(() => import('./later')))
    .then((one) => one.startLater(stops))
  void untilLoaded(() => import('./ui-controls/src/api')).then((one) => stops.keep(one.hidePointerWhileTyping()))
  return () => {
    stops.end()
    clearTimeout(settling)
    stopReloading()
    stopStrayDrops()
    stopLooking()
  }
}
