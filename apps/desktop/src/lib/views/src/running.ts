import { idNumber, inBase, readBase, readAutomations, repeatDue, type Row } from '@orden/bases'
import { withProperties } from '@orden/bases/agent'
import {
  insideOnly,
  heldForLife,
  inTurn,
  type Turn,
  insideSpace,
  pathKey,
  within,
  spaceHolding,
  invoke,
  joinPath,
  log,
  nameOf,
  shownName,
  quietly,
  readText,
} from '../../platform/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { protection } from '../../protect/src/api'
import { notify } from '../../notify/src/api'
import { guardedAt, rows, noteRowsOf, type RowsChange } from '../../rows/src/api'
import { workspace } from '../../workspace/src/api'
import { joinLast } from '../../file-undo/src/api'
import { changeText, writeIfAbsent } from '../../file-writes/src/api'
import { writeEach } from './act'
import { type HeldBase, planned } from './automate'
import { contextFor } from './context'
import { leaveIdsBy } from './copied'
import { landing, onLanded } from '../../file-ops/src/api'
import { clockHere, nowHere, todayHere } from './days'
import { templatesFolder, templateWords } from './templates'

type Kept = { is: 'reading' } | { is: 'held'; held: HeldBase; leads: boolean; stop: AbortController }
const kept = new Map<string, Kept>()
function lead(path: string, held: HeldBase): Kept {
  const one = { is: 'held' as const, held, leads: false, stop: new AbortController() }
  const { signal } = one.stop
  const whileKept = () =>
    new Promise<void>((done) => {
      one.leads = true
      signal.addEventListener('abort', () => done(), { once: true })
    })
  heldForLife(`orden:automations:${pathKey(path)}`, whileKept, signal)
  return one
}
function forget(path: string) {
  const one = kept.get(path)
  if (one?.is === 'held') one.stop.abort()
  kept.delete(path)
}
function heldFrom(path: string, text: string): HeldBase | null {
  const space = spaceHolding(workspace.spaces, path)
  try {
    const base = readBase(text)
    if (!space || !(base.orden.id || readAutomations(base).length)) return null
    return { name: shownName(nameOf(path)), root: space.root, base }
  } catch {
    return null
  }
}
export function baseSays(path: string, text: string) {
  const held = heldFrom(path, text)
  const was = kept.get(path)
  if (held && was?.is === 'held') {
    was.held = held
    return
  }
  forget(path)
  if (held) kept.set(path, lead(path, held))
}
async function readListed(path: string) {
  const reading: Kept = { is: 'reading' }
  kept.set(path, reading)
  const text = await readText(path).catch(() => null)
  if (kept.get(path) !== reading) return
  if (text === null) forget(path)
  else baseSays(path, text)
}
export function basesAre(paths: readonly string[]) {
  for (const path of [...kept.keys()]) if (!paths.includes(path)) forget(path)
  for (const path of paths) if (kept.get(path)?.is !== 'held') void readListed(path)
}
const heldIn = (root: string, led = false): HeldBase[] =>
  [...kept].flatMap(([path, one]) => {
    if (one.is !== 'held' || one.held.root !== root || (led && !one.leads) || protection.locked(path)) return []
    const base = guardedAt(one.held.base, path)
    return base ? [{ ...one.held, base }] : []
  })
const ours = new Set<string>()
const waiting = new Map<
  string,
  {
    root: string
    path: string
    removed: readonly Row[]
    timer?: ReturnType<typeof setTimeout>
    at?: string
  }
