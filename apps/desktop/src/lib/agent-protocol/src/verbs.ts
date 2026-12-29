import type { AgentScope as Scope } from '@orden/contracts'
import type { Category, Code } from '../../crate/src/api'
export const ACTIVE_FOR = 15_000
export const CRATE_ASKS = [
  'agent.reader_tabs',
  'agent.lend',
  'agent.store_for',
  'agent.markdown',
  'agent.may_hand',
  'agent.program_free',
  'agent.file',
  'agent.working_folder',
] as const
export type CrateAsk = (typeof CRATE_ASKS)[number]
export const actOf = (verb: string, args: Readonly<Record<string, unknown>>): string =>
  verb === 'run_command' ? `${verb}@${String(args.id)}` : verb
export type { Category, Code, Scope }
export type SiteRule = 'allow' | 'deny' | 'agent-store'
export interface Grant {
  id: string
  name: string
  client: string
  scopes: Scope[]
  spaces: 'all' | string[]
  sites: Record<string, SiteRule>
  scripts: string[]
  mode: 'unsupervised' | 'confirm' | 'autonomous'
  asks: Partial<Record<Category, boolean>>
  always: Record<string, Category[]>
  programs: string[]
  limits: { tabs: number; calls: number; navigations: number; memory: number }
  created: number
}
export interface Minted {
  grant: Grant
  token: string
}
export interface ReaderTab {
  id: string
  title: string
  url: string
  space?: string
  front: boolean
  on_screen: boolean
}
export interface AgentTab {
  id: string
  url: string
  title: string
  loading: boolean
  store: 'reader' | 'agent' | 'space'
  parked: boolean
}
export interface StoreSaid {
  space: string
  store: string | null
}
export interface Approval {
  id: string
  agent: string
  name: string
  category: Category
  summary: string
  site?: string
  tab?: string
  verb?: string
  thread?: string
  step?: string
  asked: number
  answer: 'pending' | 'allowed' | 'denied' | 'expired' | 'done'
}
export interface AgentQuestion {
  id: string
  agent: string
  thread?: string
  step?: string
  kind: 'notice' | 'choice' | 'text'
  message: string
  choices: string[]
  placeholder?: string
}
export interface Question {
  question: string
  header: string
  options: { label: string; description: string }[]
  multiple?: boolean
  custom?: boolean
  placeholder?: string
}
export interface Ask {
  id: string
  thread?: string | undefined
  step?: string | undefined
  summary: string
  category?: Category
  questions?: Question[]
}
export interface Overview {
  agents: Grant[]
  tabs: [string, AgentTab][]
  approvals: Approval[]
  questions: AgentQuestion[]
  stopped: boolean
  halted: string[]
  connected: string[]
}
export const CAPTURE_AS = ['clip', 'screenshot', 'pdf'] as const
export type CaptureAs = (typeof CAPTURE_AS)[number]
export interface Picture {
  png: string
  width: number
  height: number
}
export interface Captured {
  url: string
  title: string
  html?: string
  png?: string
  pdf?: string
}
export type AgentEvent =
  | { kind: 'acting'; agent: string; tab: string; verb: string }
  | { kind: 'paused'; agent: string }
  | { kind: 'resumed'; agent: string }
  | { kind: 'asked'; approval: Approval }
  | { kind: 'answered'; approval: Approval }
  | { kind: 'questioned'; question: AgentQuestion }
  | { kind: 'settled'; id: string }
  | { kind: 'show'; window: string; tab: string; front: boolean }
  | { kind: 'tab'; agent: string; id: string; url: string; title: string }
  | { kind: 'closed'; agent: string; id: string }
  | { kind: 'stopped'; closed: boolean }
  | { kind: 'connected'; agents: string[] }
  | { kind: 'ended'; thread: string }
