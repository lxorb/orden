import Calendar from 'lucide/dist/esm/icons/calendar.mjs'
import CalendarRange from 'lucide/dist/esm/icons/calendar-range.mjs'
import Circle from 'lucide/dist/esm/icons/circle.mjs'
import CircleCheck from 'lucide/dist/esm/icons/circle-check.mjs'
import CircleOff from 'lucide/dist/esm/icons/circle-off.mjs'
import Flag from 'lucide/dist/esm/icons/flag.mjs'
import SquareArrowOutUpRight from 'lucide/dist/esm/icons/square-arrow-out-up-right.mjs'
import Sun from 'lucide/dist/esm/icons/sun.mjs'
import Sunrise from 'lucide/dist/esm/icons/sunrise.mjs'
import Tag from 'lucide/dist/esm/icons/tag.mjs'
import Target from 'lucide/dist/esm/icons/target.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import type { IconNode } from 'lucide'
import { addDays } from '@orden/markdown/days'
import { keyHint, keyPressed } from '@orden/contracts'
import { dueOn, labelsChanged, PRIORITIES, PRIORITY_NAMES, type Todo, type TodoChange } from '../../tasks-model/src/api'
import { Selection } from '../../tree/src/api'
import { DIVIDER, menu, type MenuEntry } from '../../ui-kit/src/api'
import { distinct, patchTodos, removeTodos, tickTodos } from './acts'
import { Carrying, type ListsHost } from './carrying.svelte'
import { listening } from './listening'
import type { Swiped } from './swipe'

export interface RowsHost extends ListsHost {
  readonly phone?: boolean
  opened(): string | null
  open(id: string | null): void
}
const DAYS: readonly [string, number | null, IconNode][] = [
  ['Today', 0, Sun],
  ['Tomorrow', 1, Sunrise],
  ['In a week', 7, CalendarRange],
  ['None', null, CircleOff],
]
const rowOf = (event: Event): HTMLElement | null =>
  event.target instanceof Element ? event.target.closest<HTMLElement>('[data-todo]') : null
