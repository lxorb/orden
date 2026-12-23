import { Kept, samePath, stringList } from '../../platform/src/api'
import { onWent } from './follow'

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
  follow(now: (path: string) => string | null) {
    this.kept.reread()
    if (this.list.every((one) => (now(one) ?? one) === one)) return
    this.kept.change((list) => once(list.map((one) => now(one) ?? one)))
  }
}
export const pins = new Pins()
onWent((_, now) => pins.follow(now))
