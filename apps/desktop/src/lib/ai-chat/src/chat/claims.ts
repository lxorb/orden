import { answerFor, freed, inTurn, locksHere, stillHeld, windows } from '../../../platform/src/api'

export interface Claim {
  release: () => void
  still: () => Promise<boolean>
}
const claims = new Map<string, Claim>()
const answerKey = (id: string) => `orden-ai-answer:${id}`
export async function claimAnswer(id: string, lost: () => void = () => undefined): Promise<Claim | null> {
  if (claims.has(id)) return null
  const locks = await locksHere()
  if (!locks) return claims.has(id) ? null : { release: () => undefined, still: () => Promise.resolve(true) }
  try {
    return await new Promise<Claim | null>((resolve, reject) => {
      let gone: (() => void) | null = null
      locks
        .request(answerKey(id), { ifAvailable: true }, (lock) => {
          if (!lock || claims.has(id)) {
            resolve(null)
            return undefined
          }
          const alive = answerFor(answerKey(id))
          const isStill = stillHeld(locks, answerKey(id))
          return new Promise<void>((free) => {
            const release = () => {
              if (claims.get(id) === claim) claims.delete(id)
              alive()
              free()
            }
            const over = () => {
              if (claims.get(id) !== claim) return
              release()
              lost()
            }
            const claim: Claim = {
              release,
              still: async () => {
                if (await isStill()) return true
                over()
                return false
              },
            }
            gone = over
            claims.set(id, claim)
            resolve(claim)
          })
        })
        .catch((error: unknown) => {
          if (!gone) throw error
          gone()
        })
        .catch(reject)
    })
  } catch {
    return null
  }
}
export type Answering = 'there' | 'nowhere' | 'unknown'
async function locksHeld(): Promise<(string | undefined)[] | undefined> {
  const locks = await locksHere()
  return (await locks?.query().catch(() => undefined))?.held?.map((one) => one.name)
}
const WAITS = 'orden-ai-waits:'
const waits = new Map<string, () => void>()
let waitsThere: ReadonlySet<string> = new Set()
export function waitsHere(id: string, on: boolean): void {
  if (waits.has(id) === on) return
  waits.get(id)?.()
  waits.delete(id)
  if (!on) return
  const over = new Promise<void>((free) => waits.set(id, free))
  const say = () => windows.say('thread-written', { id })
  void locksHere()
    .then((locks) =>
      locks
        ?.request(`${WAITS}${id}:${windows.me}`, () => {
          say()
          return over
        })
        .then(say),
    )
    .catch(() => undefined)
}
export const isWaitedFor = (id: string): boolean => waits.has(id) || waitsThere.has(id)
export async function whoAnswers(): Promise<(id: string) => Answering> {
  const held = await locksHeld()
  const there = held?.filter((name) => name?.startsWith(WAITS) && !name.endsWith(`:${windows.me}`)) ?? []
  waitsThere = new Set(there.map((name) => name?.slice(WAITS.length, name.lastIndexOf(':')) ?? ''))
  return (id) => (claims.has(id) ? 'nowhere' : !held ? 'unknown' : held.includes(answerKey(id)) ? 'there' : 'nowhere')
}
const goalKey = (id: string) => `orden-ai-goal:${id}`
const pursuing = new Set<{ readonly id: string }>()
export async function whilePursuing(id: string, work: () => Promise<void>): Promise<void> {
  const mine = { id }
  pursuing.add(mine)
  try {
    await inTurn(() => goalKey(id), work)
  } finally {
    pursuing.delete(mine)
  }
}
export const isPursued = async (id: string): Promise<boolean> =>
  [...pursuing].some((one) => one.id === id) || !!(await locksHeld())?.includes(goalKey(id))
const letGo = (key: string): Promise<boolean> =>
  freed(key).then(
    () => true,
    () => false,
  )
export const goalFreed = (id: string): Promise<boolean> => letGo(goalKey(id))
export const answerFreed = (id: string): Promise<boolean> => letGo(answerKey(id))
