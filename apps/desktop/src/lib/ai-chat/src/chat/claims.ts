import { answerFor, freed, inTurn, locksHere, stillHeld } from '../../../platform/src/api'
import { turns } from './turns.svelte'

type Release = () => void
interface Claim {
  release: Release
  heard: () => void
  still: () => Promise<boolean>
}
const claims = new Map<string, Claim>()
const answerKey = (id: string) => `orden-ai-answer:${id}`
export async function claimAnswer(id: string, lost: () => void = () => undefined): Promise<Release | null> {
  if (claims.has(id)) return null
  const locks = await locksHere()
  if (!locks) return claims.has(id) ? null : () => undefined
  try {
    return await new Promise<Release | null>((resolve, reject) => {
      let mine: Claim | null = null
      locks
        .request(answerKey(id), { ifAvailable: true }, (lock) => {
          if (!lock || claims.has(id)) {
            resolve(null)
            return undefined
          }
          const alive = answerFor(answerKey(id))
          return new Promise<void>((release) => {
            const claim: Claim = {
              release: () => {
                if (claims.get(id) === claim) claims.delete(id)
                alive()
                release()
              },
              heard: lost,
              still: stillHeld(locks, answerKey(id)),
            }
            mine = claim
            claims.set(id, claim)
            resolve(claim.release)
          })
        })
        .catch((error: unknown) => {
          if (!mine) throw error
          answerLost(id, mine)
        })
        .catch(reject)
    })
  } catch {
    return null
  }
}
function answerLost(id: string, claim: Claim): void {
  if (claims.get(id) !== claim) return
  claim.release()
  claim.heard()
}
export async function stillAnswering(id: string): Promise<boolean> {
  const claim = claims.get(id)
  if (!claim) return !turns.isAway(id)
  if (await claim.still()) return true
  answerLost(id, claim)
  return false
}
export type Answering = 'there' | 'nowhere' | 'unknown'
async function locksHeld(): Promise<(string | undefined)[] | undefined> {
  const locks = await locksHere()
  return (await locks?.query().catch(() => undefined))?.held?.map((one) => one.name)
}
export async function whoAnswers(): Promise<(id: string) => Answering> {
  const held = await locksHeld()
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
