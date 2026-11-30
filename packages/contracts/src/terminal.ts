import type { TabMenuEntry } from './tab-kinds'

export interface TerminalShell {
  readonly id: string
}
export interface TerminalLinesPort {
  readonly typeIn: (
    line: string,
    pick: (shells: readonly TerminalShell[], chosen: TerminalShell | undefined) => TerminalShell | undefined,
  ) => Promise<boolean>
}
interface TerminalMakingPort {
  readonly open: (shell?: string) => Promise<void>
  readonly shells: (open: (shell: string) => void) => Promise<TabMenuEntry[]>
  readonly warm: () => Promise<void>
  readonly pickHost: (pane?: string) => Promise<void>
  readonly online: () => Promise<void>
}
interface TerminalJudgePort {
  readonly runsFree: (
    program: string,
    args: readonly string[],
    programs: readonly string[],
    folder: string,
  ) => Promise<boolean>
}
export type KeyOwner = 'app' | 'shell'
export interface TerminalKeyRow {
  readonly ids: readonly string[]
  readonly keys: string
  readonly label: string
  readonly says: string
  readonly initial: KeyOwner
  readonly locked: boolean
  readonly mine: boolean
  readonly still: string | null
}
export interface TerminalKeys {
  owner(command: string): KeyOwner | null
  rows(): readonly TerminalKeyRow[]
  wayOf(row: TerminalKeyRow): KeyOwner
  give(row: TerminalKeyRow, way: KeyOwner | null): void
  asksFirst(): boolean
  setAsksFirst(on: boolean): void
}
interface TerminalKeysPort {
  readonly keys: () => Promise<TerminalKeys>
}
interface TerminalGoingPort {
  readonly goTo: (tabId: string, folder: string) => Promise<boolean>
}
export interface TerminalPorts {
  readonly 'terminal.going': TerminalGoingPort
  readonly 'terminal.judge': TerminalJudgePort
  readonly 'terminal.keys': TerminalKeysPort
  readonly 'terminal.lines': TerminalLinesPort
  readonly 'terminal.making': TerminalMakingPort
}
