import { amend, isRecord, isString, stored } from '../../platform/src/api'
import type { Answers, Step } from './flow'
import { isStep, STEPS } from './flow'
import { PROGRESS_KEY } from './gate.svelte'

const REQUESTS_KEY = 'orden:setup-requests'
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
const requested = (kept: unknown): string[] => (Array.isArray(kept) ? kept.filter(isString) : [])
export function hasRequested(key: string): boolean {
  return requested(stored(REQUESTS_KEY)).includes(key)
}
export function request(key: string): void {
  if (!hasRequested(key)) amend(REQUESTS_KEY, (was) => [...requested(was()), key])
}
export function heardBefore(): boolean {
  return stored(HEARD_KEY) !== null
}
export function keepHeard(answer: { id: string; said: string } | null): void {
  amend(HEARD_KEY, () => answer)
}
