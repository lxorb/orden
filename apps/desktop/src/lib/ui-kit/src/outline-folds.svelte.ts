import { isRecord, Kept, stringList } from '../../platform/src/api'

const KEY = 'orden:outline-folds'
const MOST = 200
function read(all: unknown): Record<string, string[]> {
  if (!isRecord(all)) return {}
  const out: Record<string, string[]> = {}
  for (const [note, keys] of Object.entries(all)) {
    const list = stringList(keys)
    if (list?.length) out[note] = list
  }
  return out
}
class OutlineFolds {
  private readonly kept = new Kept(KEY, read)
  of(note: string): ReadonlySet<string> {
    return new Set(this.kept.value[note] ?? [])
  }
  set(note: string, keys: readonly string[]) {
    this.kept.change((all) => {
      const rest = Object.entries(all).filter(([one]) => one !== note)
      const once = [...new Set(keys)]
      const next: [string, string[]][] = once.length ? [...rest, [note, once]] : rest
      return Object.fromEntries(next.slice(-MOST))
    })
  }
  toggle(note: string, key: string) {
    const now = this.kept.value[note] ?? []
    this.set(note, now.includes(key) ? now.filter((one) => one !== key) : [...now, key])
  }
}
let one: OutlineFolds | undefined
export const outlineFolds = (): OutlineFolds => (one ??= new OutlineFolds())
