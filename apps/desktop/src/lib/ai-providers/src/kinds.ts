import type { Api } from './chat/types'

export type LocalKind = 'claude-code' | 'codex' | 'gemini-cli'
export type ProviderKind = 'anthropic' | 'openai' | 'gemini' | 'compatible' | 'chatgpt' | LocalKind
export type Maker = 'anthropic' | 'openai' | 'google' | 'compatible'
export type Vendor = string
export const CLAUDE: Vendor = 'claude'
export const OPENAI: Vendor = 'openai'
export const GEMINI: Vendor = 'gemini'
export interface Adding {
  kind: ProviderKind
  key: string
  name: string
  baseUrl: string
}
interface MakerRow {
  name: string
  mark: ProviderKind
  vendor: Vendor | null
  brand: string | null
}
export const MAKERS: Record<Maker, MakerRow> = {
  anthropic: { name: 'Anthropic', mark: 'anthropic', vendor: CLAUDE, brand: 'claude' },
  openai: { name: 'OpenAI', mark: 'openai', vendor: OPENAI, brand: 'openai' },
  google: { name: 'Google', mark: 'gemini', vendor: GEMINI, brand: 'googlegemini' },
  compatible: { name: 'OpenAI-compatible', mark: 'compatible', vendor: null, brand: null },
}
interface KindRow {
  name: string
  maker: Maker
  road: string
  hint: string
  plan: string
  api: Api | null
  root: string
}
function program(name: string, maker: Maker, plan: string, uses = `${plan} plan`): KindRow {
  const hint = `Uses your ${uses} through ${name} on this computer.`
  return { name, maker, road: name, hint, plan, api: null, root: '' }
}
function hosted(name: string, maker: Maker, api: Api, root: string): KindRow {
  return { name, maker, road: 'API key', hint: 'Paid by use on your API account.', plan: '', api, root }
}
const OPENAI_ROOT = 'https://api.openai.com/v1'
export const KINDS: Record<ProviderKind, KindRow> = {
  'claude-code': program('Claude Code', 'anthropic', 'Claude'),
  chatgpt: {
    ...hosted('ChatGPT', 'openai', 'responses', OPENAI_ROOT),
    road: 'ChatGPT',
    hint: 'Sign in with your ChatGPT plan.',
    plan: 'ChatGPT',
  },
  codex: program('Codex', 'openai', 'ChatGPT'),
  'gemini-cli': program('Gemini CLI', 'google', 'Gemini', 'Google account'),
  anthropic: hosted('Claude', 'anthropic', 'anthropic', 'https://api.anthropic.com/v1'),
  openai: hosted('OpenAI', 'openai', 'responses', OPENAI_ROOT),
  gemini: hosted('Gemini', 'google', 'gemini', 'https://generativelanguage.googleapis.com/v1beta'),
  compatible: { ...hosted('OpenAI-compatible', 'compatible', 'completions', ''), road: 'OpenAI-compatible', hint: '' },
}
export const VENDORS: ReadonlyMap<Vendor, string> = new Map(
  Object.values(MAKERS).flatMap(({ vendor, mark }) => (vendor === null ? [] : [[vendor, KINDS[mark].name]])),
)
const ALL = Object.keys(KINDS) as ProviderKind[]
export function isKind(value: unknown): value is ProviderKind {
  return typeof value === 'string' && Object.hasOwn(KINDS, value)
}
export function isLocal(kind: ProviderKind): kind is LocalKind {
  return kind === 'claude-code' || kind === 'codex' || kind === 'gemini-cli'
}
export function keyed({ kind }: { kind?: unknown }): boolean {
  return !isKind(kind) || (kind !== 'chatgpt' && !isLocal(kind))
}
export function steers(kind: ProviderKind): boolean {
  return kind === 'codex' || !isLocal(kind)
}
export function offeredKinds(desktop: boolean, claudeCode: boolean): ProviderKind[] {
  return ALL.filter((kind) => keyed({ kind }) || (desktop && (claudeCode || kind !== 'claude-code')))
}
export function roadsOf(maker: Maker, offered: readonly ProviderKind[]): ProviderKind[] {
  return ALL.filter((kind) => KINDS[kind].maker === maker && offered.includes(kind))
}
export function makersOf(offered: readonly ProviderKind[]): Maker[] {
  return (Object.keys(MAKERS) as Maker[]).filter((maker) => roadsOf(maker, offered).length > 0)
}
