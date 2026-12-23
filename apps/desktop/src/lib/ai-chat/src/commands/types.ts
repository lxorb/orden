import type { Limit } from '../../../ai-providers/src/api'
import type { Provider } from '../../../ai-providers/src/api'
import type { Command, Effort, Mode, Stop, Thread, Turn, Usage } from '../../../ai-providers/src/api'

export interface Way {
  mode?: Mode
  model?: string
  effort?: Effort
}
export interface Once extends Way {
  signal?: AbortSignal
}
export interface Ended {
  stop: Stop
  error?: string
  turn: Turn | null
  usage: Usage | null
  limit?: Limit
  outside?: boolean
}
export interface Attached {
  label: string
  text: string
}
export interface Panel {
  send(text: string, thread?: Thread, once?: Way): void
  newThread(): void
  showThreads(query?: string): void
  rename(name?: string, id?: string): Promise<void>
  branch(name?: string): void
  exportThread(): Promise<void>
  noteFrom(text: string): Promise<void>
  archive(): void
  remove(): Promise<void>
  stop(): void
  setMode(mode: Mode, thread?: Thread): void
  openModels(): void
  modelNamed(name: string, thread?: Thread): boolean
  setEffort(effort: Effort | 'next', thread?: Thread): void
  setFast(on?: boolean): void
  compact(focus?: string): void
  openContext(): void
  toggleFolded(): void
  text: string
  readonly provider: Provider | null
  ensure(): Thread
  voice(on?: boolean): void
  turn(thread: Thread, text: string, once?: Once): Promise<Ended>
  turnWith(thread: Thread, text: string, attached: readonly Attached[]): Promise<Ended>
  adopt(thread: Thread): void
  touched(thread: Thread): void
  answered(thread: Thread): void
}
export interface CommandContext {
  args: string
  typed?: string
  thread: Thread | null
  panel: Panel
}
export interface PanelCommand extends Command<CommandContext> {
  description?: string
  source?: string
}
