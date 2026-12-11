import { type Grouping, keepsSort, movedPatch, type Todo, todos as held } from '../../tasks-model/src/api'
import {
  carryTodo,
  carryTodoColumn,
  dragged,
  isTodoColumnDrag,
  isTodoDrag,
  isTreeDrag,
  prompt,
  slotOf,
  touchLift,
} from '../../ui-kit/src/api'
import { linkNotes, patchTodo, placeTodo, placeTodos } from './acts'
import { type Shown } from './shown.svelte'
import { shownName } from '../../platform/src/api'
import { shifted } from './glide'
import { type Spot, TodoDrag } from './todo-drag.svelte'

export interface CarryHost {
  shown: Shown
  list(column: string): readonly Todo[]
  grouping(): Grouping | null
  columns?(): readonly string[]
  group?(id: string): readonly Todo[]
  columnOf?(id: string): string | null
}
const nameOf = (path: string): string => shownName(path.split(/[\\/]/).pop() ?? path)
const shared = new TodoDrag()
export class Carrying {
  readonly drag = shared
  taking = $state<string | null>(null)
  constructor(private readonly host: CarryHost) {}
  started(todo: Todo, column: string): void {
    const group = this.host.group?.(todo.id) ?? []
    const list = this.host.list(column)
    const carried = (group.some((one) => one.id === todo.id) ? group : [todo]).map(({ id }) => ({
      id,
      from: id === todo.id || list.some((one) => one.id === id) ? column : (this.host.columnOf?.(id) ?? column),
    }))
    this.drag.start(todo, this.host.grouping(), list, carried)
  }
  private aimAt(node: HTMLElement, column: string, y: number): void {
    const carried = this.drag.todo?.id
    const middles = [...node.querySelectorAll<HTMLElement>('[data-todo-card]')]
      .filter((one) => one.dataset.todoCard !== carried)
      .map((one) => {
        const box = one.getBoundingClientRect()
        return box.top - shifted(one.closest('li') ?? one).y + box.height / 2
      })
    this.drag.at(column, slotOf(middles, y))
  }
  aim(column: string, beside: string | null, after: boolean): void {
    if (beside !== null && beside === this.drag.todo?.id) return
    this.drag.over(column, this.host.list(column), beside, after)
  }
  async land(): Promise<void> {
    const { todo, spot, from, group, grouping } = this.drag
    const now = todo && held.todo(todo.id)
    if (!now || !spot || from === null) {
      this.drag.clear()
      return
    }
    const alike = grouping !== null && grouping === this.host.grouping()
    const carried = group.flatMap(({ id, from: left }) => {
      const one = held.todo(id)
      return one ? [{ todo: one, from: alike ? left : null }] : []
    })
    await this.drag.settle(
      carried.length > 1 ? this.putAll(now, carried, spot) : this.put(now, spot, alike ? from : null),
    )
  }
  private async putAll(todo: Todo, carried: readonly { todo: Todo; from: string | null }[], spot: Spot): Promise<void> {
    const shown = this.host.shown
    const group = carried.map((one) => one.todo)
    const going = group.map((one) => one.id)
    const list = this.host.list(spot.column)
    const anchor = list
      .filter((one) => one.id !== todo.id)
      .slice(spot.at)
      .find((one) => !going.includes(one.id))
    const without = list.filter((one) => !going.includes(one.id))
    const at = anchor ? without.indexOf(anchor) : without.length
    const grouping = this.host.grouping()
    const moving = carried.filter((one) => one.from !== spot.column)
    if (grouping !== null && moving.length) {
      await Promise.all(
        moving.flatMap(({ todo: one, from }) => {
          const patch = movedPatch(one, grouping, from, spot.column, shown.filter.now)
          return patch ? [patchTodo(one.id, patch)] : []
        }),
      )
      if (shown.sort !== 'manual') return
    }
    const placed = [...without.slice(0, at), ...group, ...without.slice(at)]
    if (await this.mayReorder(placed)) await placeTodos(placed, going)
  }
  private async put(todo: Todo, spot: Spot, from: string | null): Promise<void> {
    const shown = this.host.shown
    const list = this.host.list(spot.column)
    const without = list.filter((one) => one.id !== todo.id)
    const at = Math.max(0, Math.min(without.length, spot.at))
    const placed = [...without.slice(0, at), todo, ...without.slice(at)]
    const grouping = this.host.grouping()
    if (grouping !== null && spot.column !== from) {
      const patch = movedPatch(todo, grouping, from, spot.column, shown.filter.now)
      if (patch) await patchTodo(todo.id, patch)
      if (shown.sort !== 'manual') return
    } else if (list.findIndex((one) => one.id === todo.id) === at) return
    if (await this.mayReorder(placed)) await placeTodo(placed, todo.id)
  }
  private async mayReorder(placed: readonly Todo[]): Promise<boolean> {
    const shown = this.host.shown
    const sort = shown.sort
    if (sort === 'manual' || keepsSort(placed, sort)) return true
    const sure = await prompt.confirm({
      title: 'Switch to manual order?',
      confirmLabel: 'Switch',
    })
    if (sure) shown.setSort('manual')
    return sure
  }
  async step(column: string, id: string, by: number): Promise<void> {
    const list = [...this.host.list(column)]
    const at = list.findIndex((one) => one.id === id)
    const to = at + by
    const moving = list[at]
    if (at === -1 || to < 0 || to >= list.length || !moving) return
    list.splice(at, 1)
    list.splice(to, 0, moving)
    if (await this.mayReorder(list)) await placeTodo(list, id)
  }
  card = (node: HTMLElement, given: { todo: Todo; column: string }) => {
    let { todo, column } = given
    node.draggable = true
    node.dataset.todoCard = todo.id
    const start = (event: DragEvent) => {
      if (event.target instanceof Element && event.target.closest('input, textarea')) {
        event.preventDefault()
        return
      }
      carryTodo(event.dataTransfer, todo.id, todo.title)
      this.started(todo, column)
    }
    const end = () => {
      if (this.drag.on && !this.drag.settling) this.drag.clear()
      this.taking = null
    }
    const over = (event: DragEvent) => {
      if (isTreeDrag(event.dataTransfer)) {
        event.preventDefault()
        event.stopPropagation()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
        this.taking = todo.id
      }
    }
    const leave = (event: DragEvent) => {
      if (event.relatedTarget instanceof Node && node.contains(event.relatedTarget)) return
      if (this.taking === todo.id) this.taking = null
    }
    const dropped = (event: DragEvent) => {
      if (isTreeDrag(event.dataTransfer)) {
        event.preventDefault()
        event.stopPropagation()
        this.taking = null
        void linkNotes(
          todo,
          dragged(event.dataTransfer)
            .filter((one) => /\.md$/i.test(one))
            .map(nameOf),
        )
      }
    }
    node.addEventListener('dragstart', start)
    node.addEventListener('dragend', end)
    node.addEventListener('dragover', over)
    node.addEventListener('dragenter', over)
    node.addEventListener('dragleave', leave)
    node.addEventListener('drop', dropped)
    const lift = touchLift(node, {
      start: () => {
        this.started(todo, column)
        return true
      },
      over: (_x, y, under) => {
        const area = under?.closest<HTMLElement>('[data-todo-column]')
        if (area) this.aimAt(area, area.dataset.todoColumn ?? '', y)
      },
      land: () => void this.land(),
      cancel: () => this.drag.clear(),
    })
    return {
      update(next: { todo: Todo; column: string }) {
        todo = next.todo
        column = next.column
        node.dataset.todoCard = todo.id
      },
      destroy() {
        lift.destroy()
        node.removeEventListener('dragstart', start)
        node.removeEventListener('dragend', end)
        node.removeEventListener('dragover', over)
        node.removeEventListener('dragenter', over)
        node.removeEventListener('dragleave', leave)
        node.removeEventListener('drop', dropped)
      },
    }
  }
  area = (node: HTMLElement, column: string) => {
    let key = column
    const over = (event: DragEvent) => {
      if (!isTodoDrag(event.dataTransfer) || !this.drag.on) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
      this.aimAt(node, key, event.clientY)
    }
    const dropped = (event: DragEvent) => {
      if (!isTodoDrag(event.dataTransfer)) return
      event.preventDefault()
      void this.land()
    }
    node.dataset.todoColumn = key
    node.addEventListener('dragover', over)
    node.addEventListener('dragenter', over)
    node.addEventListener('drop', dropped)
    return {
      update(next: string) {
        key = next
        node.dataset.todoColumn = key
      },
      destroy() {
        node.removeEventListener('dragover', over)
        node.removeEventListener('dragenter', over)
        node.removeEventListener('drop', dropped)
      },
    }
  }
  head = (node: HTMLElement, key: string) => {
    let mine = key
    node.draggable = true
    const start = (event: DragEvent) => {
      if (event.target instanceof Element && event.target.closest('button, input')) {
        event.preventDefault()
        return
      }
      carryTodoColumn(event.dataTransfer, mine)
      this.drag.startColumn(mine)
    }
    const end = () => {
      if (!this.drag.settling) this.drag.clear()
    }
    node.addEventListener('dragstart', start)
    node.addEventListener('dragend', end)
    return {
      update(next: string) {
        mine = next
      },
      destroy() {
        node.removeEventListener('dragstart', start)
        node.removeEventListener('dragend', end)
      },
    }
  }
  row = (node: HTMLElement, moveColumn: (key: string, at: number) => Promise<unknown>) => {
    let move = moveColumn
    const at = (x: number): number => {
      const columns = [...node.querySelectorAll<HTMLElement>('[data-todos-column]')].filter(
        (one) => one.dataset.key !== this.drag.column,
      )
      const index = columns.findIndex((one) => {
        const box = one.getBoundingClientRect()
        return x < box.left + box.width / 2
      })
      return index === -1 ? columns.length : index
    }
    const over = (event: DragEvent) => {
      if (!isTodoColumnDrag(event.dataTransfer) || this.drag.column === null) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
      this.drag.overColumn(at(event.clientX))
    }
    const dropped = (event: DragEvent) => {
      if (!isTodoColumnDrag(event.dataTransfer)) return
      event.preventDefault()
      const key = this.drag.column
      const to = this.drag.columnAt
      if (key === null || to === null) this.drag.clear()
      else void this.drag.settle(move(key, to))
    }
    node.addEventListener('dragover', over)
    node.addEventListener('dragenter', over)
    node.addEventListener('drop', dropped)
    return {
      update(next: (key: string, at: number) => Promise<unknown>) {
        move = next
      },
      destroy() {
        node.removeEventListener('dragover', over)
        node.removeEventListener('dragenter', over)
        node.removeEventListener('drop', dropped)
      },
    }
  }
}
export function columnPreview<T extends { key: string }>(columns: readonly T[], drag: TodoDrag): T[] {
  const key = drag.column
  const at = drag.columnAt
  if (key === null || at === null) return [...columns]
  const moving = columns.find((one) => one.key === key)
  if (!moving) return [...columns]
  const without = columns.filter((one) => one.key !== key)
  const place = Math.max(0, Math.min(without.length, at))
  return [...without.slice(0, place), moving, ...without.slice(place)]
}
