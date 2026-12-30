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
  type Takes,
  type Todo,
  type TodoList,
} from '../../tasks-model/src/api'
import { amend, asRecord, isString, stored, stringList } from '../../platform/src/api'
import { distinct } from './acts'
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
  const read = asRecord(value)
  const sort = isSort(read.sort) ? read.sort : 'deadline'
  return {
    sort,
    boardSort: isSort(read.boardSort) ? read.boardSort : sort,
    done: read.done === true,
    group: isGrouping(read.group) ? read.group : null,
    folded: stringList(read.folded) ?? [],
    label: isString(read.label) ? read.label : null,
    boardLabel: isString(read.boardLabel) ? read.boardLabel : null,
  }
}
export class Shown implements TodoList {
  label = $state<string | null>(ALL_LABELS)
  sort = $state<Sort>('deadline')
  private staying = $state.raw<readonly { readonly id: string }[]>([])
  private stills = $state.raw<readonly (readonly Todo[])[]>([])
  private day = $state<string | null>(null)
  private placed = $state.raw<Todo | null>(null)
  private panelDone = $state(false)
  group = $state<Grouping | null>(null)
  folded = $state<readonly string[]>([])
  constructor(
    private readonly world: ShownWorld,
    readonly where: Where = 'panel',
    private readonly takes?: Takes,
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
  shows(id: string): boolean {
    const one = this.world.todos().filter((todo) => todo.id === id)
    return this.kept.includes(id) || shownTodos(one, this.filter, this.takes).length > 0
  }
  stay(id: string): () => void {
    const mine = { id }
    this.staying = [...this.staying, mine]
    return () => void setTimeout(() => (this.staying = this.staying.filter((one) => one !== mine)), LINGER)
  }
  still(todos: readonly Todo[]): () => void {
    this.stills = [...this.stills, todos]
    return () => {
      for (const { id } of todos) this.stay(id)()
      this.stills = this.stills.filter((one) => one !== todos)
    }
  }
  private get all(): readonly Todo[] {
    return distinct([...this.world.todos(), ...this.stills.flat()])
  }
  holdPlace(todo: Todo): void {
    if (this.placed?.id !== todo.id) this.placed = todo
  }
  letPlaceGo(id: string): void {
    if (this.placed?.id === id) this.placed = null
  }
  private get kept(): string[] {
    return this.staying.map((one) => one.id)
  }
  get columns(): Column[] {
    const grouping = this.grouping
    return orderedColumns(columnsOf(this.todos, grouping, this.now), this.world.board().columns[grouping])
  }
  async moveColumn(key: string, to: number): Promise<void> {
    const board = this.world.board()
    const saved = board.columns[board.grouping]
    const shown = this.columns.map((one) => one.key)
    const keys = movedColumns(this.world.todos(), board.grouping, this.now, saved, shown, key, to)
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
    }
  }
  get labels(): string[] {
    const everywhere = { label: ALL_LABELS, now: this.now, done: this.showDone, keep: this.kept }
    return labelsOf(shownTodos(this.all, everywhere))
  }
  get todos(): Todo[] {
    const { all, filter, takes } = this
    const own = shownTodos(all, filter, takes)
    const keep = this.kept.filter((id) => !own.some((one) => one.id === id))
    const titleOf = (one: Todo) => (one.id === this.placed?.id ? this.placed.title : one.title)
    return sortedTodos(keep.length ? shownTodos(all, { ...filter, keep }, takes) : own, this.sort, keep, titleOf)
  }
}
const KEPT = 'orden:todos-shown'
export function shellWorld(todos: () => readonly Todo[]): ShownWorld {
  const workspace = () => {
    const port = portOf('sync.workspace')
    return port.ok ? port.value : null
  }
  return {
    todos,
    activeSpace: () => {
      const space = workspace()?.activeSpace ?? null
      return space ? { id: space.id, name: space.name } : null
    },
    now: momentNow,
    kept: () => stored(KEPT),
    keep: (value) => void amend(KEPT, () => value),
    board: () => held.board,
    arrange: (change) => held.arrange(change),
  }
}
