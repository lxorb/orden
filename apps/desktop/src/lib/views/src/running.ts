import {
  type Base,
  compileFilters,
  idNumber,
  inBase,
  readBase,
  readAutomations,
  repeatDue,
  type Row,
  todayOf,
} from '@orden/bases'
import { withProperties } from '@orden/bases/agent'
import { sayNotice } from '@orden/contracts'
import { writing } from '../../parting/src/api'
import {
  insideOnly,
  fileThere,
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
  onePerKey,
  shownName,
  quietly,
  readText,
  windows,
} from '../../platform/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { protection } from '../../protect/src/api'
import { notify } from '../../notify/src/api'
import { guardedAt, rows, noteRowsOf, type OwnChange } from '../../rows/src/api'
import { notWritten, workspace } from '../../workspace/src/api'
import type { Act } from '../../file-undo/src/api'
import { changeText, writeIfAbsent } from '../../file-writes/src/api'
import { notePath, writeEachUnasked } from './act'
import { type HeldBase, planned } from './automate'
import { contextFor } from './context'
import { landing, onLanded } from '../../file-ops/src/api'
import { clockHere, nowHere } from './days'
import { templatesFolder, templateWords } from './templates'

interface Listed {
  leads: boolean
  stop: AbortController
  text: string | null
  rules: Base | null
}
const listed = new Map<string, Listed>()
function listedAt(path: string): Listed {
  const one: Listed = { leads: false, stop: new AbortController(), text: null, rules: null }
  const { signal } = one.stop
  const whileListed = () =>
    new Promise<void>((done) => {
      one.leads = true
      signal.addEventListener('abort', () => done(), { once: true })
    })
  heldForLife(`orden:automations:${pathKey(path)}`, whileListed, signal)
  return one
}
export function basesAre(paths: readonly string[]) {
  for (const [path, one] of [...listed]) {
    if (paths.includes(path)) continue
    one.stop.abort()
    listed.delete(path)
  }
  for (const path of paths) if (!listed.has(path)) listed.set(path, listedAt(path))
}
async function heldAt(path: string, one: Listed, root: string): Promise<HeldBase[]> {
  try {
    const text = await readText(path)
    if (text === null) return []
    if (text !== one.text) {
      one.text = text
      one.rules = null
      const base = readBase(text)
      compileFilters(base.filters)
      if (base.orden.id || readAutomations(base).length) one.rules = base
    }
    const base = one.rules && guardedAt(one.rules, path)
    return base ? [{ name: shownName(nameOf(path)), path, root, base }] : []
  } catch (error) {
    log('warn', `automations: ${path} does not read - ${String(error)}`)
    return []
  }
}
async function basesIn(root: string, led = false): Promise<HeldBase[]> {
  const reads = [...listed].flatMap(([path, one]) =>
    spaceHolding(workspace.spaces, path)?.root === root && (one.leads || !led) && !protection.locked(path)
      ? [heldAt(path, one, root)]
      : [],
  )
  return (await Promise.all(reads)).flat()
}
export async function idsLeftOut(into: string): Promise<((path: string, text: string) => string | null) | null> {
  const space = spaceHolding(workspace.spaces, into)
  const bases = space ? (await basesIn(space.root)).filter((one) => one.base.orden.id) : []
  if (!space || !bases.length) return null
  return (path, text) => {
    const relative = within(space.root, path, space.root)
    const row = relative ? noteRowsOf(space, relative, text).find((one) => one.kind === 'note') : undefined
    if (!row) return null
    const context = contextFor({ rows: rows.of(space.root), today: todayOf(), now: nowHere() })
    const gone: Record<string, null> = {}
    for (const one of bases) {
      const id = one.base.orden.id
      if (id && idNumber(row.note[id.property], id.prefix) !== null && inBase(one.base, row, context))
        gone[id.property] = null
    }
    return Object.keys(gone).length ? withProperties(text, gone) : null
  }
}
function folderAt(root: string, said: string): string | null {
  const named = said.replace(/^\/+|\/+$/g, '')
  const inside = named ? insideOnly(named, root) : ''
  return inside ? insideSpace(root, inside) : inside === null ? null : root
}
type Chain = readonly string[]
interface Waiting {
  change: OwnChange
  chain: Chain
  act: Act
  over: () => void
  again: () => void
  till: { is: 'quiet'; timer: ReturnType<typeof setTimeout> } | { is: 'landed' | 'turn' }
}
const SETTLE = 80
const HEARD = 'own-change'
const chains = new Map<string, Chain>()
const owedChains = new Map<string, Chain>()
const waiting = new Map<string, Set<Waiting>>()
const oneRunAt = onePerKey()
const keyOf = ({ root, path }: { root: string; path: string }) => `${root}\n${path}`
const allWaiting = () => [...waiting.values()].flatMap((held) => [...held])
function taken(one: Waiting): boolean {
  const held = waiting.get(keyOf(one.change))
  const was = held?.delete(one) ?? false
  if (!held?.size) waiting.delete(keyOf(one.change))
  return was
}
function drop(one: Waiting) {
  if (one.till.is === 'quiet') clearTimeout(one.till.timer)
  taken(one)
  one.over()
}
async function runDue(root: string) {
  const due = allWaiting().filter(({ change, till }) => change.root === root && till.is === 'turn')
  const bases = due.length ? await basesIn(root, true) : []
  const runs = bases.length > 0 && canWriteAt(root)
  for (const one of due) {
    if (runs)
      await workspace.undone
        .inTurn(async () => (taken(one) ? run(one, bases) : undefined))
        .catch((error: unknown) => log('warn', `automations: ${one.change.path} - ${String(error)}`))
    else taken(one)
    one.over()
  }
}
async function run({ change, chain, act }: Waiting, bases: readonly HeldBase[]) {
  const { root, path, removed, added } = change
  if (!(await fileThere(insideSpace(root, path)))) return
  const all = rows.of(root)
  const context = contextFor({ rows: all, today: todayOf(), now: nowHere() })
  const fresh = bases.filter((one) => !chain.includes(one.path))
  const plan = planned(fresh, removed, added, all, context, clockHere())
  const next = [...chain, ...plan.ran]
  const changing = new Set([keyOf(change), ...plan.writes.map(({ row }) => keyOf(row))])
  for (const key of changing) chains.set(key, next)
  try {
    const { left, owed } = await writeEachUnasked(plan.writes, act)
    const missed = [...left, ...owed]
    for (const { row } of plan.writes)
      if (owed.includes(notePath(row)) && workspace.documentAt(notePath(row))?.dirty) owedChains.set(keyOf(row), next)
    if (missed.length) sayNotice(notWritten(missed))
    if (missed.includes(insideSpace(root, path))) return
    for (const move of plan.moves) {
      const folder = folderAt(root, move.folder)
      if (folder === null) continue
      await invoke('create_folder', { path: folder }).catch(quietly)
      const from = insideSpace(root, move.row.path)
      const moves = () => workspace.undone.within(() => workspace.move(from, folder), act)
      await workspace.undone.acts.naming(act, from, moves).catch(() => undefined)
    }
  } finally {
    for (const key of changing) chains.delete(key)
  }
  for (const notice of plan.notices) {
    notify(notice.base, notice.words, `automation:${notice.row.path}`, () => {
      void workspace.open(insideSpace(root, notice.row.path))
    })
  }
}
function settle(change: OwnChange, chain: Chain, act: Act) {
  const { root, path } = change
  let over: Waiting['over'] = () => undefined
  writing(new Promise<void>((done) => (over = done)))
  const quiet = () => {
    one.till = { is: 'turn' }
    oneRunAt(root, () => runDue(root)).catch((error: unknown) => log('warn', `automations: ${root} - ${String(error)}`))
  }
  const again = () => {
    one.till = landing(insideSpace(root, path)) ? { is: 'landed' } : { is: 'quiet', timer: setTimeout(quiet, SETTLE) }
  }
  const one: Waiting = { change, chain, act, over, again, till: { is: 'landed' } }
  waiting.set(keyOf(change), (waiting.get(keyOf(change)) ?? new Set()).add(one))
  again()
}
onLanded(() => {
  for (const one of allWaiting()) if (one.till.is === 'landed') one.again()
})
const saysTheSame = (a: readonly Row[], b: readonly Row[]) => JSON.stringify(a[0]?.note) === JSON.stringify(b[0]?.note)
function heard(change: OwnChange, chain: Chain, act?: Act) {
  const { from } = change
  const removed = from?.rows ?? change.removed
  const [before] = waiting.get(keyOf(from ?? change)) ?? []
  const [there] = (from && waiting.get(keyOf(change))) ?? []
  const joins = before && saysTheSame(before.change.added, removed)
  if (joins) drop(before)
  if (there) drop(there)
  settle(
    { ...change, removed: joins ? before.change.removed : removed },
    joins ? chain.filter((one) => before.chain.includes(one)) : chain,
    act ?? (joins ? before.act : {}),
  )
}
export function heardChange({ root, path, removed, added, from }: OwnChange) {
  const notes = (rows: readonly Row[]) => rows.filter((row) => row.kind === 'note')
  if (!notes(added).length) return
  const change = {
    root,
    path,
    removed: notes(removed),
    added: notes(added),
    from: from && { ...from, rows: notes(from.rows) },
  }
  const was = from ?? change
  const key = keyOf(was)
  const act = workspace.undone.acts.taken(insideSpace(was.root, was.path))
  const chain = [...(chains.get(key) ?? []), ...(owedChains.get(key) ?? [])]
  owedChains.delete(key)
  windows.say(HEARD, { change, chain })
  heard(change, chain, act)
}
windows.hear(HEARD, ({ change, chain }) => heard(change as OwnChange, chain as Chain))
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
  const today = todayOf()
  let made = false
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
    const make = async () => {
      await invoke('create_folder', { path: to }).catch(quietly)
      const title = `${row.file.basename} ${due.day}`
      const at = joinPath(to, `${title}.md`)
      const words = await templateWords(path, title)
      if (words === null) return
      const listed = workspace.freeName(to, `${title}.md`) !== `${title}.md`
      if (
        !listed &&
        (await writeIfAbsent(at, due.missed.length ? withProperties(words, { missed: due.missed }) : words))
      ) {
        await workspace.fileCame(at, 'file', null)
      }
      await changeText(workspace, path, (now) => withProperties(now, { made: due.day }))
    }
    await turn.write(() =>
      make().catch((error: unknown) => {
        quietly(error)
        log('warn', `repeat: ${path} does not say ${due.day} was made, so it is asked again - ${String(error)}`)
      }),
    )
    made = true
  }
  if (made) await workspace.loadTree()
}
