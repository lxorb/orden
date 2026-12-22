import { forget, Kept, stringList } from '../../platform/src/api'

const RECENT_KEY = 'orden:icons-recent'
const OLD_SET_KEY = 'orden:icon-set'
forget(OLD_SET_KEY)
const MOST_RECENT = 12
class IconRecent {
  private readonly kept = new Kept(RECENT_KEY, (saved) => stringList(saved)?.slice(0, MOST_RECENT) ?? [])
  get list(): string[] {
    return this.kept.value
  }
  add(value: string | null) {
    if (!value) return
    this.kept.change((list) => [value, ...list.filter((one) => one !== value)].slice(0, MOST_RECENT))
  }
}
export const iconRecent = new IconRecent()
