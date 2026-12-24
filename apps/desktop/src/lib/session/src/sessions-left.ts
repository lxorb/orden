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
  wordsHash,
} from '../../platform/src/api'
import { leftLately, ownSlot, slotLock, slotOf, UNLOCKED } from './slot'
import { keysLeft, leftSession, sharesHeld } from './written'
import { mergedOver } from './unwritten'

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
const shareTaken = ({ share = '', kind, name, path, space, doc }: Draft) =>
  `${share}/${wordsHash(JSON.stringify([kind, name, path, space, doc]))}`
async function untaken(drafts: readonly Draft[]): Promise<Draft[]> {
  const held = await sharesHeld()
  return drafts.filter((one) => !held.some((share) => `${share}/`.startsWith(`${shareTaken(one)}/`)))
}
export async function takeSessionsLeft(
  mine: number,
  take: (drafts: Draft[]) => Promise<void>,
  locks?: LockManager,
  now = Date.now(),
): Promise<boolean> {
  const telling = await locksHere(locks)
  const living = new Set((await livingWindows()).map(ownSlot))
  let waiting = false
  for (const key of await keysLeft(mine)) {
    const slot = slotOf(key)
    if (slot === null || living.has(slot)) continue
    if (!telling && (mine !== 0 || slot < UNLOCKED)) continue
    if (leftLately(slot, localStorage, now)) {
      waiting = true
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
      await taken()
    }
    if (telling) await ifFree(telling, slotLock(slot), () => (working = work()))
    else working = work()
    await working.catch((error: unknown) => {
      log('warn', `session: ${key} stays - ${String(error)}`)
    })
  }
  return waiting
}
export async function asDrafts(
  drafts: readonly Draft[],
  says: (path: string) => Promise<string | null>,
  spaceOf: (path: string) => string | null = () => null,
): Promise<Draft[]> {
  const out: Draft[] = []
  for (const [at, draft] of drafts.entries()) {
    const share = shareTaken(draft)
    if (draft.path === null) out.push({ ...draft, share })
    else if (!saidBeside(draft, at, drafts) && !saidThere(draft, await says(draft.path))) {
      const made: Draft = { ...draft, path: null, dirty: true, space: spaceOf(draft.path) ?? draft.space, share }
      delete made.base
      out.push(made)
    }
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
function saidThere(draft: Draft, read: string | null): boolean {
  if (read === null) return false
  const disk = unixLines(read)
  const words = unixLines(draft.doc)
  if (disk === words) return true
  if (draft.base === undefined || draft.kind !== 'note') return false
  return mergedOver(unixLines(draft.base), words, disk) === disk
}
