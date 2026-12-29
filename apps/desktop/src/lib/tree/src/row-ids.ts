import { ChangedSince } from '@orden/contracts'
import { andAbove, movedTo, pathKeyAs } from '../../platform/src/api'
import { Turn } from './turn.svelte'

const placesOf = (path: string) => andAbove(pathKeyAs(path, true))
export class RowIds {
  private readonly ids = new Map<string, string>()
  private readonly paths = new Map<string, string>()
  private readonly lying = new Map<string, Set<string>>()
  private readonly turn = new Turn()
  private count = 0
  idOf(path: string): string {
    const known = this.peek(path)
    if (known !== undefined) return known
    const made = `r${String(++this.count)}`
    this.put(path, made)
    return made
  }
  peek(path: string): string | undefined {
    this.turn.heard()
    return this.ids.get(path)
  }
  pathOf(id: string): string | undefined {
    this.turn.heard()
    return this.paths.get(id)
  }
  followed(last: string): { readonly id: string; readonly path: string } {
    const id = this.idOf(last)
    const now = () => (last = this.pathOf(id) ?? last)
    return {
      id,
      get path() {
        return now()
      },
    }
  }
  sameAt(path: string, id: string): void {
    if (this.ids.get(path) !== id) throw new ChangedSince(path)
  }
  moved(from: string, to: string): void {
    if (from === to) return
    const landed: { now: string; id: string }[] = []
    for (const path of this.under(from)) {
      const [id, now] = [this.ids.get(path), movedTo(path, from, to)]
      if (id === undefined || now === null) continue
      landed.push({ now, id })
      this.drop(path)
    }
    for (const { now, id } of landed) {
      this.drop(now)
      this.put(now, id)
    }
    if (landed.length) this.turn.turned()
  }
  gone(path: string): void {
    const going = this.under(path).filter((one) => movedTo(one, path, path) !== null)
    for (const one of going) this.drop(one)
    if (going.length) this.turn.turned()
  }
  private under(place: string): string[] {
    return [...(this.lying.get(pathKeyAs(place, true)) ?? [])]
  }
  private put(path: string, id: string) {
    this.ids.set(path, id)
    this.paths.set(id, path)
    for (const place of placesOf(path)) this.lying.set(place, (this.lying.get(place) ?? new Set()).add(path))
  }
  private drop(path: string) {
    const id = this.ids.get(path)
    if (id === undefined) return
    this.ids.delete(path)
    this.paths.delete(id)
    for (const place of placesOf(path))
      if (this.lying.get(place)?.delete(path) && !this.lying.get(place)?.size) this.lying.delete(place)
  }
}
export const rowIds = new RowIds()
