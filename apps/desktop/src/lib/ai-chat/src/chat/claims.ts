import { answerFor, freed, locksHere, stillHeld } from '../../../platform/src/api'

interface Claim {
  release: () => void
  lost: boolean
  heard: () => void
  still: () => Promise<boolean>
}
const claims = new Map<string, Claim>()
const answerKey = (id: string) => `orden-ai-answer:${id}`
export async function claimAnswer(id: string, lost: () => void = () => undefined): Promise<boolean> {
  if (claims.has(id)) return false
  const locks = await locksHere()
  if (!locks) return !claims.has(id)
  try {
    return await new Promise<boolean>((resolve, reject) => {
      let mine: Claim | null = null
      locks
        .request(answerKey(id), { ifAvailable: true }, (lock) => {
          if (!lock || claims.has(id)) {
            resolve(false)
            return undefined
          }
          resolve(true)
          const alive = answerFor(answerKey(id))
          return new Promise<void>((release) => {
            const done = () => {
              alive()
              release()
            }
            mine = { release: done, lost: false, heard: lost, still: stillHeld(locks, answerKey(id)) }
            claims.set(id, mine)
          })
        })
        .catch((error: unknown) => {
          if (!mine) throw error
          answerLost(mine)
        })
        .catch(reject)
    })
  } catch {
    return false
  }
}
function answerLost(claim: Claim): void {
  if (claim.lost) return
  claim.lost = true
  claim.release()
  claim.heard()
}
export const isLost = (id: string): boolean => claims.get(id)?.lost ?? false
export async function stillAnswering(id: string): Promise<boolean> {
  const claim = claims.get(id)
  if (!claim) return true
  if (!claim.lost && (await claim.still())) return true
  answerLost(claim)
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
export async function whilePursuing(id: string, work: () => Promise<void>): Promise<void> {
  const locks = await locksHere()
  if (locks) await locks.request(goalKey(id), { mode: 'shared' }, work)
  else await work()
}
export const isPursued = async (id: string): Promise<boolean> => !!(await locksHeld())?.includes(goalKey(id))
export const answerFreed = (id: string): Promise<boolean> =>
  freed(answerKey(id)).then(
    () => true,
    () => false,
  )
export function unclaimAnswer(id: string): void {
  claims.get(id)?.release()
  claims.delete(id)
}
