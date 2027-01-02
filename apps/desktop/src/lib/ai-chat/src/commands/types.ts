import type {
  Command,
  Effort,
  Limit,
  Mode,
  NoticeCode,
  Part,
  Provider,
  Stop,
  Thread,
  Turn,
} from '../../../ai-providers/src/api'
import type { ReviewPanel } from '../review/review.svelte'

export interface Way {
  mode?: Mode
  model?: string
  effort?: Effort
  command?: boolean
}
export interface Once extends Way {
  signal?: AbortSignal
  goes?: () => boolean
}
export interface Ended {
  stop: Stop
  error?: string
  turn: Turn | null
  limit?: Limit
  outside?: boolean
}
export interface Attached {
  label: string
  text: string
}
export type Among = Pick<Extract<Part, { kind: 'notice' }>, 'threads' | 'limits'>
export interface Panel extends ReviewPanel {
  send(text: string, thread?: Thread, once?: Way): void
  newThread(): void
  showThreads(query?: string): void
  rename(name?: string, id?: string): Promise<void>
  branch(name?: string): Promise<void>
  exportThread(): Promise<void>
  noteFrom(text: string): Promise<void>
  archive(): Promise<void>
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
  readonly root: string | null
  readonly provider: Provider | null
  ensure(): Thread
  voice(on?: boolean): void
  turn(thread: Thread, text: string, once?: Once, attached?: readonly Attached[]): Promise<Ended>
  adopt(thread: Thread): void
  line(thread: Thread, text: string, code?: NoticeCode, among?: Among): void
  commandedIn(thread: Thread): () => void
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
