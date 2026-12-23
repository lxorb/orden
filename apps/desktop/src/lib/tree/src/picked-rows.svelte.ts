import { withinSpace } from '../../platform/src/api'
import { rowIds } from './row-ids'
import { Selection } from './selection.svelte'

const idsOf = (paths: readonly string[]) => paths.map((path) => rowIds.idOf(path))
export class PickedRows {
  private readonly picked = new Selection()
  readonly paths: string[] = $derived.by(() =>
    this.picked.paths.flatMap((id) => {
      const path = rowIds.pathOf(id)
      return path !== undefined && this.listed(path) ? [path] : []
    }),
  )
  constructor(private readonly listed: (path: string) => boolean) {}
  has(path: string): boolean {
    const id = rowIds.peek(path)
    return id !== undefined && this.picked.has(id) && this.listed(path)
  }
  select(path: string) {
    this.picked.select(rowIds.idOf(path))
  }
  toggle(path: string) {
    this.picked.toggle(rowIds.idOf(path))
  }
  range(path: string, order: readonly string[]) {
    this.picked.range(rowIds.idOf(path), idsOf(order))
  }
  extend(from: string, to: string, order: readonly string[]) {
    this.picked.extend(rowIds.idOf(from), rowIds.idOf(to), idsOf(order))
  }
  all(order: readonly string[]) {
    this.picked.all(idsOf(order))
  }
  clear() {
    this.picked.clear()
  }
  dragging(path: string): string[] {
    return this.has(path) && this.paths.length > 1 ? [...this.paths] : [path]
  }
  keepIn(root: string) {
    this.picked.keepOnly((id) => {
      const path = rowIds.pathOf(id)
      return path !== undefined && withinSpace(root, path) !== null
    })
  }
}
