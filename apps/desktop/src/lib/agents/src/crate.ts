import { invoke, isDesktop, quietly } from '../../platform/src/api'
import type { Approval, Grant, Minted, Overview, Picture } from '../../agent-protocol/src/api'
import { hearAgents } from '../../automation/src/api'
import { Grants } from './grants.svelte'

const only = (agent: string | undefined) => (agent === undefined ? {} : { agent })
const asked = {
  read: (): Promise<Grant[]> => invoke('agents_read'),
  write: (was: Grant, now: Grant | null): Promise<Grant[]> => invoke('agents_write', { was, now }),
  mint: (name: string): Promise<Minted> => invoke('agents_mint', { name }),
  state: (): Promise<Overview> => invoke('agents_state'),
  stop: (agent?: string) => invoke('agents_stop', only(agent)),
  resume: (agent?: string): Promise<void> => invoke('agents_resume', only(agent)),
  answer: (id: string, allow: boolean, always: boolean): Promise<Approval> =>
    invoke('agents_answer', { id, allow, always: always ? 'site' : null }),
  reply: (id: string, answer: string | null) => invoke('agents_reply', { id, answer }),
  days: () => invoke('agents_log_days'),
  day: (day: string) => invoke('agents_log', { day }),
  log: (day: string, from: number) => invoke('agents_log_after', { day, from }),
  clear: (agent: string): Promise<void> => invoke('agents_log_clear', { agent }),
  adopt: (agentTab: string, tab: string): Promise<void> => invoke('agents_adopt', { agentTab, tab }),
  peek: (tab: string): Promise<Picture> => invoke('agents_peek', { tab }),
  shell: (key: string | null): Promise<void> => invoke('agents_shell', { key }),
  holds: () => invoke('agents_hold', { hide: false }),
  hide: () => invoke('agents_hold', { hide: true }),
  program: async () => (await invoke('mcp_program').catch(quietly)) ?? null,
  hear: hearAgents,
}
export const crate = { ...asked, grants: new Grants(asked) }
export type Crate = typeof crate
export const reach: { crate: Crate | null } = { crate: isDesktop ? crate : null }