export class TodoRows {
  readonly picking = new Selection()
  readonly carrying: Carrying
  constructor(readonly host: RowsHost) {
    this.carrying = new Carrying(host, (id) => this.meant(id))
  }
  private all(): Todo[] {
    return distinct(this.host.lists().flatMap((list) => list.todos))
  }
  private ids(): string[] {
    return this.all().map((one) => one.id)
  }
  keep() {
    const shown = this.ids()
    if (!this.picking.paths.every((id) => shown.includes(id))) this.picking.keepOnly((id) => shown.includes(id))
  }
  private click(event: MouseEvent, id: string): boolean {
    if (event.shiftKey) this.picking.range(id, this.ids())
    else if (event.altKey || event.metaKey || event.ctrlKey) this.picking.toggle(id)
    else {
      this.picking.select(id)
      return false
    }
    return true
  }
  press(event: MouseEvent, id: string): void {
    const { host } = this
    if (host.phone) host.open(id)
    else if (!this.click(event, id)) host.open(host.opened() === id ? null : id)
  }
  private drawn(ids: readonly string[]): Todo[] {
    return this.all().filter((one) => ids.includes(one.id))
  }
  meant(id: string): Todo[] {
    return this.drawn(this.picking.meant(id))
  }
  letGo() {
    this.picking.clear()
    const at = document.activeElement
    if (at instanceof HTMLElement && at.closest('[data-todo]')) at.blur()
  }
  tick(id: string, done: boolean): Promise<void> {
    return tickTodos(this.host.shown, this.meant(id), done)
  }
  swiped(todo: Todo, end: Swiped, seen: readonly Todo[]): () => void {
    const { shown } = this.host
    const still = shown.still(end === 'done' ? this.meant(todo.id) : [todo])
    void (end === 'done' ? tickTodos(shown, seen, !todo.done) : this.remove([todo.id]))
    return still
  }
  async remove(ids: readonly string[]): Promise<void> {
    if (!(await removeTodos(ids))) return
    const opened = this.host.opened()
    if (opened !== null && ids.includes(opened)) this.host.open(null)
    this.picking.clear()
  }
  menu(event: MouseEvent, todo: Todo) {
    if (!this.picking.has(todo.id)) this.picking.select(todo.id)
    const going = this.picking.meant(todo.id)
    const many = going.length > 1
    const chosen = this.drawn(going)
    const done = !chosen.every((one) => one.done)
    const set = (patch: TodoChange) => () => void patchTodos(this.host.shown, going, patch)
    const { today } = this.host.shown
    const { now } = this.host.shown.filter
    const move = (key: 'start' | 'deadline', day: string | null) =>
      set((held) => (key === 'start' ? { start: day } : dueOn(held, day, now)))
    const days = (key: 'start' | 'deadline') => (): Promise<MenuEntry[]> =>
      Promise.resolve(
        DAYS.map(([label, ahead, icon]) => ({
          label,
          icon,
          run: move(key, ahead === null ? null : addDays(today, ahead)),
        })),
      )
    const items: MenuEntry[] = [
      ...(many ? [] : [{ label: 'Open', icon: SquareArrowOutUpRight, run: () => this.host.open(todo.id) }]),
      {
        label: done
          ? many
            ? `Mark ${String(going.length)} as done`
            : 'Mark as done'
          : many
            ? `Mark ${String(going.length)} as not done`
            : 'Mark as not done',
        icon: done ? CircleCheck : Circle,
        run: () => void tickTodos(this.host.shown, chosen, done),
      },
      {
        label: 'Label',
        icon: Tag,
        run: () => undefined,
        more: () =>
          Promise.resolve([
            ...this.host.shown.labels.map((label) => {
              const checked = chosen.every((one) => one.labels.includes(label))
              const change = checked ? { remove: [label] } : { add: [label] }
              return {
                label,
                icon: Tag,
                checked,
                run: set(({ labels }) => ({ labels: labelsChanged(labels, change) })),
              }
            }),
            { label: 'No label', icon: CircleOff, run: set({ labels: [] }) },
          ]),
      },
      {
        label: 'Priority',
        icon: Flag,
        run: () => undefined,
        more: () =>
          Promise.resolve(
            [...PRIORITIES]
              .reverse()
              .map((priority) => ({ label: PRIORITY_NAMES[priority], icon: Flag, run: set({ priority }) })),
          ),
      },
      { label: 'Start date', icon: Calendar, run: () => undefined, more: days('start') },
      { label: 'Deadline', icon: Target, run: () => undefined, more: days('deadline') },
      DIVIDER,
      {
        label: many ? `Delete ${String(going.length)} todos` : 'Delete',
        icon: Trash2,
        danger: true,
        hint: keyHint('tree.delete'),
        run: () => void this.remove(going),
      },
    ]
    menu.show('app', event, items, { title: many ? `${String(going.length)} todos` : todo.title })
  }
  private step(list: HTMLElement, from: HTMLElement | null, by: number): string | null {
    const rows = [...list.querySelectorAll<HTMLElement>('[data-todo]')]
    const at = from ? rows.indexOf(from) : -1
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + by))]
    next?.querySelector<HTMLElement>('.body')?.focus()
    return next?.dataset.todo ?? null
  }
  key(event: KeyboardEvent, list: HTMLElement) {
    const from = event.target instanceof Element ? event.target : null
    if (from?.closest('input, textarea, [contenteditable], [data-todo-editor]')) return
    const row = rowOf(event)
    const here = row?.dataset.todo ?? null
    if (keyPressed('tree.select-all', event)) {
      event.preventDefault()
      this.picking.all(this.ids())
    } else if (keyPressed('tree.deselect', event) && this.picking.paths.length) {
      event.preventDefault()
      event.stopPropagation()
      this.letGo()
    } else if (keyPressed('tree.delete', event) || keyPressed('tree.delete.alt', event)) {
      const going = this.picking.meant(here)
      if (!going.length) return
      event.preventDefault()
      void this.remove(going)
    } else if (keyPressed('tree.down', event) || keyPressed('tree.up', event)) {
      event.preventDefault()
      this.step(list, row, keyPressed('tree.down', event) ? 1 : -1)
    } else if (keyPressed('tree.extend-down', event) || keyPressed('tree.extend-up', event)) {
      event.preventDefault()
      const next = this.step(list, row, keyPressed('tree.extend-down', event) ? 1 : -1)
      if (here !== null && next !== null) this.picking.extend(here, next, this.ids())
    } else if ((keyPressed('tree.move-up', event) || keyPressed('tree.move-down', event)) && here !== null) {
      event.preventDefault()
      const by = keyPressed('tree.move-down', event) ? 1 : -1
      void this.carrying
        .step(here, by)
        .then(() =>
          requestAnimationFrame(() =>
            list.querySelector<HTMLElement>(`[data-todo="${CSS.escape(here)}"] .body`)?.focus(),
          ),
        )
    } else if (keyPressed('tree.toggle', event) && here !== null) {
      event.preventDefault()
      this.picking.toggle(here)
    }
  }
}
function holdFocus(node: HTMLElement) {
  const gone = (one: Element) => !one.isConnected || one.closest('[inert]') !== null
  const ids = () =>
    [...node.querySelectorAll<HTMLElement>('[data-todo]')]
      .filter((one) => !gone(one))
      .map((one) => one.dataset.todo ?? '')
  let held: { id: string; around: string[] } | null = null
  const hold = (at: Element | null) => {
    const id = at?.closest<HTMLElement>('[data-todo]')?.dataset.todo
    held = id ? { id, around: ids() } : null
  }
  const came = (event: FocusEvent) => hold(event.target instanceof Element ? event.target : null)
  const left = (event: FocusEvent) => {
    if (event.relatedTarget instanceof Node && node.contains(event.relatedTarget)) return
    const was = event.target
    queueMicrotask(() => {
      if (was instanceof Element && !gone(was) && !node.contains(document.activeElement)) held = null
    })
  }
  const changed = () => {
    const at = document.activeElement
    if (at && at !== document.body && !gone(at)) {
      if (node.contains(at)) hold(at)
      return
    }
    if (!held) return
    const here = ids()
    const { id, around } = held
    const from = around.indexOf(id)
    const next = [id, ...around.slice(from + 1), ...around.slice(0, Math.max(0, from)).reverse()].find((one) =>
      here.includes(one),
    )
    const row = [...node.querySelectorAll<HTMLElement>('[data-todo]')]
      .find((one) => one.dataset.todo === next && !gone(one))
      ?.querySelector<HTMLElement>('.body')
    if (row) {
      row.focus()
      return
    }
    if (!node.hasAttribute('tabindex')) node.tabIndex = -1
    node.focus()
    held = null
  }
  const watch = new MutationObserver(changed)
  watch.observe(node, { childList: true, subtree: true, attributeFilter: ['inert'] })
  const unheard = listening(node, { focus: came, blur: left }, true)
  return () => {
    watch.disconnect()
    unheard()
  }
}
const KEEPS = '[data-todo-editor], [data-covers], .orden-layer, [role="menu"], [role="listbox"], [role="dialog"]'
export function rowKeys(node: HTMLElement, rows: TodoRows) {
  const heard = (event: KeyboardEvent) => rows.key(event, node)
  const pressed = (event: MouseEvent) => {
    if (event.target instanceof Element && !event.target.closest('[data-todo], [data-todo-editor]'))
      rows.picking.clear()
  }
  const outside = (event: Event) => {
    const at = event.target instanceof Element ? event.target : null
    if (!rows.picking.paths.length || !at) return
    const row = at.closest('[data-todo]')
    if (row ? node.contains(row) : at.closest(KEEPS)) return
    rows.letGo()
  }
  const away = (event: KeyboardEvent) => {
    const at = event.target instanceof Element ? event.target : null
    if (event.defaultPrevented || at?.closest('input, textarea, [contenteditable]')) return
    if (keyPressed('tree.deselect', event) && rows.picking.paths.length) rows.letGo()
  }
  const all = [
    holdFocus(node),
    listening(node, { keydown: heard, click: pressed }),
    listening(window, { pointerdown: outside }, true),
    listening(window, { keydown: away }),
  ]
  return { destroy: () => all.forEach((stop) => stop()) }
}
export const rowMenu = (node: HTMLElement, show: (event: MouseEvent) => void) => ({
  destroy: listening(node, { contextmenu: show }),
})
