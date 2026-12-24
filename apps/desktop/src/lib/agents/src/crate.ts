import { invoke, isDesktop } from '../../platform/src/api'
import type { Approval, Grant, Minted, Overview, Picture } from '../../agent-protocol/src/api'
import { hearAgents } from '../../automation/src/api'
import { Grants } from './grants.svelte'

interface LogRead {
  lines: unknown[]
  to: number
  fresh: boolean
}
const only = (agent: string | undefined) => (agent === undefined ? {} : { agent })
const asked = {
  read: () => invoke<Grant[]>('agents_read'),
  write: (was: Grant, now: Grant | null) => invoke<Grant[]>('agents_write', { was, now }),
  mint: (name: string) => invoke<Minted>('agents_mint', { name }),
  state: () => invoke<Overview>('agents_state'),
  stop: (agent?: string) => invoke<boolean>('agents_stop', only(agent)),
  resume: (agent?: string): Promise<void> => invoke('agents_resume', only(agent)),
  answer: (id: string, allow: boolean, always: boolean) =>
    invoke<Approval>('agents_answer', { id, allow, always: always ? 'site' : null }),
  days: () => invoke<string[]>('agents_log_days'),
  day: (day: string) => invoke<unknown[]>('agents_log', { day }),
  log: (day: string, from: number) => invoke<LogRead>('agents_log_after', { day, from }),
  clear: (agent: string): Promise<void> => invoke('agents_log_clear', { agent }),
  adopt: (agentTab: string, tab: string): Promise<void> => invoke('agents_adopt', { agentTab, tab }),
  peek: (tab: string) => invoke<Picture>('agents_peek', { tab }),
  shell: (key: string | null): Promise<void> => invoke('agents_shell', { key }),
  holds: () => invoke<boolean>('agents_hold', { hide: false }),
  hide: () => invoke<boolean>('agents_hold', { hide: true }),
  program: () => invoke<string>('mcp_program').catch(() => null),
  hear: hearAgents,
}
export const crate = { ...asked, grants: new Grants(asked) }
export type Crate = typeof crate
export const reach: { crate: Crate | null } = { crate: isDesktop ? crate : null }
