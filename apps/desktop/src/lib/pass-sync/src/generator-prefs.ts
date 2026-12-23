import {
  DEFAULT_MEMORABLE,
  DEFAULT_RANDOM,
  MEMORABLE_WORDS,
  memorablePassword,
  type MemorableRule,
  RANDOM_LENGTH,
  randomPassword,
  type RandomRule,
  SEPARATORS,
  type WordsRule,
} from '@orden/pass/generate'
import { recordIn, type Fields } from '@orden/pass/shape'
import { DEFAULT_USERNAME, username, type UsernameRule } from '@orden/pass/username'
import { WORDS } from '@orden/pass/words'
import { keepJson, stored } from '../../platform/src/api'

export const MODES = ['random', 'memorable', 'username'] as const
export type GeneratorMode = (typeof MODES)[number]
export interface GeneratorPrefs {
  mode: GeneratorMode
  random: RandomRule
  memorable: MemorableRule
  username: UsernameRule
}
const KEY = 'orden:pass-generator'
function fieldsOf(value: unknown): Fields {
  return recordIn(value) ?? {}
}
function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}
function count(value: unknown, range: { min: number; max: number }, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= range.min && value <= range.max
    ? value
    : fallback
}
function randomIn(raw: Fields): RandomRule {
  return {
    length: count(raw.length, RANDOM_LENGTH, DEFAULT_RANDOM.length),
    upper: flag(raw.upper, DEFAULT_RANDOM.upper),
    digits: flag(raw.digits, DEFAULT_RANDOM.digits),
    symbols: flag(raw.symbols, DEFAULT_RANDOM.symbols),
  }
}
function wordsIn<T extends WordsRule>(raw: Fields, standard: T) {
  return {
    words: count(raw.words, MEMORABLE_WORDS, standard.words),
    separator: SEPARATORS.find((one) => one === raw.separator) ?? (standard.separator as T['separator']),
    capitalize: flag(raw.capitalize, standard.capitalize),
    numbers: flag(raw.numbers, standard.numbers),
  }
}
export function readPrefs(): GeneratorPrefs {
  const raw = fieldsOf(stored(KEY))
  const username = fieldsOf(raw.username)
  return {
    mode: MODES.find((one) => one === raw.mode) ?? 'random',
    random: randomIn(fieldsOf(raw.random)),
    memorable: wordsIn(fieldsOf(raw.memorable), DEFAULT_MEMORABLE),
    username: { ...wordsIn(username, DEFAULT_USERNAME), leet: flag(username.leet, DEFAULT_USERNAME.leet) },
  }
}
export function keepPrefs(prefs: GeneratorPrefs): void {
  keepJson(KEY, prefs)
}
export function generated(prefs: GeneratorPrefs): string {
  switch (prefs.mode) {
    case 'random':
      return randomPassword(prefs.random)
    case 'memorable':
      return memorablePassword(prefs.memorable, WORDS)
    case 'username':
      return username(prefs.username, WORDS)
  }
}
