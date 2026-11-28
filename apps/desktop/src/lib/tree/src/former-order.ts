import type { Entry } from '@orden/contracts'
import { byName } from './tree-order'
import type { FormerMode } from './arranged.svelte'

type Shown = Pick<Entry, 'name' | 'is_dir' | 'modified' | 'created'>
const TIMES: Partial<Record<FormerMode, { of: (entry: Shown) => number; back: boolean }>> = {
  'modified-desc': { of: (entry) => entry.modified, back: true },
  'modified-asc': { of: (entry) => entry.modified, back: false },
  'created-desc': { of: (entry) => entry.created, back: true },
  'created-asc': { of: (entry) => entry.created, back: false },
}
function group<T extends Shown>(entries: readonly T[], mode: FormerMode): T[] {
  const out = [...entries]
  const key = TIMES[mode]
  if (!key) {
    out.sort((one, other) => byName(one.name, other.name))
    return mode === 'name-desc' ? out.reverse() : out
  }
  const way = key.back ? -1 : 1
  out.sort((one, other) => way * (key.of(one) - key.of(other)) || byName(one.name, other.name))
  return out
}
export function formerNames(children: readonly Shown[], mode: FormerMode): string[] {
  const folders = children.filter((one) => one.is_dir)
  const files = children.filter((one) => !one.is_dir)
  return [...group(folders, mode), ...group(files, mode)].map((one) => one.name)
}
