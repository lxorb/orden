import { WidgetType } from '@codemirror/view'
import { element } from '../element'

export abstract class OrdenWidget extends WidgetType {
  readonly pressedThrough: boolean = false
  private readonly drawnFrom: readonly unknown[]
  constructor(...drawnFrom: readonly unknown[]) {
    super()
    this.drawnFrom = drawnFrom
  }
  override eq(other: OrdenWidget): boolean {
    return this.drawnFrom.every((one, at) => one === other.drawnFrom[at])
  }
  override ignoreEvent(event: Event) {
    return event.type.startsWith('key') || !this.pressedThrough
  }
  override destroy(dom: HTMLElement) {
    const undo = TEARDOWN.get(dom)
    TEARDOWN.delete(dom)
    for (const one of undo ?? []) one()
    super.destroy(dom)
  }
  protected onDestroy(dom: HTMLElement, undo: () => void) {
    const existing = TEARDOWN.get(dom)
    if (existing) existing.push(undo)
    else TEARDOWN.set(dom, [undo])
  }
}
const TEARDOWN = new WeakMap<HTMLElement, (() => void)[]>()
export const roomFor = (inner: HTMLElement): HTMLElement => element('div', 'orden-block-room', {}, inner)
