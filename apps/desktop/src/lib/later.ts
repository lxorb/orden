import { untilLoaded } from '@orden/contracts'
import { retireChats } from './accounts/src/api'
import { writer } from './documents/src/api'
import { eachInTurn, type Step, startup, type Stops } from './launch/src/api'
import { noteParts } from './note-parts'
import { isDesktop, isNative, log, platform, quietly } from './platform/src/api'
import { carryScratchpad, carrySyncStores, convertAll, keepWorking } from './web-backend/src/api'
import { oneWindow } from './web-tab/src/api'
import { blankTabs, featureGates, outsideHearing, workspace } from './workspace/src/api'

const reporting = !import.meta.env.DEV && !__DRIVEABLE__
const FORMER: readonly Step[] = [
  ...(__AI__ && isDesktop
    ? [['former keyring name', async () => (await import('./ai-providers/src/api')).carryKeys()] as const]
    : []),
  ...(isNative
    ? []
    : [['former sync stores', carrySyncStores] as const, ['former scratchpad', carryScratchpad] as const]),
]
export function startLater(stops: Stops): void {
  void untilLoaded(() => import('./sync-client/src/api')).then(({ connect }) => {
    connect()
  })
  void Promise.resolve()
    .then(writer)
    .catch((error: unknown) => log('warn', `the writer of open notes: ${String(error)}`))
  void untilLoaded(() => import('./usage/src/api').then((one) => one.watchUsage(reporting))).then(stops.keep)
  if (isDesktop) {
    void untilLoaded(outsideHearing).then(({ hearOutside }) => hearOutside())
    if (__ORDEN_APP__ === 'orden') void untilLoaded(oneWindow)
    void untilLoaded(() => import('./crash-reports/src/api').then((one) => one.watchCrashes(reporting))).then(
      stops.keep,
    )
  }
  void startup.turn('right').then(() => {
    startRight(stops)
  })
}
function startRight(stops: Stops): void {
  void untilLoaded(() =>
    Promise.all([import('./views/src/api'), import('./rows/src/api')]).then(([one]) => one.startRunner()),
  )
  void untilLoaded(featureGates).then(({ whenChatsOn, whenExplorerOn, whenOn, whenPassOn, whenTimeOn }) => {
    whenPassOn(
      () => {
        if (__ORDEN_APP__ === 'orden')
          void untilLoaded(() => import('./pass-sync/src/api').then((one) => one.startPassSync()))
      },
      () => {
        if (__ORDEN_APP__ === 'orden')
          void untilLoaded(() => import('./pass-sync/src/api').then((one) => one.quietPass()))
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
  void retireChats()
    .then((one) => one.forgetRetiredChatsHere())
    .catch(quietly)
  if (__ORDEN_APP__ === 'orden') {
    void untilLoaded(() => import('./tasks-model/src/api')).then(({ startTodos }) => startTodos())
    void untilLoaded(() => import('./todo-reminders/src/api')).then((one) => one.startTodoReminders())
    void untilLoaded(() => import('./chats-client/src/api').then((one) => one.chatsAskedByNotes()))
    void untilLoaded(() => import('./explorer/src/api'))
    void untilLoaded(() => import('./terminal/src/api'))
  }
  void untilLoaded(() => import('./scratchpad/src/api').then((one) => one.wakeScratchpad()))
  void untilLoaded(noteParts)
  void untilLoaded(() => import('./pdf/src/api'))
  void untilLoaded(blankTabs)
  void untilLoaded(() => import('./overview/src/api').then((one) => one.wakeFaces()))
  void untilLoaded(() => import('./auto-tidy/src/api')).then((one) => stops.keep(one.startAutoTidy()))
  void eachInTurn(FORMER)
  const answering = untilLoaded(() => import('./notice-ports'))
  if (!isDesktop) return
  void answering.then(({ hearPresses }) => hearPresses()).then(stops.keep)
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
  void eachInTurn([
    ['spaces moved in', () => convertAll(workspace)],
    ['working folders', () => keepWorking()],
    ...heard,
  ]).catch((error: unknown) => log('warn', `after the spaces moved in: ${String(error)}`))
  if (__ORDEN_APP__ === 'orden')
    void untilLoaded(() => import('./quick-add/src/api').then((one) => one.quickAnywhere())).then((one) =>
      stops.keep(one.listen()),
    )
}
