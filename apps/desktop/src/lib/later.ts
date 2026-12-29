import { retireChats } from './accounts/src/api'
import { writer } from './documents/src/api'
import { eachInTurn, type Step, startup, type Stops } from './launch/src/api'
import { choices } from './modes/src/api'
import { noteParts } from './note-parts'
import { isDesktop, isNative, log, platform, quietly } from './platform/src/api'
import { carryScratchpad, carrySyncStores, clearOwed, convertAll, keepWorking } from './web-backend/src/api'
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
  ['former health data', async () => (await import('./held-database/src/api')).dropDatabase('orden-health')],
]
export function startLater(stops: Stops): void {
  void import('./sync-client/src/api').then(({ connect }) => {
    connect()
  })
  void Promise.resolve()
    .then(writer)
    .catch((error: unknown) => log('warn', `the writer of open notes: ${String(error)}`))
  void import('./usage/src/api').then((one) => one.watchUsage(reporting)).then(stops.keep)
  if (isDesktop) {
    void outsideHearing().then(({ hearOutside }) => hearOutside())
    if (__ORDEN_APP__ === 'orden') void oneWindow()
    void import('./crash-reports/src/api').then((one) => one.watchCrashes(reporting)).then(stops.keep)
  }
  void startup.turn('right').then(() => {
    startRight(stops)
  })
}
function startRight(stops: Stops): void {
  void choices.findPandoc()
  void Promise.all([import('./views/src/api'), import('./rows/src/api')]).then(([one]) => one.startRunner())
  void featureGates().then(({ whenChatsOn, whenExplorerOn, whenOn, whenPassOn, whenTimeOn }) => {
    whenPassOn(
      () => {
        if (__ORDEN_APP__ === 'orden') void import('./pass-sync/src/api').then((one) => one.startPassSync())
      },
      () => {
        if (__ORDEN_APP__ === 'orden') void import('./pass-sync/src/api').then((one) => one.quietPass())
      },
    )
    whenChatsOn(() => {
      if (__ORDEN_APP__ === 'orden') void import('./chats-client/src/api').then((one) => one.wakeChats())
    })
    whenTimeOn(() => {
      if (__ORDEN_APP__ === 'orden') void import('./time/src/api').then((one) => one.wakeTime())
    })
    whenExplorerOn()
    if (__ORDEN_APP__ !== 'orden') whenOn({ on: () => false, kind: 'terminal', name: () => 'Terminal' })
  })
  void retireChats()
    .then((one) => one.forgetRetiredChatsHere())
    .catch(quietly)
  if (__ORDEN_APP__ === 'orden') {
    void import('./tasks-model/src/api').then(({ startTodos }) => startTodos())
    void import('./todo-reminders/src/api').then((one) =>
      one.startTodoReminders(() => import('./quitting/src/api').then(({ residency }) => residency.apply())),
    )
    void import('./chats-client/src/api').then((one) => one.chatsAskedByNotes())
    void import('./explorer/src/api')
    void import('./terminal/src/api')
  }
  void import('./scratchpad/src/api').then((one) => one.wakeScratchpad())
  if (!isNative) void noteParts()
  void import('./pdf/src/api')
  void blankTabs()
  void import('./overview/src/api').then((one) => one.wakeFaces())
  void import('./auto-tidy/src/api').then((one) => stops.keep(one.startAutoTidy()))
  void eachInTurn(FORMER)
  const answering = import('./notice-ports')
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
    ['working folders of deleted spaces', () => clearOwed()],
    ['working folders', () => keepWorking()],
    ...heard,
  ]).catch((error: unknown) => log('warn', `after the spaces moved in: ${String(error)}`))
  if (__ORDEN_APP__ === 'orden')
    void import('./quick-add/src/api').then((one) => one.quickAnywhere()).then((one) => stops.keep(one.listen()))
}
