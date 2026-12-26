import { unixLines } from '../../documents/src/api'
import { type Draft, readClosed, readDraft, unwritten, wordsOnly } from './session'
import {
  forget,
  ifFree,
  amend,
  locksHere,
  livingWindows,
  log,
  isNumber,
  isRecord,
  recorded,
  shareTaken,
  wordsHash,
} from '../../platform/src/api'
import { CLOSED, graceLeft, LEAVING_GRACE, leftAt, ownSlot, slotLock, slotOf, UNLOCKED } from './slot'
import { keysLeft, leftSession, sharesHeld } from './written'
import { type Asks, cameBack, wordsOnto } from './unwritten'

function parted(value: unknown, found: Draft[]): unknown {
  if (Array.isArray(value)) return value.map((one) => parted(one, found))
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const [name, field] of Object.entries(value)) {
    if (name === 'tabs' && Array.isArray(field)) Object.assign(out, strip(value, field, found))
    else if ((name === 'closed' || name === 'away') && Array.isArray(field)) out[name] = stack(field, found)
    else if (name !== 'active' && name !== 'recent') out[name] = parted(field, found)
    else if (!Array.isArray(value.tabs)) out[name] = field
  }
  return out
}
function strip(pane: Record<string, unknown>, tabs: unknown[], found: Draft[]) {
  const moved = new Map<number, number>()
  const kept: unknown[] = []
  tabs.forEach((one, at) => {
    const draft = readDraft(one)
    if (draft && wordsOnly(draft)) {
      found.push(draft)
      return
    }
    moved.set(at, kept.length)
    kept.push(one)
  })
  const active = isNumber(pane.active) ? pane.active : 0
  const next = tabs.findIndex((_, at) => at >= active && moved.has(at))
  return {
    tabs: kept,
    ...('active' in pane ? { active: moved.get(next) ?? Math.max(kept.length - 1, 0) } : {}),
    ...(Array.isArray(pane.recent)
      ? {
          recent: pane.recent.flatMap((at: unknown) => {
            const to = isNumber(at) ? moved.get(at) : undefined
            return to === undefined ? [] : [to]
          }),
        }
      : {}),
  }
}
function stack(closed: unknown[], found: Draft[]): unknown[] {
  return closed.filter((one) => {
    const entry = readClosed(one)
    if (!entry || !unwritten(entry)) return true
    found.push(entry.draft)
    return false
  })
}
const takenAs = ({ share, kind, name, path, space, doc }: Draft) =>
  shareTaken(share, wordsHash(JSON.stringify([kind, name, path, space, doc])))
async function untaken(drafts: readonly Draft[]): Promise<Draft[]> {
  const held = await sharesHeld()
  return drafts.filter((one) => !held.some((share) => `${share}/`.startsWith(`${takenAs(one)}/`)))
}
export async function takeSessionsLeft(
  mine: number,
  take: (drafts: Draft[]) => Promise<void>,
  starting: boolean,
  locks?: LockManager,
  now = Date.now(),
): Promise<number> {
  const telling = await locksHere(locks)
  const living = new Set((await livingWindows()).map(ownSlot))
  let soonest = 0
  const again = (wait: number) => (soonest = Math.min(soonest || wait, wait))
  for (const key of await keysLeft(mine)) {
    const slot = slotOf(key)
    if (slot === null || living.has(slot)) continue
    if (!telling && (mine !== 0 || slot < UNLOCKED)) continue
    const left = leftAt(slot)
    if (!starting && left !== CLOSED) continue
    const wait = graceLeft(left, now)
    if (wait) {
      again(wait)
      continue
    }
    let working: Promise<void> = Promise.resolve()
    const work = async () => {
      const { session, lost, taken } = await leftSession(key)
      const drafts = lost.flatMap((one) => readDraft(one) ?? [])
      const rest = parted(session, drafts)
      const coming = await untaken(drafts)
      if (coming.length) await take(coming)
      if (slot !== 0) forget(key)
      else if (!drafts.length || (isRecord(rest) && !amend(key, () => rest))) return
      await taken(await recorded())
    }
    if (telling) {
      const patient = left ? { signal: AbortSignal.timeout(LEAVING_GRACE) } : undefined
      const held = await ifFree(telling, slotLock(slot), () => (working = work()), patient)
      if (patient && held !== 'held') again(LEAVING_GRACE)
    } else working = work()
    await working.catch((error: unknown) => {
      log('warn', `session: ${key} stays - ${String(error)}`)
    })
  }
  return soonest
}
const APART = { shown: false, versionKept: () => Promise.resolve(false) }
export async function asDrafts(
  drafts: readonly Draft[],
  asks: (draft: Draft) => Omit<Asks, keyof typeof APART>,
): Promise<Draft[]> {
  const out: Draft[] = []
  for (const [at, draft] of drafts.entries()) {
    const { path } = draft
    const taken: Draft = { ...draft, share: takenAs(draft) }
    if (path !== null) {
      if (saidBeside(draft, at, drafts)) continue
      const back = await cameBack({ ...draft, path }, { ...asks(draft), ...APART })
      if (!back.dirty) continue
      if (back.path === null) {
        Object.assign(taken, { path: null, space: back.home ?? draft.space })
        delete taken.base
        delete taken.next
      }
    }
    out.push(taken)
  }
  return out
}
function saidBeside(draft: Draft, at: number, drafts: readonly Draft[]): boolean {
  if (draft.share === undefined) return false
  for (const [there, other] of drafts.entries()) {
    if (there === at || other.share !== draft.share || other.path === null) continue
    if (other.doc !== draft.doc && !saidThere(draft, other.doc)) continue
    if (there < at || !saidThere(other, draft.doc)) return true
  }
  return false
}
function saidThere(draft: Draft, read: string): boolean {
  const disk = unixLines(read)
  const words = unixLines(draft.doc)
  return disk === words || wordsOnto(draft, 'note', disk) === disk
}
