import { amend, isRecord, stored } from '../../platform/src/api'
import { type Answers, isStep, type Step } from './flow'

export interface Progress {
  answers: Answers
  trail: readonly Step[]
  signedIn: boolean
}
export function progressIn(kept: unknown): Progress | null {
  if (!isRecord(kept) || !Array.isArray(kept.trail)) return null
  const trail = kept.trail.filter(isStep)
  if (!trail.length) return null
  const answers = isRecord(kept.answers) ? kept.answers : {}
  const text = (value: unknown) => (typeof value === 'string' ? value : null)
  const code = answers.code === 'yes' || answers.code === 'no' ? answers.code : null
  return {
    answers: { browser: text(answers.browser), notes: text(answers.notes), code },
    trail,
    signedIn: kept.signedIn === true,
  }
}
const HEARD_KEY = 'orden:setup-heard'
export function heardBefore(): boolean {
  return stored(HEARD_KEY) !== null
}
export function keepHeard(): void {
  amend(HEARD_KEY, () => true)
}
