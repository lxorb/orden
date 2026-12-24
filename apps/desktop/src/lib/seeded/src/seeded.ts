import { forget, keep, storedText } from '../../platform/src/api'

const KEY = 'orden:seeded'
export const wasSeeded = (): boolean => storedText(KEY) === 'yes'
export function markSeeded(): void {
  keep(KEY, 'yes')
}
const SPACE_KEY = 'orden:seed-space'
export function markSeedSpace(root: string): void {
  keep(SPACE_KEY, root)
}
export function seedSpaceRoot(): string | null {
  return storedText(SPACE_KEY)
}
export function forgetSeedSpace(): void {
  forget(SPACE_KEY)
}
