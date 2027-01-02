import { door } from '@orden/markdown/door'
import { account } from './accounts/src/api'
import { busy, guardDrops, outsideDrops, reloading, viewport } from './ui-kit/src/api'
import { installAiRunner } from './ai-chat/src/api'
import { joining } from './sharing/src/api'
import {
  collectErrors,
  every,
  log,
  isDesktop,
  onTheActivity,
  factsOfLaunch,
  invoke,
  mark,
  stallWatch,
  tellRefused,
  whileWaiting,
} from './platform/src/api'
import { startup, Stops } from './launch/src/api'
import { choices, modes, textSize } from './modes/src/api'
import { warmDoors } from './features'
import './sync-left/src/api'
import { settings } from './settings/src/api'
import { forgetDeveloper, hiddenKinds } from './gates/src/api'
import { gate } from './onboarding/src/api'
import { shortcuts } from './shortcuts/src/api'
import { theme } from './theme/src/api'
import { fetchAcross } from './documents/src/api'
import { settled, updates } from './updates/src/api'
import { acrossStarting, closing, workspace } from './workspace/src/api'
import { loadsAfter, onceLoaded, providePort, unawaited, pressLoaded, whenLoaded } from '@orden/contracts'

providePort('keys', {
  pressed: (id, event) => shortcuts.pressed(id, event),
  hint: (id) => shortcuts.hint(id),
})
const DAY = 24 * 60 * 60 * 1000
const pdfs = onceLoaded(() => import('./pdf/src/api').then((one) => one.handed()), 'pressed')
async function openPdfs(paths: readonly string[]) {
  const { showPdfs } = await pressLoaded(pdfs)
  await showPdfs(paths)
}
async function listenForAgents(): Promise<() => void> {
  if (!__AI__ || !isDesktop) return () => undefined
  const heard = door(() => import('./agents/src/api').then((one) => one.agentsUi()).then(({ start }) => start()))
  const { hearAgents } = await import('./automation/src/api')
  const stop = await hearAgents((event) => whenLoaded(heard, (hear) => hear(event)))
  const now = await invoke('agents_state').catch(() => null)
  if (now?.approvals.length || now?.questions.length || now?.connected.length) unawaited(heard())
  return stop
}
export function start(): () => void {
  mark('start')
  loadsAfter(startup.turn('doors'))
  collectErrors()
  void startup.turn('doors').then(async () => (await stallWatch()).watchStalls())
  void startup.turn('doors').then(async () => (await import('./repaints/src/api')).repaints.watch())
  void startup
    .turn('doors')
    .then(async () => (await import('./theme-looks/src/api')).store.keepUp())
    .catch((error: unknown) => log('warn', `themes: ${String(error)}`))
  factsOfLaunch(() => `${workspace.spaces.length} spaces, ${workspace.tabs.length} tabs`)
  viewport.start()
  theme.init()
  whenLoaded(
    () => import('./theme-looks/src/api'),
    (one) => void one.syncLook(),
  )
  modes.restore()
  shortcuts.restore()
  hiddenKinds.restore()
  forgetDeveloper()
  choices.restore()
  gate.restore()
  const settling = setTimeout(() => {
    startup.settled = true
  }, 20_000)
  if (__AI__) installAiRunner()
  account.forgetWithSession(() => {
    whenLoaded(
      () => import('./sync-client/src/api'),
      ({ syncTrouble }) => syncTrouble.forget(),
    )
  })
  mark('stores restored')
  if (theme.offerContrast) settings.show('appearance')
  const stops = new Stops()
  const guarded = closing()
    .then((one) => one.guardClose(() => import('./quitting/src/api')))
    .catch((error: unknown) => log('warn', `quit is not heard: ${String(error)}`))
  const byLink = joining.covering
  const restoring = workspace.restore(!byLink)
  const sitting = restoring.catch(() => undefined)
  void restoring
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
  whenLoaded(
    () => import('./quitting/src/api'),
    ({ residency }) => void residency.apply(),
  )
  whenLoaded(
    () => import('./trash/src/api'),
    ({ trash }) => {
      void trash.sweep()
      stops.keep(every(() => void trash.sweep(), DAY))
    },
  )
  whileWaiting((until) => void busy.run('Waiting for another window', () => until))
  whenLoaded(
    () => import('./history/src/api'),
    ({ recovery }) => stops.keep(recovery.start()),
  )
  const stopStrayDrops = guardDrops((paths) => void openPdfs(paths))
  const stopReloading = reloading.watch(async () => {
    await settled()
    return !workspace.writing && !busy.active
  })
  const stopLooking = updates.start()
  const followed = joining.start(account.restore(), sitting)
  startup.asks(byLink ? [sitting, followed] : [sitting])
  if (byLink)
    void Promise.all([followed, sitting]).then(([, fresh]) =>
      fresh && joining.unopened ? workspace.openFirstNote() : undefined,
    )
  void warmDoors().catch(() => {
    // Answered by reloading.svelte.ts.
  })
  fetchAcross(() => acrossStarting().then(({ startAcross }) => startAcross()))
  if (!document.documentElement.dataset.demo) tellRefused()
  if (isDesktop) {
    whenLoaded(outsideDrops, ({ hearOutsideDrops }) => {
      void hearOutsideDrops()
        .then(stops.keep)
        .catch((error: unknown) => log('warn', `outside drops: ${String(error)}`))
    })
  }
  void startup
    .turn('rooms')
    .then(() => import('./later'))
    .then((one) => one.startLater(stops))
  whenLoaded(textSize, (one) => stops.keep(one.watchTextSize()))
  whenLoaded(
    () => import('./ui-controls/src/api'),
    (one) => stops.keep(one.hidePointerWhileTyping()),
  )
  return () => {
    stops.end()
    clearTimeout(settling)
    stopReloading()
    stopStrayDrops()
    stopLooking()
  }
}
