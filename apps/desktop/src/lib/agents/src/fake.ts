import { isRecord } from '../../platform/src/api'
import type {
  AgentEvent,
  AgentQuestion,
  AgentTab,
  Approval,
  Category,
  Grant,
  Minted,
  Overview,
  Picture,
  Scope,
} from '../../agent-protocol/src/api'
import { type Crate, reach } from './crate'
import { Grants } from './grants.svelte'

const THIRD_PARTY: readonly Scope[] = [
  'notes.read',
  'notes.write',
  'tree',
  'workspace',
  'workspace.focus',
  'browser',
  'browser.network',
]
const OWN: readonly Scope[] = [
  ...THIRD_PARTY,
  'context',
  'chats.read',
  'chats.write',
  'browser.reader',
  'terminal',
  'files',
  'processes',
  'network',
  'clipboard',
  'ask',
  'editor',
  'time',
  'agents',
]
const ownGrant = (id: string, client: string, created: number): Grant => ({
  id,
  name: client,
  client,
  scopes: [...OWN],
  spaces: 'all',
  sites: {},
  scripts: [],
  mode: 'unsupervised',
  asks: {},
  always: {},
  programs: [],
  limits: { tabs: 4, calls: 600, navigations: 60, memory: 0 },
  created,
})
export const thirdPartyGrant = (id: string, client: string, created: number): Grant => ({
  ...ownGrant(id, client, created),
  scopes: [...THIRD_PARTY],
  mode: 'confirm',
})
const idOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10)
const copy = <T>(value: T): T => structuredClone(value)
export class FakeCrate implements Crate {
  readonly overview: Overview = {
    agents: [],
    tabs: [],
    approvals: [],
    questions: [],
    stopped: false,
    halted: [],
    connected: [],
  }
  readonly grants = new Grants({ read: () => this.read(), write: (was, now) => this.write(was, now) })
  readonly asked: { command: string; args: unknown[] }[] = []
  readonly logs = new Map<string, unknown[]>()
  writes = 0
  peeks = 0
  failing: Error | null = null
  stopKey: string | null = null
  holding = true
  private readonly hearing = new Set<(event: AgentEvent) => void>()
  private next = 1
  get agents(): Grant[] {
    return this.overview.agents
  }
  get lines(): unknown[] {
    return this.logged(Date.now())
  }
  private logged(at: number): unknown[] {
    const lines = this.logs.get(dayOf(at)) ?? []
    this.logs.set(dayOf(at), lines)
    return lines
  }
  private note(command: string, ...args: unknown[]): void {
    this.asked.push({ command, args })
  }
  private fail(): void {
    const failing = this.failing
    this.failing = null
    if (failing) throw failing
  }
  hear(on: (event: AgentEvent) => void): Promise<() => void> {
    this.hearing.add(on)
    return Promise.resolve(() => this.hearing.delete(on))
  }
  emit(event: AgentEvent): void {
    for (const on of this.hearing) on(event)
  }
  async read(): Promise<Grant[]> {
    await Promise.resolve()
    this.fail()
    return copy(this.agents)
  }
  async write(was: Grant, now: Grant | null): Promise<Grant[]> {
    await Promise.resolve()
    this.fail()
    this.overview.agents = this.agents.flatMap((kept) => {
      if (kept.id !== was.id) return [kept]
      if (JSON.stringify(kept) !== JSON.stringify(was)) throw new Error('this agent was changed in the meantime')
      return now ? [{ ...copy(now), client: kept.client, created: kept.created }] : []
    })
    this.writes += 1
    return copy(this.agents)
  }
  async mint(name: string): Promise<Minted> {
    await Promise.resolve()
    this.fail()
    const grant = thirdPartyGrant(idOf(name), name, Date.now())
    this.agents.push(grant)
    return { grant: copy(grant), token: 'f3a1'.repeat(16) }
  }
  days(): Promise<string[]> {
    return Promise.resolve([...this.logs.keys()].sort().reverse())
  }
  day(day: string): Promise<unknown[]> {
    return Promise.resolve(copy(this.logs.get(day) ?? []))
  }
  clear(agent: string): Promise<void> {
    for (const [day, lines] of this.logs) {
      this.logs.set(
        day,
        lines.filter((line) => !isRecord(line) || line.agent !== agent),
      )
    }
    return Promise.resolve()
  }
  program(): Promise<string | null> {
    return Promise.resolve('C:\\Orden\\orden.exe')
  }
  state(): Promise<Overview> {
    return Promise.resolve(copy(this.overview))
  }
  stop(agent?: string): Promise<boolean> {
    this.note('stop', agent)
    if (agent !== undefined) {
      this.overview.halted.push(agent)
      this.emit({ kind: 'paused', agent })
      return Promise.resolve(false)
    }
    const closed = this.overview.stopped
    this.overview.stopped = true
    this.emit({ kind: 'stopped', closed })
    return Promise.resolve(closed)
  }
  resume(agent?: string): Promise<void> {
    this.note('resume', agent)
    if (agent === undefined) this.overview.stopped = false
    this.overview.halted = this.overview.halted.filter((one) => agent !== undefined && one !== agent)
    this.emit({ kind: 'resumed', agent: agent ?? '' })
    return Promise.resolve()
  }
  answer(id: string, allow: boolean, always: boolean): Promise<Approval> {
    this.note('answer', id, allow, always)
    const asked = this.overview.approvals.find((one) => one.id === id)
    if (!asked) return Promise.reject(new Error('there is no such question'))
    const yes = asked.category === 'takeover' ? 'done' : 'allowed'
    const approval: Approval = { ...asked, answer: allow ? yes : 'denied' }
    this.overview.approvals = this.overview.approvals.filter((one) => one !== asked)
    this.answered(approval, 'main', true)
    return Promise.resolve(approval)
  }
  question(asked: Omit<AgentQuestion, 'id'>): AgentQuestion {
    const question = { ...asked, id: `ask_${String(this.next++)}` }
    this.overview.questions.push(question)
    this.emit({ kind: 'questioned', question })
    return question
  }
  reply(id: string, answer: string | null): Promise<boolean> {
    this.note('reply', id, answer)
    const open = this.overview.questions.filter((one) => one.id !== id)
    if (open.length === this.overview.questions.length) return Promise.resolve(false)
    this.overview.questions = open
    this.emit({ kind: 'settled', id })
    return Promise.resolve(true)
  }
  log(day: string, from: number) {
    this.note('log', day, from)
    const lines = this.logs.get(day) ?? []
    const fresh = from > lines.length
    return Promise.resolve({ lines: lines.slice(fresh ? 0 : from), to: lines.length, fresh })
  }
  adopt(agentTab: string, tab: string): Promise<void> {
    this.note('adopt', agentTab, tab)
    const agent = this.overview.tabs.find(([, one]) => one.id === agentTab)?.[0] ?? ''
    this.overview.tabs = this.overview.tabs.filter(([, one]) => one.id !== agentTab)
    this.emit({ kind: 'closed', agent, id: agentTab })
    return Promise.resolve()
  }
  peek(tab: string): Promise<Picture> {
    this.note('peek', tab)
    const held = this.overview.tabs.find(([, one]) => one.id === tab)?.[1]
    if (!held) return Promise.reject(new Error('there is no such agent tab'))
    this.peeks += 1
    return Promise.resolve({ png: btoa(`${held.url}#${String(this.peeks)}`), width: 1280, height: 800 })
  }
  shell(key: string | null): Promise<void> {
    this.stopKey = key
    return Promise.resolve()
  }
  holds(): Promise<boolean> {
    return Promise.resolve(this.holding)
  }
  hide(): Promise<boolean> {
    return Promise.resolve(this.holding && this.overview.connected.length > 0)
  }
  connect(name: string, created = 0): Grant {
    const id = idOf(name)
    const grant = this.agents.find((one) => one.id === id) ?? ownGrant(id, name, created)
    if (!this.agents.includes(grant)) this.agents.push(grant)
    if (!this.overview.connected.includes(id)) this.overview.connected.push(id)
    this.emit({ kind: 'connected', agents: [...this.overview.connected] })
    return grant
  }
  called(agent: string, verb: string, at: number, args: Record<string, unknown> = {}, tab?: string): void {
    this.logged(at).push({ at, agent, verb, tab, args, status: 'ok', ms: 12 })
  }
  act(agent: string, tab: string, verb: string): void {
    this.called(agent, verb, Date.now(), {}, tab)
    this.emit({ kind: 'acting', agent, tab, verb })
  }
  open(agent: string, url: string, title = ''): AgentTab {
    const tab: AgentTab = { id: `a${String(this.next++)}`, url, title, loading: false, store: 'reader', parked: false }
    this.overview.tabs.push([agent, tab])
    this.emit({ kind: 'tab', agent, id: tab.id, url, title })
    return tab
  }
  private approval(agent: string, category: Category, summary: string, more: Partial<Approval>): Approval {
    const name = this.agents.find((one) => one.id === agent)?.name ?? agent
    const id = `q${String(this.next++)}`
    return { id, agent, name, category, summary, asked: Date.now(), answer: 'pending', ...more }
  }
  ask(agent: string, category: Category, summary: string, more: Partial<Approval> = {}): Approval {
    const approval = this.approval(agent, category, summary, more)
    this.overview.approvals.push(approval)
    this.emit({ kind: 'asked', approval })
    return approval
  }
  answered(approval: Approval, window: string, front: boolean): void {
    this.emit({ kind: 'answered', approval })
    const { answer, category, tab } = approval
    if (answer === 'allowed' && category === 'showing' && tab) this.emit({ kind: 'show', window, tab, front })
  }
  granted(agent: string, category: Category, summary: string, tab: string, window = 'main'): void {
    this.answered(this.approval(agent, category, summary, { tab, answer: 'allowed' }), window, false)
  }
}
export function standIn(): FakeCrate {
  const fake = new FakeCrate()
  reach.crate = fake
  return fake
}
