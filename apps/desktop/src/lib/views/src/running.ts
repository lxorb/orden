import { idNumber, inBase, readBase, readAutomations, repeatDue, type Row } from '@orden/bases'
import { withProperties } from '@orden/bases/agent'
import { frontMatterValue } from '@orden/markdown'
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
import { rows, noteRowsOf, type RowsChange } from '../../rows/src/api'
import { basesOn } from '../../gates/src/api'
import { workspace } from '../../workspace/src/api'
import { joinLast } from '../../file-undo/src/api'
import { changeText, writeIfAbsent } from '../../file-writes/src/api'
import { writeEach } from './act'
import { type HeldBase, planned } from './automate'
import { guardedAt } from './guard'
import { contextFor } from './context'
import { leaveIdsBy } from './copied'
import { landing, onLanded } from '../../file-ops/src/api'
import { nowHere, todayHere } from './days'
import { templatesFolder, templateWords } from './templates'

const held = new Map<string, HeldBase>()
const leading = new Set<string>()
const letGo = new Map<string, AbortController>()
function lead(path: string) {
  if (letGo.has(path)) return
  const stop = new AbortController()
  letGo.set(path, stop)
  heldForLife(
    `orden:automations:${pathKey(path)}`,
    () =>
      new Promise<void>((done) => {
        const end = () => {
          leading.delete(path)
          done()
        }
        if (stop.signal.aborted) end()
        else {
          leading.add(path)
          stop.signal.addEventListener('abort', end, { once: true })
        }
      }),
    stop.signal,
  )
}
function forget(path: string) {
  held.delete(path)
  letGo.get(path)?.abort()
  letGo.delete(path)
  leading.delete(path)
}
export function basesAre(paths: readonly string[]) {
  for (const path of [...held.keys()]) if (!paths.includes(path)) forget(path)
  for (const path of paths) if (!held.has(path)) void readHeld(path)
}
const running = (): boolean => held.size > 0
const heldIn = (space: string, led = false): HeldBase[] =>
  [...held.entries()].flatMap(([path, one]) => {
    if ((led && !leading.has(path)) || protection.locked(path)) return []
    const base = one.space === space ? guardedAt(one.base, path) : null
    return base ? [{ ...one, base }] : []
  })
const ours = new Set<string>()
const waiting = new Map<
  string,
  {
    space: string
    path: string
    removed: readonly Row[]
    timer?: ReturnType<typeof setTimeout>
    at?: string
  }
