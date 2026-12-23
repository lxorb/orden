import { amend, isRecord, stored } from '../../platform/src/api'
import type { Answers, Step } from './flow'
import { isStep, STEPS } from './flow'
import { PROGRESS_KEY } from './gate.svelte'

const HEARD_KEY = 'orden:setup-heard'
export interface Progress {
  step: Step
  answers: Answers
  trail: readonly Step[]
  signedIn: boolean
}
export type Kept = Progress | 'done' | null
export function keptProgress(said: unknown): Kept {
  if (said === 'done') return 'done'
  if (!isRecord(said) || !isStep(said.step)) return null
  const answers = isRecord(said.answers) ? said.answers : {}
  const text = (value: unknown) => (typeof value === 'string' ? value : null)
  const code = answers.code === 'yes' || answers.code === 'no' ? answers.code : null
  const step = said.step
  const walked = Array.isArray(said.trail) ? said.trail.filter(isStep) : []
  const trail = walked.at(-1) === step ? walked : STEPS.slice(0, STEPS.indexOf(step) + 1)
  return {
    step,
    answers: { browser: text(answers.browser), notes: text(answers.notes), code },
    trail,
    signedIn: said.signedIn === true,
  }
}
export function readProgress(): Kept {
  return keptProgress(stored(PROGRESS_KEY))
}
export function waitForAccount(): void {
  amend(PROGRESS_KEY, () => 'waiting')
}
export function keepProgress(progress: Progress): void {
  amend(PROGRESS_KEY, () => progress)
}
export function heardBefore(): boolean {
  return stored(HEARD_KEY) !== null
}
export function keepHeard(): void {
  amend(HEARD_KEY, () => true)
}
