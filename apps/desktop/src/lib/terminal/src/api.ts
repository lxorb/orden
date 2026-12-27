import { pressLoaded } from '@orden/contracts'
import './leaving.svelte'
import './shell-parts'
import { notify } from '../../notify/src/api'
import { surfaceLoaded } from '../../ui-kit/src/api'
import { openTerminal } from './open'
import { refusalWords } from './online/words'
import type * as Closing from './closing'
import type * as OnlineOpen from './online/open'
import type * as Previews from './previews'
import type * as RemoteOpen from './remote/open'
import type * as Rename from './rename'
import type * as Sessions from './sessions.svelte'
export { historyOf, moveHistory } from './history'
export { setTerminalIcon } from './icon'
export { openTerminal }
export { shellRows } from './open'
export { shellRunning } from './running'
export type { Session } from './sessions.svelte'
export { shells } from './shells.svelte'
export { readSpec, writeSpec } from './spec'
export type { Listed, Refused } from './online/calls'
export { opens, rowOf } from './online/listing'
export { type Destination, destinationOf, type Host, hostFor, said } from './remote/hosts'
export const programJudge = () => import('./agent/free')
export const terminalKeys = () => import('./both-rows')
export const sessions = () => import('./sessions.svelte')
const onlineMachine = () => import('./online/machine.svelte')
export const hostPicking = () => import('./remote/picker.svelte')
const closing = () => import('./closing')
const renaming = () => import('./rename')
const previews = () => import('./previews')
const onlineOpening = () => import('./online/open')
const remoteOpening = () => import('./remote/open')
export const usageOfTab = async (...args: Parameters<typeof Sessions.usageOfTab>) =>
  (await sessions()).usageOfTab(...args)
export const mayEnd = async (...args: Parameters<typeof Closing.mayEnd>) => (await closing()).mayEnd(...args)
export const renameTerminal = async (...args: Parameters<typeof Rename.renameTerminal>) =>
  (await renaming()).renameTerminal(...args)
export const scrollbackOf = async (...args: Parameters<typeof Previews.scrollbackOf>) =>
  (await previews()).scrollbackOf(...args)
export const openOnline = async (...args: Parameters<typeof OnlineOpen.openOnline>) =>
  (await pressLoaded(onlineOpening)).openOnline(...args)
export const madeOnline = async (...args: Parameters<typeof OnlineOpen.madeOnline>) =>
  (await pressLoaded(onlineOpening)).madeOnline(...args)
export const openTerm = async (...args: Parameters<typeof OnlineOpen.openTerm>) =>
  (await pressLoaded(onlineOpening)).openTerm(...args)
export const openRemote = async (...args: Parameters<typeof RemoteOpen.openRemote>) =>
  (await pressLoaded(remoteOpening)).openRemote(...args)
export const openAll = async (...args: Parameters<typeof RemoteOpen.openAll>) =>
  (await pressLoaded(remoteOpening)).openAll(...args)
export const connectTo = async (...args: Parameters<typeof RemoteOpen.connectTo>) =>
  (await pressLoaded(remoteOpening)).connectTo(...args)
export const terminalGoing = () => import('./sessions.svelte').then((one) => one.goTo)
export const terminalAgent = () => import('./agent/verbs')
export const terminalTabKind = () => import('./tab-kind').then((one) => one.terminalTabKind)
export const loadTerminalTab = () => import('./TerminalTab.svelte')
export const loadTerminalMark = () => import('./TerminalMark.svelte')
export const loadHostPicker = () => import('./remote/HostPicker.svelte')
async function pickHost() {
  const { hostPicker } = await surfaceLoaded(hostPicking)
  hostPicker.toggle()
}
async function machineTo(on: boolean) {
  const { machine } = await pressLoaded(onlineMachine)
  const refused = await machine.startStop(on)
  const why = refused && refusalWords(refused)
  if (why) notify('Online terminal', why, 'online-machine')
}
export const terminalCommands = {
  'terminal.new': () => void openTerminal(),
  'terminal.turn': () => void pressLoaded(() => import('./turn')).then((one) => one.turnActive()),
  'terminal.remote': () => void pickHost(),
  'terminal.online': () => void openOnline(),
  'terminal.machine-start': () => void machineTo(true),
  'terminal.machine-stop': () => void machineTo(false),
}