>()
const SETTLE = 80
const runs = new Set<Promise<void>>()
const lastRun = new Map<string, Promise<void>>()
export async function settledRuns(): Promise<void> {
  while (runs.size) await Promise.allSettled([...runs])
}
const keyOf = (space: string, path: string) => `${space}\n${path}`
function clock() {
  const now = nowHere()
  return { today: now.slice(0, 10), time: now.slice(11, 16) }
}
export async function readHeld(path: string): Promise<void> {
  const space = spaceHolding(workspace.spaces, path)
  try {
    const text = await readText(path)
    const base = text === null ? null : readBase(text)
    if (base && basesOn() && space && (base.orden.id || readAutomations(base).length)) {
      held.set(path, {
        name: shownName(nameOf(path)),
        space: space.name,
        base,
      })
      lead(path)
      return
    }
  } catch {
    // A base half written by hand runs nothing until it reads again.
  }
  forget(path)
}
const rowsOf = (space: string, path: string): readonly Row[] => rows.of(space).filter((row) => row.path === path)
function numbering(path: string) {
  const space = spaceHolding(workspace.spaces, path)
  const bases = space ? heldIn(space.name).filter((one) => one.base.orden.id) : []
  return { space, bases }
}
function withoutIds(path: string, text: string): string | null {
  const { space, bases } = numbering(path)
  const relative = space && within(space.root, path, space.root)
  if (!space || !relative || !bases.length) return null
  const row = noteRowsOf(space.name, relative, text).find((one) => one.kind === 'note')
  if (!row) return null
  const context = contextFor({ rows: rows.of(space.name), today: todayHere(), now: nowHere() })
  const gone: Record<string, null> = {}
  for (const one of bases) {
    const id = one.base.orden.id
    if (id && idNumber(row.note[id.property], id.prefix) !== null && inBase(one.base, row, context))
      gone[id.property] = null
  }
  return Object.keys(gone).length ? withProperties(text, gone) : null
}
leaveIdsBy({ numbers: (path) => numbering(path).bases.length > 0, without: withoutIds })
async function run(space: string, path: string, removed: readonly Row[]) {
  const bases = heldIn(space, true)
  const root = workspace.spaces.find((one) => one.name === space)?.root
  if (!bases.length || root === undefined || !canWriteAt(root)) return
  const all = rows.of(space)
  const today = todayHere()
  const context = contextFor({ rows: all, today, now: nowHere() })
  const plan = planned(bases, removed, rowsOf(space, path), all, context, clock())
  const changing = ({ space, path }: Row) => ours.add(keyOf(space, path))
  if (await writeEach(plan.writes, changing)) await joinLast(workspace.undone)
  else for (const { row } of plan.writes) ours.delete(keyOf(row.space, row.path))
  for (const move of plan.moves) {
    const said = move.folder.replace(/^\/+|\/+$/g, '')
    const inside = said ? insideOnly(said) : ''
    if (inside === null) continue
    const folder = inside ? insideSpace(root, inside) : root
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
  if (change.path === null || change.firstRead || !running()) return
  if (!change.added.some((row) => row.kind === 'note')) return
  if (change.from) heard(change.space, change.path, change.from.rows, change.from)
  else {
    const at = insideSpace(change.root, change.path)
    heard(change.space, change.path, change.removed, undefined, landing(at) ? at : undefined)
  }
}
function settling(key: string, space: string, path: string, before: readonly Row[]) {
  waiting.set(key, {
    space,
    path,
    removed: before,
    timer: setTimeout(() => {
      waiting.delete(key)
      const prior = lastRun.get(space)
      const one: Promise<void> = (prior ?? Promise.resolve())
        .catch(() => undefined)
        .then(() => run(space, path, before))
        .finally(() => {
          runs.delete(one)
          if (lastRun.get(space) === one) lastRun.delete(space)
        })
      runs.add(one)
      lastRun.set(space, one)
    }, SETTLE),
  })
}
onLanded(() => {
  for (const [key, one] of waiting) {
    if (one.at !== undefined && !landing(one.at)) settling(key, one.space, one.path, one.removed)
  }
})
export function heard(
  space: string,
  path: string,
  removed: readonly Row[],
  from?: { space: string; path: string },
  at?: string,
) {
  const key = keyOf(space, path)
  const left = from && keyOf(from.space, from.path)
  const there = left === undefined ? undefined : waiting.get(left)
  if (left !== undefined && there) {
    clearTimeout(there.timer)
    waiting.delete(left)
  }
  if (ours.delete(key)) return
  const was = waiting.get(key)
  if (was) clearTimeout(was.timer)
  const before = there?.removed ?? (from ? removed : (was?.removed ?? removed))
  if (at === undefined) settling(key, space, path, before)
  else waiting.set(key, { space, path, removed: before, at })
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
  for (const row of rows.of(space.name)) {
    if (row.kind !== 'note' || typeof row.note.repeat !== 'string') continue
    const path = insideSpace(space.root, row.path)
    if (within(folder, path, space.root) === null || workspace.documentAt(path) || protection.locked(path)) continue
    const template = await workspace.noteText(path)
    if (template === null) continue
    const note = { ...row.note }
    const made = frontMatterValue(template, 'made')
    if (made === null) delete note.made
    else note.made = made
    const due = repeatDue(note, today)
    if (!due) continue
    const said = typeof row.note.folder === 'string' ? row.note.folder.trim().replace(/^\/+|\/+$/g, '') : ''
    const inside = said ? insideOnly(said) : ''
    if (inside === null) continue
    const to = inside ? insideSpace(space.root, inside) : space.root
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
