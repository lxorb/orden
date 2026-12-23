import { memorablePassword, type WordsRule } from './generate'

export interface UsernameRule extends WordsRule {
  leet: boolean
}
export const DEFAULT_USERNAME: UsernameRule = {
  words: 2,
  separator: 'none',
  capitalize: true,
  numbers: true,
  leet: false,
}
const LEET: Record<string, string> = { a: '4', e: '3', i: '1', o: '0', s: '5', t: '7' }
function leetOf(text: string): string {
  return text.replace(/[aeiost]/gi, (letter) => LEET[letter.toLowerCase()] ?? letter)
}
export function username(rule: UsernameRule, words: readonly string[]): string {
  const joined = memorablePassword(rule, words)
  return rule.leet ? leetOf(joined) : joined
}
