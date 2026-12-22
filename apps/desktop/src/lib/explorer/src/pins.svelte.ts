import { Kept, movedTo, samePath, stringList } from '../../platform/src/api'

const once = (list: string[]): string[] =>
  list.filter((one, at) => list.findIndex((other) => samePath(other, one)) === at)
class Pins {
  private readonly kept = new Kept('orden:explorer-pinned', (saved) => stringList(saved) ?? [])
  get list(): string[] {
    return this.kept.value
  }
  has(path: string): boolean {
    return this.list.some((one) => samePath(one, path))
  }
  pin(path: string) {
    if (!this.has(path)) this.kept.change((list) => once([...list, path]))
  }
  unpin(path: string) {
    this.kept.change((list) => list.filter((one) => !samePath(one, path)))
  }
  moved(from: string, to: string) {
    this.kept.reread()
    if (this.list.every((one) => movedTo(one, from, to) === null)) return
    this.kept.change((list) => once(list.map((one) => movedTo(one, from, to) ?? one)))
  }
}
export const pins = new Pins()
