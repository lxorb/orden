import { invoke } from '../../../platform/src/api'
import type { Approval, Overview, Picture } from '../../../agent-protocol/src/api'
import { grants } from '../settings/crate'
import type { Grants } from '../settings/grants.svelte'

export interface LogRead {
  lines: unknown[]
  to: number
  fresh: boolean
}
export interface Source {
  readonly grants: Grants
  state(): Promise<Overview>
  stop(agent?: string): Promise<boolean>
  resume(agent?: string): Promise<void>
  answer(id: string, allow: boolean, always: boolean): Promise<Approval>
  log(day: string, from: number): Promise<LogRead>
  adopt(agentTab: string, tab: string): Promise<void>
  peek(tab: string): Promise<Picture>
  shell(key: string | null): Promise<void>
  holds(): Promise<boolean>
  hide(): Promise<boolean>
}
export const crate: Source = {
  grants,
  state: () => invoke<Overview>('agents_state'),
  stop: (agent) => invoke<boolean>('agents_stop', agent === undefined ? {} : { agent }),
  resume: (agent) => invoke('agents_resume', agent === undefined ? {} : { agent }),
  answer: (id, allow, always) => invoke<Approval>('agents_answer', { id, allow, always: always ? 'site' : null }),
  log: (day, from) => invoke<LogRead>('agents_log_after', { day, from }),
  adopt: (agentTab, tab) => invoke('agents_adopt', { agentTab, tab }),
  peek: (tab) => invoke<Picture>('agents_peek', { tab }),
  shell: (key) => invoke('agents_shell', { key }),
  holds: () => invoke<boolean>('agents_hold', { hide: false }),
  hide: () => invoke<boolean>('agents_hold', { hide: true }),
}
