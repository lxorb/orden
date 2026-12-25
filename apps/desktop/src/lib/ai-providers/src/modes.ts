export const MODES = ['approve', 'auto', 'full'] as const
export type Mode = (typeof MODES)[number]
export const FIRST_MODE: Mode = 'approve'
const WORDS: Record<Mode, string> = {
  approve: 'Approve',
  auto: 'Auto',
  full: 'Full permissions',
}
export function modeWord(mode: Mode): string {
  return WORDS[mode]
}
export function modeIn(value: unknown): Mode | null {
  if (value === 'ask' || value === 'plan') return FIRST_MODE
  if (value === 'agent') return 'full'
  return MODES.find((one) => one === value) ?? null
}
export function nextMode(mode: Mode): Mode {
  return mode === 'approve' ? 'auto' : 'approve'
}
export function noMoreThan(asked: Mode, held: Mode): Mode | null {
  return MODES.indexOf(asked) <= MODES.indexOf(held) ? asked : null
}
export function modeOfGrant(supervision: 'unsupervised' | 'confirm' | 'autonomous'): Mode {
  if (supervision === 'confirm') return 'approve'
  return supervision === 'autonomous' ? 'full' : 'auto'
}
