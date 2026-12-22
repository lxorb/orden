import { portOf } from '@orden/contracts'
import {
  ALL_LABELS,
  type Board,
  type BoardChange,
  type Column,
  columnsOf,
  type Grouping,
  isGrouping,
  movedColumns,
  orderedColumns,
  todos as held,
  dayIn,
  type Filter,
  isSort,
  labelsOf,
  shownTodos,
  type Sort,
  sortedTodos,
  type Todo,
} from '../../tasks-model/src/api'
import { momentNow } from './now'

export const SORT_NAMES: Readonly<Record<Sort, string>> = {
  deadline: 'Deadline',
  priority: 'Priority',
  added: 'Recently added',
  title: 'Title',
  manual: 'Manual',
}
export interface Space {
  readonly id: string
  readonly name: string
}
export interface ShownWorld {
  todos(): readonly Todo[]
  activeSpace(): Space | null
  now(): string
  kept(): unknown
  keep(value: unknown): void
  board(): Board
  arrange(change: BoardChange): unknown
}
export type Where = 'panel' | 'board'
interface Kept {
  sort: Sort
  boardSort: Sort
  done: boolean
  group: Grouping | null
  folded: readonly string[]
  label: string | null
  boardLabel: string | null
}
const LINGER = 900
function keptOf(value: unknown): Kept {
  const read = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  return {
    sort: isSort(read.sort) ? read.sort : 'deadline',
    boardSort: isSort(read.boardSort) ? read.boardSort : isSort(read.sort) ? read.sort : 'deadline',
    done: read.done === true,
    group: isGrouping(read.group) ? read.group : null,
    folded: Array.isArray(read.folded) ? read.folded.filter((one): one is string => typeof one === 'string') : [],
    label: typeof read.label === 'string' ? read.label : null,
    boardLabel: typeof read.boardLabel === 'string' ? read.boardLabel : null,
  }
}
export class Shown {
  label = $state<string | null>(ALL_LABELS)
  sort = $state<Sort>('deadline')
  lingering = $state<readonly string[]>([])
  private day = $state<string | null>(null)
  private panelDone = $state(false)
  group = $state<Grouping | null>(null)
  folded = $state<readonly string[]>([])
  constructor(
    private readonly world: ShownWorld,
    readonly where: Where = 'panel',
  ) {
    const kept = keptOf(world.kept())
    this.sort = where === 'board' ? kept.boardSort : kept.sort
    this.panelDone = kept.done
    this.group = kept.group
    this.folded = kept.folded
    this.label = where === 'board' ? kept.boardLabel : kept.label
  }
  private remember(change: Partial<Kept>): void {
    this.world.keep({ ...keptOf(this.world.kept()), ...change })
  }
  get showDone(): boolean {
    return this.where === 'board' ? this.world.board().done : this.panelDone
  }
  setShowDone(value: boolean): void {
    if (this.where === 'board') this.world.arrange({ done: value })
    else {
      this.panelDone = value
      this.remember({ done: value })
    }
  }
  get now(): string {
    const now = this.world.now()
    return this.day !== null && this.day > dayIn(now) ? now.replace(dayIn(now), this.day) : now
  }
  get today(): string {
    return dayIn(this.now)
  }
  get travelled(): string | null {
    return this.today === dayIn(this.world.now()) ? null : this.today
  }
  travel(day: string | null): void {
    this.day = day
  }
  get grouping(): Grouping {
    return this.world.board().grouping
  }
  setGrouping(value: Grouping): void {
    this.world.arrange({ grouping: value })
  }
  linger(id: string, ms = LINGER): void {
    this.lingering = [...this.lingering.filter((one) => one !== id), id]
    setTimeout(() => (this.lingering = this.lingering.filter((one) => one !== id)), ms)
  }
  get columns(): Column[] {
    const grouping = this.grouping
    return orderedColumns(columnsOf(this.todos, grouping, this.now), this.world.board().columns[grouping])
  }
  async moveColumn(key: string, to: number): Promise<void> {
    const board = this.world.board()
    const saved = board.columns[board.grouping]
    const shown = this.columns.map((one) => one.key)
    const keys = movedColumns(this.world.todos(), board.grouping, saved, shown, key, to)
    await this.world.arrange({ columns: { [board.grouping]: keys } })
  }
  setSort(value: Sort): void {
    this.sort = value
    this.remember(this.where === 'board' ? { boardSort: value } : { sort: value })
  }
  setGroup(value: Grouping | null): void {
    this.group = value
    this.remember({ group: value })
  }
  fold(key: string): void {
    const others = keptOf(this.world.kept()).folded.filter((one) => one !== key)
    this.folded = this.folded.includes(key) ? others : [...others, key]
    this.remember({ folded: this.folded })
  }
  get groups(): Column[] {
    return this.group === null ? [] : columnsOf(this.todos, this.group, this.now)
  }
  setLabel(value: string | null): void {
    this.label = value
    this.remember(this.where === 'board' ? { boardLabel: value } : { label: value })
  }
  get space(): Space | null {
    return this.world.activeSpace()
  }
  get filter(): Filter {
    const label = this.label
    return {
      label: label !== null && this.labels.includes(label) ? label : ALL_LABELS,
      now: this.now,
      done: this.showDone,
      keep: this.lingering,
    }
  }
  get labels(): string[] {
    const shown = shownTodos(this.world.todos(), {
      label: ALL_LABELS,
      now: this.now,
      done: this.showDone,
      keep: this.lingering,
    })
    return labelsOf(shown, { done: true })
  }
  get todos(): Todo[] {
    return sortedTodos(shownTodos(this.world.todos(), this.filter), this.sort, this.lingering)
  }
}
const KEPT = 'orden:todos-shown'
export function shellWorld(todos: () => readonly Todo[]): ShownWorld {
  const workspace = () => {
    const port = portOf('sync.workspace')
    return port.ok ? port.value : null
  }
  const storage = () => {
    const port = portOf('sync.storage')
    return port.ok ? port.value : null
  }
  return {
    todos,
    activeSpace: () => {
      const space = workspace()?.activeSpace ?? null
      return space ? { id: space.id, name: space.name } : null
    },
    now: momentNow,
    kept: () => storage()?.json(KEPT),
    keep: (value) => void storage()?.keepJson(KEPT, value),
    board: () => held.board,
    arrange: (change) => held.arrange(change),
  }
}
