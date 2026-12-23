import { oneWindow } from './web-tab/src/api'
import { door } from '@orden/markdown/door'
import { account, retireChats } from './accounts/src/api'
import { busy, guardDrops, outsideDrops, reloading, viewport } from './ui-kit/src/api'
import { installAiRunner } from './ai-chat/src/api'
import { joining } from './sharing/src/api'
import {
  collectErrors,
  forget,
  log,
  isDesktop,
  platform,
  onTheActivity,
  factsOfLaunch,
  mark,
  stallWatch,
  whileWaiting,
} from './platform/src/api'
import { eachInTurn, type Step, startup, Stops } from './launch/src/api'
import { choices, modes } from './modes/src/api'
import { warmDoors } from './features'
import { record } from './sync-mirror/src/api'
import { settings } from './settings/src/api'
import { forgetDeveloper, hiddenKinds } from './gates/src/api'
import { gate } from './onboarding/src/api'
import { shortcuts } from './shortcuts/src/api'
import { theme } from './theme/src/api'
import { fetchAcross, writer } from './documents/src/api'
import { convertAll, keepWorking } from './web-backend/src/api'
import { settled, updates } from './updates/src/api'
import { acrossStarting, blankTabs, closing, featureGates, outsideHearing, workspace } from './workspace/src/api'
import { providePort, unawaited, untilLoaded } from '@orden/contracts'

providePort('keys', {
  pressed: (id, event) => shortcuts.pressed(id, event),
  hint: (id) => shortcuts.hint(id),
})
const DAY = 24 * 60 * 60 * 1000
async function openPdfs(paths: readonly string[]) {
  const { showPdfs } = await (await import('./pdf/src/api')).handed()
  await showPdfs(paths)
}
async function listenForAgents(): Promise<() => void> {
  if (!__AI__ || !isDesktop) return () => undefined
  const heard = door(() => import('./agents/src/api').then((one) => one.agentsUi()).then(({ start }) => start()))
  const { hearAgents } = await import('./automation/src/api')
  return hearAgents((event) => void heard().then((hear) => hear(event)))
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
    const sweeper = setInterval(() => void trash.sweep(), DAY)
    stops.keep(() => clearInterval(sweeper))
  })
  whileWaiting((until) => void busy.run('Waiting for another window', () => until))
  void untilLoaded(() => import('./history/src/api')).then(({ recovery }) => stops.keep(recovery.start()))
  const stopStrayDrops = guardDrops((paths) => void openPdfs(paths))
  void (async () => (await untilLoaded(closing)).guardClose(() => import('./quitting/src/api')))()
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
  void startup
    .turn('right')
    .then(() => untilLoaded(() => import('./rows/src/api').then(() => import('./views/src/api'))))
    .then((one) => one.startRunner())
  void startup
    .turn('right')
    .then(() => untilLoaded(featureGates))
    .then(({ whenChatsOn, whenExplorerOn, whenOn, whenPassOn, whenTimeOn }) => {
      whenPassOn(
        () => {
          if (__ORDEN_APP__ === 'orden')
            void untilLoaded(() => import('./pass-sync/src/api')).then((one) => one.startPassSync())
        },
        () => {
          if (__ORDEN_APP__ === 'orden')
            void untilLoaded(() => import('./pass-sync/src/api')).then((one) => one.quietPass())
        },
      )
      whenChatsOn(() => {
        if (__ORDEN_APP__ === 'orden')
          void untilLoaded(() => import('./chats-client/src/api').then((one) => one.wakeChats()))
      })
      whenTimeOn(() => {
        if (__ORDEN_APP__ === 'orden') void untilLoaded(() => import('./time/src/api').then((one) => one.wakeTime()))
      })
      whenExplorerOn()
      if (__ORDEN_APP__ !== 'orden') whenOn({ on: () => false, kind: 'terminal', name: () => 'Terminal' })
    })
  void startup
    .turn('right')
    .then(() => retireChats())
    .then((one) => one.forgetRetiredChatsHere())
    .catch(() => undefined)
  if (__ORDEN_APP__ === 'orden')
    void startup
      .turn('right')
      .then(() => untilLoaded(() => import('./tasks-model/src/api')))
      .then(({ startTodos }) => startTodos())
  if (__ORDEN_APP__ === 'orden')
    void startup
      .turn('right')
      .then(() => untilLoaded(() => import('./todo-reminders/src/api')))
      .then((one) => one.startTodoReminders())
  void startup
    .turn('right')
    .then(() => untilLoaded(() => import('./scratchpad/src/api').then((one) => one.wakeScratchpad())))
  void startup.turn('right').then(() => untilLoaded(blankTabs))
  void startup.turn('right').then(() => untilLoaded(() => import('./overview/src/api').then((one) => one.wakeFaces())))
  void startup
    .turn('right')
    .then(() => untilLoaded(() => import('./auto-tidy/src/api')))
    .then((one) => stops.keep(one.startAutoTidy()))
  void startup.turn('rooms').then(() =>
    untilLoaded(() => import('./sync-client/src/api')).then(({ connect }) => {
      connect()
    }),
  )
  if (isDesktop) {
    const heard: Step[] =
      __ORDEN_APP__ === 'orden' && platform() === 'macos'
        ? [
            [
              'shortcuts',
              async () => {
                const { quickShortcuts } = await import('./quick-add/src/api')
                await (await quickShortcuts()).hearShortcuts()
              },
            ],
          ]
        : []
    void startup
      .turn('right')
      .then(() =>
        eachInTurn([
          ['spaces moved in', () => convertAll(workspace)],
          ['working folders', () => keepWorking()],
          ...heard,
        ]),
      )
      .catch((error: unknown) => log('warn', `after the spaces moved in: ${String(error)}`))
    if (__ORDEN_APP__ === 'orden') void startup.turn('rooms').then(() => untilLoaded(oneWindow))
  }
  fetchAcross(() => acrossStarting().then(({ startAcross }) => startAcross()))
  void startup
    .turn('rooms')
    .then(writer)
    .catch((error: unknown) => log('warn', `the writer of open notes: ${String(error)}`))
  const reporting = !import.meta.env.DEV && !__DRIVEABLE__
  if (isDesktop) {
    void startup.turn('rooms').then(() => untilLoaded(outsideHearing).then(({ hearOutside }) => hearOutside()))
    if (__ORDEN_APP__ === 'orden')
      void startup
        .turn('right')
        .then(() => untilLoaded(() => import('./quick-add/src/api').then((one) => one.quickAnywhere())))
        .then((one) => stops.keep(one.listen()))
    void outsideDrops()
      .then(({ hearOutsideDrops }) => hearOutsideDrops())
      .then(stops.keep)
      .catch((error: unknown) => log('warn', `outside drops: ${String(error)}`))
    void startup
      .turn('rooms')
      .then(() => untilLoaded(() => import('./crash-reports/src/api').then((one) => one.watchCrashes(reporting))))
      .then(stops.keep)
  }
  void startup
    .turn('rooms')
    .then(() => untilLoaded(() => import('./usage/src/api').then((one) => one.watchUsage(reporting))))
    .then(stops.keep)
  void untilLoaded(() => import('./ui-controls/src/api')).then((one) => stops.keep(one.hidePointerWhileTyping()))
  return () => {
    stops.end()
    clearTimeout(settling)
    stopReloading()
    stopStrayDrops()
    stopLooking()
  }
}
