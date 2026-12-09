import { tick } from 'svelte'
import { touchLift } from './touch-lift'

const ROW_KIND = 'application/x-orden-row'
const ROWS = '[data-reorder]'
export const slotOf = (middles: readonly number[], y: number): number => middles.filter((one) => one < y).length
const middleOf = (row: HTMLElement): number => {
  const box = row.getBoundingClientRect()
  return box.top + box.height / 2
}
export class Reorder {
  private carried: string | null = null
  private slot: number | null = null
  private within: HTMLElement | null = null
  constructor(private readonly move: (id: string, to: number) => void) {}
  private rows(): HTMLElement[] {
    return this.within ? [...this.within.querySelectorAll<HTMLElement>(ROWS)] : []
  }
  private take(id: string): void {
    this.carried = id
    this.slot = null
  }
  private aim(y: number): void {
    const rows = this.rows()
    const at = rows.findIndex((one) => one.dataset.reorder === this.carried)
    if (at === -1) return
    const others = rows.filter((_, index) => index !== at)
    const slot = slotOf(others.map(middleOf), y)
    rows[at]?.setAttribute('data-carried', '')
    if (slot === this.slot) return
    this.slot = slot
    for (const one of rows) delete one.dataset.drop
    if (slot === at) return
    const next = others[slot]
    const last = others.at(-1)
    if (next) next.dataset.drop = 'before'
    else if (last) last.dataset.drop = 'after'
  }
  private land(): void {
    const { carried, slot } = this
    const at = this.rows().findIndex((one) => one.dataset.reorder === carried)
    this.clear()
    if (carried !== null && slot !== null && slot !== at) this.move(carried, slot)
  }
  private clear(): void {
    for (const one of this.rows()) {
      delete one.dataset.drop
      delete one.dataset.carried
    }
    this.carried = null
    this.slot = null
  }
  list = (node: HTMLElement) => {
    this.within = node
    const over = (event: DragEvent) => {
      if (this.carried === null) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
      this.aim(event.clientY)
    }
    const dropped = (event: DragEvent) => {
      if (this.carried === null) return
      event.preventDefault()
      this.land()
    }
    node.addEventListener('dragenter', over)
    node.addEventListener('dragover', over)
    node.addEventListener('drop', dropped)
    return {
      destroy: () => {
        node.removeEventListener('dragenter', over)
        node.removeEventListener('dragover', over)
        node.removeEventListener('drop', dropped)
        if (this.within === node) this.within = null
      },
    }
  }
  row = (node: HTMLElement, id: string | null) => {
    let key = id
    const mark = () => {
      node.draggable = key !== null
      if (key === null) delete node.dataset.reorder
      else node.dataset.reorder = key
    }
    const started = (event: DragEvent) => {
      if (key === null) return
      event.dataTransfer?.setData(ROW_KIND, key)
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
      this.take(key)
    }
    const ended = () => this.clear()
    const keyed = (event: KeyboardEvent) => {
      if (key === null || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
      const at = this.rows().findIndex((one) => one.dataset.reorder === key)
      const to = at + (event.key === 'ArrowUp' ? -1 : 1)
      event.preventDefault()
      if (at === -1 || to < 0 || to >= this.rows().length) return
      const focused = event.target instanceof HTMLElement ? event.target : null
      this.move(key, to)
      void tick().then(() => focused?.focus())
    }
    mark()
    node.addEventListener('dragstart', started)
    node.addEventListener('dragend', ended)
    node.addEventListener('keydown', keyed)
    const lift = touchLift(node, {
      start: () => {
        if (key === null) return false
        this.take(key)
        return true
      },
      over: (_x, y) => this.aim(y),
      land: () => this.land(),
      cancel: () => this.clear(),
    })
    return {
      update: (next: string | null) => {
        key = next
        mark()
      },
      destroy: () => {
        lift.destroy()
        node.removeEventListener('dragstart', started)
        node.removeEventListener('dragend', ended)
        node.removeEventListener('keydown', keyed)
      },
    }
  }
}
