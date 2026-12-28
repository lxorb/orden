import { taskAt } from '@orden/markdown/tasks'
import {
  isRecord,
  isString,
  joinPath,
  keepOwn,
  KEPT_HOME,
  locksHere,
  log,
  lookThrough,
  nameOf,
  within,
  quietly,
  sha256,
} from '../../platform/src/api'
import { keptCameFrom, keptFolder } from '../../web-backend/src/api'
import { invoke as crate } from '../../crate/src/api'
import { madeDeviceId } from '../../hub/src/api'
import { addOnce } from '../../tasks-model/src/api'
import { hearThenTake } from '../../windows/src/api'

export const TAKEN = '.shortcuts'
type Add = (text: string, id: string) => Promise<boolean>
const idOf = async (...of: string[]) => `shortcut-${(await sha256(of.join('\n'))).slice(0, 32)}`
const unread = (path: string) => new Error(`${path} will not read, so nothing is written over it`)
async function waiting(add: Add): Promise<number> {
  const all = await crate('shortcuts_added').catch(quietly)
  let count = 0
  for (const one of all ?? []) {
    if (!isRecord(one) || !isString(one.id) || !isString(one.text)) continue
    if (!(await add(one.text, await idOf(one.id)))) break
    await crate('shortcuts_added_taken', { id: one.id }).catch(quietly)
    count += 1
  }
  return count
}
async function textOf(path: string): Promise<string | null> {
  const read = await lookThrough(crate, path)
  if (read.kind === 'unread') throw unread(path)
  return read.kind === 'text' ? read.text : null
}
const linesOf = (text: string) => text.split(/\r?\n/).map((line) => line.trim())
function linesSince(before: string, now: string): string[] {
  const had = linesOf(before)
  return linesOf(now).filter((line) => {
    const at = had.indexOf(line)
    if (at >= 0) had.splice(at, 1)
    return at < 0
  })
}
async function backupOf(from: string, rest: string): Promise<string | null> {
  const root = joinPath(joinPath(await crate('spaces_root'), KEPT_HOME), '.backups')
  const tree = await crate('read_tree', { root, options: { every: true } }).catch(quietly)
  const found = (tree?.children ?? []).filter((one) => one.is_dir && one.name.startsWith(`${nameOf(from)} `))
  for (const one of found.sort((a, b) => (a.name < b.name ? 1 : -1))) {
    const text = await textOf(joinPath(one.path, rest))
    if (text !== null) return text
  }
  return null
}
type Kept = NonNullable<Awaited<ReturnType<typeof keptFolder>>>
async function keptText(kept: Kept, rest: string): Promise<string> {
  const text = await kept.readText(rest)
  if (text === null && (await kept.read(rest)) !== null) throw unread(rest)
  return text ?? ''
}
async function leftBehind(add: Add): Promise<number> {
  const left = await crate('shortcuts_left_inbox').catch(quietly)
  if (!left) return 0
  for (const { root, from } of await keptCameFrom()) {
    const rest = within(from, left)
    const kept = rest ? await keptFolder(root) : null
    if (!rest || !kept) continue
    const now = await textOf(left)
    if (now === null) return 0
    const marker = joinPath(kept.name, TAKEN)
    let had = (await textOf(marker)) ?? (await backupOf(from, rest)) ?? (await keptText(kept, rest))
    if (had === now) return 0
    let count = 0
    for (const line of linesSince(had, now)) {
      const found = taskAt(line)
      const task = found && !found.done && line.slice(found.marker)
      if (!task) continue
      if (!(await add(task, await idOf(madeDeviceId(null), left, had, line)))) return count
      count += 1
      had += `\n${line}`
      await keepOwn(crate, marker, had)
    }
    await keepOwn(crate, marker, now)
    return count
  }
  return 0
}
async function exclusive<T>(run: () => Promise<T>): Promise<T> {
  const locks = await locksHere()
  if (!locks) return run()
  return locks.request('orden:shortcuts-added', run) as Promise<T>
}
let said = ''
function tell(words: string): void {
  if (words && words !== said) log('warn', words)
  said = words
}
export const takeAdded = (add: Add = addOnce): Promise<number> =>
  exclusive(async () => {
    let behind = 0
    try {
      behind = await leftBehind(add)
      tell('')
    } catch (error) {
      tell(`shortcuts: the old inbox was not read: ${String(error)}`)
    }
    return behind + (await waiting(add))
  })
export async function hearShortcuts(): Promise<void> {
  await hearThenTake('orden://shortcuts-added', () => void takeAdded())
}
