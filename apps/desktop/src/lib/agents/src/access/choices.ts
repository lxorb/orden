const LOCAL = ['claude-code', 'codex', 'antigravity'] as const
const ACCOUNT = ['claude', 'chatgpt'] as const
export type LocalChoice = (typeof LOCAL)[number] | 'other'
export type AccountChoice = (typeof ACCOUNT)[number] | 'other'
export type Choice = LocalChoice | AccountChoice
export function choices(local: boolean, account: boolean): Choice[] {
  if (!local && !account) return []
  return [...(local ? LOCAL : []), ...(account ? ACCOUNT : []), 'other']
}
export function shownFirst(offered: readonly Choice[], last: string | null): Choice | null {
  return offered.find((one) => one === last) ?? offered[0] ?? null
}
export const onThisComputer = (choice: Choice): choice is LocalChoice => choice !== 'claude' && choice !== 'chatgpt'
export const viaAccount = (choice: Choice): choice is AccountChoice => choice === 'other' || !onThisComputer(choice)