>()
const SETTLE = 80
const lastRun = new Map<string, Promise<void>>()
const keyOf = (root: string, path: string) => `${root}\n${path}`
function numbering(path: string) {
  const space = spaceHolding(workspace.spaces, path)
  const bases = space ? heldIn(space.root).filter((one) => one.base.orden.id) : []
  return { space, bases }
}
function withoutIds(path: string, text: string): string | null {
  const { space, bases } = numbering(path)
  const relative = space && within(space.root, path, space.root)
  if (!space || !relative || !bases.length) return null
  const row = noteRowsOf(space, relative, text).find((one) => one.kind === 'note')
  if (!row) return null
  const context = contextFor({ rows: rows.of(space.root), today: todayHere(), now: nowHere() })
  const gone: Record<string, null> = {}
  for (const one of bases) {
    const id = one.base.orden.id
    if (id && idNumber(row.note[id.property], id.prefix) !== null && inBase(one.base, row, context))
      gone[id.property] = null
  }
  return Object.keys(gone).length ? withProperties(text, gone) : null
}
function folderAt(root: string, said: string): string | null {
  const named = said.replace(/^\/+|\/+$/g, '')
  const inside = named ? insideOnly(named) : ''
  return inside ? insideSpace(root, inside) : inside === null ? null : root
}
leaveIdsBy({ numbers: (path) => numbering(path).bases.length > 0, without: withoutIds })
async function run(root: string, path: string, removed: readonly Row[]) {
  const bases = heldIn(root, true)
  if (!bases.length || !canWriteAt(root)) return
  const all = rows.of(root)
  const today = todayHere()
  const context = contextFor({ rows: all, today, now: nowHere() })
  const own = all.filter((row) => row.path === path)
  const plan = planned(bases, removed, own, all, context, clockHere())
  const changing = ({ root, path }: Row) => ours.add(keyOf(root, path))
  if (await writeEach(plan.writes, changing)) await joinLast(workspace.undone)
  else for (const { row } of plan.writes) ours.delete(keyOf(row.root, row.path))
  for (const move of plan.moves) {
    const folder = folderAt(root, move.folder)
    if (folder === null) continue
    await invoke('create_folder', { path: folder }).catch(quietly)
    await workspace.move(insideSpace(root, move.row.path), folder).catch(() => undefined)
  }
  for (const notice of plan.notices) {
    notify(notice.base, notice.words, `automation:${notice.row.path}`, () => {
      void workspace.open(insideSpace(root, notice.row.path))
    })
  }
}
export function heardChange(change: RowsChange) {
  if (change.path === null || change.firstRead || ![...kept.values()].some((one) => one.is === 'held')) return
  if (!change.added.some((row) => row.kind === 'note')) return
  if (change.from) heard(change.root, change.path, change.from.rows, change.from)
  else {
    const at = insideSpace(change.root, change.path)
    heard(change.root, change.path, change.removed, undefined, landing(at) ? at : undefined)
  }
}
function settling(key: string, root: string, path: string, before: readonly Row[]) {
  waiting.set(key, {
    root,
    path,
    removed: before,
    timer: setTimeout(() => {
      waiting.delete(key)
      const prior = lastRun.get(root)
      const one: Promise<void> = (prior ?? Promise.resolve())
        .catch(() => undefined)
        .then(() => run(root, path, before))
        .finally(() => {
          if (lastRun.get(root) === one) lastRun.delete(root)
        })
      lastRun.set(root, one)
    }, SETTLE),
  })
}
onLanded(() => {
  for (const [key, one] of waiting) {
    if (one.at !== undefined && !landing(one.at)) settling(key, one.root, one.path, one.removed)
  }
})
export function heard(
  root: string,
  path: string,
  removed: readonly Row[],
  from?: { root: string; path: string },
  at?: string,
) {
  const key = keyOf(root, path)
  const left = from && keyOf(from.root, from.path)
  const there = left === undefined ? undefined : waiting.get(left)
  if (left !== undefined && there) {
    clearTimeout(there.timer)
    waiting.delete(left)
  }
  if (ours.delete(key)) return
  const was = waiting.get(key)
  if (was) clearTimeout(was.timer)
  const before = there?.removed ?? (from ? removed : (was?.removed ?? removed))
  if (at === undefined) settling(key, root, path, before)
  else waiting.set(key, { root, path, removed: before, at })
}
const MAKING = 'orden:repeat-templates'
const MAKING_PATIENCE = 60_000
export const repeatTemplates = (): Promise<void> =>
  inTurn(
    () => MAKING,
    (turn) => makeRepeats(turn),
    MAKING_PATIENCE,
  )
async function makeRepeats(turn: Turn) {
  const space = workspace.activeSpace
  if (!space || !rows.ready || !canWriteAt(space.root)) return
  const folder = joinPath(space.root, await templatesFolder(space.root))
  const today = todayHere()
  for (const row of rows.of(space.root)) {
    if (row.kind !== 'note' || typeof row.note.repeat !== 'string') continue
    const path = insideSpace(space.root, row.path)
    if (within(folder, path, space.root) === null || workspace.documentAt(path) || protection.locked(path)) continue
    const template = await workspace.noteText(path)
    if (template === null) continue
    const note = noteRowsOf(space, row.path, template)[0]?.note ?? {}
    const due = repeatDue(note, today)
    const to = folderAt(space.root, typeof note.folder === 'string' ? note.folder.trim() : '')
    if (!due || to === null) continue
    await turn.write(async () => {
      await invoke('create_folder', { path: to }).catch(quietly)
      const title = `${row.file.basename} ${due.day}`
      const at = joinPath(to, `${title}.md`)
      const words = await templateWords(path, title)
      if (words === null) return
      const listed = workspace.freeName(to, `${title}.md`) !== `${title}.md`
      if (
        !listed &&
        (await writeIfAbsent(at, due.missed.length ? withProperties(words, { missed: due.missed }) : words).catch(
          quietly,
        ))
      ) {
        await workspace.fileCame(at, 'file')
      }
      await changeText(workspace, path, (now) => withProperties(now, { made: due.day })).catch((error: unknown) => {
        quietly(error)
        log('warn', `repeat: ${path} does not say ${due.day} was made, so it is asked again - ${String(error)}`)
      })
    })
  }
  await workspace.loadTree()
}
