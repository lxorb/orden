import { err, failure, ok, type Result } from './result'
import type { AgentPorts } from './agents'
import type { AccountPorts } from './user'
import type { BackendPorts } from './backend'
import type { ChatPorts } from './chats'
import type { FilePorts } from './files'
import type { ImportPorts } from './import'
import type { PartPorts } from './loading'
import type { NoticePorts } from './notices'
import type { PreviewPorts } from './previews'
import type { ReaderPorts } from './reader'
import type { SettingsPorts, SettingsWindowPort } from './settings'
import type { SharingPorts } from './sharing'
import type { KeySeen, LargePicture, QuickAddPrefill, SheetId, Source, SurfacePorts } from './surfaces'
import type { SyncPorts } from './sync-client'
import type { TerminalPorts } from './terminal'
import type { ThemePorts } from './theme'
import { NO_TIME_PLACES, type TimePorts } from './time'
import type { VoicePorts } from './voice'
import { NO_WEB_PAGES, type WebPorts } from './web'
import type { WritePorts } from './writes'
import { NO_WORKSPACE_NOTES, NO_WORKSPACE_VIEW, type WorkspacePorts } from './workspace'

export type PortMap = AccountPorts &
  AgentPorts &
  BackendPorts &
  ChatPorts &
  FilePorts &
  ImportPorts &
  NoticePorts &
  PartPorts &
  PreviewPorts &
  ReaderPorts &
  SettingsPorts &
  SharingPorts &
  SurfacePorts &
  SyncPorts &
  TerminalPorts &
  ThemePorts &
  TimePorts &
  VoicePorts &
  WebPorts &
  WorkspacePorts &
  WritePorts
export type PortName = keyof PortMap
const provided: Partial<PortMap> = {}
const waiting = new Map<PortName, (() => void)[]>()
export function providePort<Name extends PortName>(name: Name, port: PortMap[Name]): () => void {
  provided[name] = port
  const uses = waiting.get(name) ?? []
  waiting.delete(name)
  for (const use of uses) use()
  return () => {
    if (provided[name] === port) Reflect.deleteProperty(provided, name)
  }
}
export function portOf<Name extends PortName>(name: Name): Result<PortMap[Name]> {
  const port: PortMap[Name] | undefined = provided[name]
  return port ? ok(port) : err(failure('contracts', 'missing', `no module has provided the port '${name}' yet`))
}
export function needPort<Name extends PortName>(name: Name): PortMap[Name] {
  const found = portOf(name)
  if (!found.ok) throw new Error(found.error.message)
  return found.value
}
export const portProvided = (name: PortName): boolean => provided[name] !== undefined
export function unawaited(sent: Promise<unknown>): void {
  void sent
}
export function whenPortProvided<Name extends PortName>(name: Name, use: (port: PortMap[Name]) => void): void {
  if (portProvided(name)) use(needPort(name))
  else {
    const uses = waiting.get(name) ?? []
    uses.push(() => use(needPort(name)))
    waiting.set(name, uses)
  }
}
const NO_SETTINGS_WINDOW: SettingsWindowPort = {
  open: false,
  at: null,
  historyOpen: false,
  space: null,
  show: () => undefined,
}
export const syncStore = () => provided['sync.store'] ?? null
export const searching = () => provided.search ?? null
export const webPages = () => provided['web.pages'] ?? NO_WEB_PAGES
export const workspaceNotes = () => provided['workspace.notes'] ?? NO_WORKSPACE_NOTES
export const workspaceView = () => provided['workspace.view'] ?? NO_WORKSPACE_VIEW
export const settingsWindow = () => provided['settings.window'] ?? NO_SETTINGS_WINDOW
export function settingsRoot(): string | null {
  const { space } = settingsWindow()
  if (space !== null) return space
  return workspaceView().activeRoot
}
export const askSheet = async (id: SheetId): Promise<void> => provided['shell.sheets']?.ask(id)
export const showQuickAdd = (prefill?: QuickAddPrefill): void => provided['quick-add.show']?.show(prefill)
export const showCard = (source: Source, close: () => void): (() => void) =>
  provided['shell.card']?.(source, close) ?? (() => undefined)
export const showPictures = (source: Source, pictures: readonly LargePicture[], start = 0) =>
  provided['pictures.large']?.show(source, pictures, start)
export const showLarge = (source: Source, url: string, name = '') => showPictures(source, [{ url, name }])
export const iconChoosing = () => provided['icons.choice'] ?? null
export const keyPressed = (id: string, event: KeySeen): boolean => provided.keys?.pressed(id, event) ?? false
export const keyHint = (id: string): string | undefined => provided.keys?.hint(id)
export const timePlaces = () => provided['time.places'] ?? NO_TIME_PLACES
export function showTime(spec: string): boolean {
  provided['time.open']?.show(spec)
  return portProvided('time.open')
}
export function sayNotice(words: string): void {
  if (words)
    whenPortProvided('shell.notice', (notice) => {
      notice.say(words)
    })
}
export const focusEditorRegion = (): boolean => provided['shell.focus']?.editor() ?? false
export const focusShownPane = (): boolean => provided['shell.focus']?.shown() ?? false
export const keyboardInApp = (has: boolean): void => provided['shell.focus']?.inApp(has)
