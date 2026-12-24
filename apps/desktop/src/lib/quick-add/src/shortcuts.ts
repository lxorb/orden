import {
  isRecord,
  isString,
  joinPath,
  KEPT_HOME,
  locksHere,
  locksWork,
  log,
  lookThrough,
  nameOf,
  within,
} from '../../platform/src/api'
import { keptCameFrom, keptFolder } from '../../web-backend/src/api'
import { invoke as crate } from '../../crate/src/api'
import { addTask } from '../../tasks-model/src/api'
import { hearHere } from '../../windows/src/api'

export const TAKEN = '.shortcuts'
const OPEN_TASK = /^[-*+]\s+\[ \]\s+(.+)$/
type Add = (text: string) => Promise<boolean>
const addedHere: Add = async (text) => (await addTask(text, { typed: false })) !== null
const unread = (path: string) => new Error(`${path} will not read, so nothing is written over it`)
async function waiting(add: Add): Promise<number> {
  const all = await crate<unknown>('shortcuts_added').catch(() => [])
  let count = 0
  for (const one of Array.isArray(all) ? (all as unknown[]) : []) {
    if (!isRecord(one) || !isString(one.id) || !isString(one.text)) continue
    if (!(await add(one.text))) break
    await crate('shortcuts_added_taken', { id: one.id }).catch(() => undefined)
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
interface Listed {
  children?: { name: string; path: string; is_dir: boolean }[]
}
async function backupOf(from: string, rest: string): Promise<string | null> {
  const root = joinPath(joinPath(await crate<string>('spaces_root'), KEPT_HOME), '.backups')
  const tree = await crate<Listed>('read_tree', { root, options: { every: true } }).catch(() => null)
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
  const left = await crate<string | null>('shortcuts_left_inbox').catch(() => null)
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
      const task = OPEN_TASK.exec(line)?.[1]
      if (!task) continue
      if (!(await add(task))) return count
      count += 1
      had += `\n${line}`
      await crate('write_note', { path: marker, content: had })
    }
    await crate('write_note', { path: marker, content: now })
    return count
  }
  return 0
}
async function exclusive<T>(run: () => Promise<T>): Promise<T> {
  const locks = locksHere()
  if (!locks || !(await locksWork(locks))) return run()
  return locks.request('orden:shortcuts-added', run) as Promise<T>
}
let said = ''
function tell(words: string): void {
  if (words && words !== said) log('warn', words)
  said = words
}
export const takeAdded = (add: Add = addedHere): Promise<number> =>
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
  await takeAdded()
  await hearHere('orden://shortcuts-added', () => void takeAdded())
}
