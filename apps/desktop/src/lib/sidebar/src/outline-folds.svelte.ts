import { isRecord, keepJson, stored, stringList } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'

const KEY = 'orden:outline-folds'
const MOST = 200
function read(): Record<string, string[]> {
  const all = stored(KEY)
  if (!isRecord(all)) return {}
  const out: Record<string, string[]> = {}
  for (const [note, keys] of Object.entries(all)) {
    const list = stringList(keys)
    if (list?.length) out[note] = list
  }
  return out
}
class OutlineFolds {
  private all = $state<Record<string, string[]>>(read())
  of(note: string): ReadonlySet<string> {
    return new Set(this.all[note] ?? [])
  }
  set(note: string, keys: readonly string[]) {
    const rest = Object.entries(this.all).filter(([one]) => one !== note)
    const once = keys.filter((key, at) => keys.indexOf(key) === at)
    const next: [string, string[]][] = once.length ? [...rest, [note, once]] : rest
    this.all = Object.fromEntries(next.slice(-MOST))
    keepJson(KEY, this.all)
  }
  toggle(note: string, key: string) {
    const now = this.all[note] ?? []
    this.set(note, now.includes(key) ? now.filter((one) => one !== key) : [...now, key])
  }
}
export const outlineFolds = new OutlineFolds()
export const outlineNote = (): string => workspace.panelNote ?? workspace.panelTab?.id ?? ''
