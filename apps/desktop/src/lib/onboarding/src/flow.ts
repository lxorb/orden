import { sought } from '@orden/markdown/words'
import type { Heard } from './catalog'
import { systemOf, type Visitor } from '../../showcase/src/api'

export const STEPS = [
  'account',
  'appearance',
  'heard',
  'browser',
  'import',
  'notes',
  'code',
  'ai',
  'mcp',
  'welcome',
] as const
export type Step = (typeof STEPS)[number]
export type Coding = 'yes' | 'no' | null
export interface Answers {
  heard: Heard | null
  browser: string | null
  notes: string | null
  code: Coding
}
export interface Reach {
  signedIn: boolean
  importable: (browser: string) => boolean
  signIns: boolean
  mcpFound: boolean
  linux: boolean
}
export function onLinux(native: string | null, visitor: Visitor | null): boolean {
  if (native !== null) return native === 'linux'
  return visitor !== null && systemOf(visitor) === 'linux'
}
export const offersApiKey = (code: Coding): boolean => code !== 'no'
const NEEDS: Partial<Record<Step, (answers: Answers, reach: Reach) => boolean>> = {
  account: (_, { signedIn }) => !signedIn,
  import: ({ browser }, { importable }) => browser !== null && importable(browser),
  code: (_, { linux }) => !linux,
  ai: ({ code }, { signIns }) => __AI__ && (signIns || offersApiKey(code)),
  mcp: (_, { mcpFound }) => mcpFound,
}
export const shows = (step: Step, answers: Answers, reach: Reach): boolean => NEEDS[step]?.(answers, reach) ?? true
export function stepAfter(step: Step | null, answers: Answers, reach: Reach): Step {
  const later = STEPS.slice(step === null ? 0 : STEPS.indexOf(step) + 1)
  return later.find((one) => shows(one, answers, reach)) ?? 'welcome'
}
export const isStep = (value: unknown): value is Step => STEPS.some((one) => one === value)
const CLEAN = new Set(['notion', 'apple', 'evernote', 'keep', 'roam'])
const LIVE = new Set(['obsidian', 'markdown', 'bear', 'logseq'])
export function hidesMarks(app: string | null): boolean | null {
  if (app === null || !(CLEAN.has(app) || LIVE.has(app))) return null
  return CLEAN.has(app)
}
export type KeyedKind = 'anthropic' | 'openai' | 'gemini'
export function keyKindOf(typed: string): KeyedKind | null {
  const key = typed.trim()
  if (key.length < 20 || /\s/.test(key)) return null
  if (key.startsWith('sk-ant-')) return 'anthropic'
  if (key.startsWith('AIza')) return 'gemini'
  return key.startsWith('sk-') ? 'openai' : null
}
export function matching<T extends { name: string }>(list: readonly T[], query: string): readonly T[] {
  const wanted = sought(query.trim())
  return list.filter((one) => sought(one.name).includes(wanted))
}
export function typedName(query: string): string {
  return query
    .trim()
    .replace(/(^|\s)(\p{Ll})/gu, (_whole, space: string, letter: string) => `${space}${letter.toLocaleUpperCase()}`)
}
export function continuesOn(device: string, named: string): 'MacBook' | 'computer' | null {
  if (device === 'desktop') return null
  return /^(iPhone|iPad|iOS)\b/.test(named) ? 'MacBook' : 'computer'
}
export const PHONE_NAMES: Record<typeof __ORDEN_APP__, string | null> = {
  orden: null,
  notes: 'Orden Notes',
  todo: 'Orden Todo',
  chat: 'Orden Chat',
  track: 'Orden Track',
}
