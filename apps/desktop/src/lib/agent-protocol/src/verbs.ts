import type { AgentScope as Scope } from '@orden/contracts'
export const ACTIVE_FOR = 15_000
export const CRATE_ASKS = [
  'agent.reader_tabs',
  'agent.lend',
  'agent.store_for',
  'agent.markdown',
  'agent.may_hand',
  'agent.program_free',
  'agent.working_folder',
] as const
export type CrateAsk = (typeof CRATE_ASKS)[number]
export const actOf = (verb: string, args: Readonly<Record<string, unknown>>): string =>
  verb === 'run_command' ? `${verb}@${String(args.id)}` : verb
export type { Scope }
export type Category =
  | 'paying'
  | 'sending'
  | 'publishing'
  | 'deleting'
  | 'signing_in'
  | 'settings'
  | 'terminal'
  | 'files'
  | 'writing'
  | 'trashing'
  | 'unread'
  | 'showing'
  | 'takeover'
  | 'pairing'
  | 'tools'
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
export type Code =
  | 'unsupported_on_this_engine'
  | 'bad_arguments'
  | 'not_granted'
  | 'site_denied'
  | 'no_such_tab'
  | 'no_such_ref'
  | 'stopped'
  | 'password_field'
  | 'limit'
  | 'timeout'
  | 'failed'
  | 'no_dialog'
  | 'denied'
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
  asked: number
  answer: 'pending' | 'allowed' | 'denied' | 'expired' | 'done'
}
export const AGENT_COMMANDS = [
  'agents_read',
  'agents_write',
  'agents_mint',
  'agents_stop',
  'agents_resume',
  'agents_answer',
  'agents_keep_always',
  'agents_ask',
  'agents_paths',
  'agents_dialog_path',
  'agents_picture',
  'agents_state',
  'agents_log',
  'agents_log_after',
  'agents_log_days',
  'agents_log_clear',
  'agents_adopt',
  'agents_peek',
  'agents_capture',
  'agents_shell',
  'agents_hold',
] as const
export interface Overview {
  agents: Grant[]
  tabs: [string, AgentTab][]
  approvals: Approval[]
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
  | { kind: 'show'; window: string; tab: string; front: boolean }
  | { kind: 'tab'; agent: string; id: string; url: string; title: string }
  | { kind: 'closed'; agent: string; id: string }
  | { kind: 'stopped'; closed: boolean }
  | { kind: 'connected'; agents: string[] }
  | { kind: 'ended'; thread: string }
