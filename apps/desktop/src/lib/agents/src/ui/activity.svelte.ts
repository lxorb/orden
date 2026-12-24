import { accentFor, theme } from '../../../theme/src/api'
import type { TabAct } from '../../../workspace/src/api'
import { workspace } from '../../../workspace/src/api'
import type { AgentEvent, Approval } from '../../../agent-protocol/src/api'
import { agentDocs, touchedBy } from '../../../agent-docs/src/api'
import type { Crate } from '../crate'
import { keepInNote } from './keep'
import { type Call, callsOf, sessionMarkdown, today } from './session'
import { heard, isStopped, nothing, overviewed, type Seen, wrote } from './seen'

export const MOST_LOG_LINES = 5_000
export class Activity {
  seen = $state<Seen>(nothing())
  now = $state(Date.now())
  lines = $state.raw<readonly unknown[]>([])
  holds = $state(false)
  constructor(readonly crate: Crate) {}
  private meanwhile: AgentEvent[] | null = null
  async load(): Promise<void> {
    this.meanwhile = []
    try {
      const [overview, holds] = await Promise.all([this.crate.state(), this.crate.holds(), this.crate.grants.read()])
      overviewed(this.seen, overview, Date.now())
      for (const event of this.meanwhile) heard(this.seen, event, Date.now())
      this.holds = holds
      this.now = Date.now()
    } finally {
      this.meanwhile = null
    }
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never drawn
  private answering = new Set<string>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never drawn
  private shown = new Set<string>()
  hear(event: AgentEvent): void {
    this.now = Date.now()
    this.meanwhile?.push(event)
    heard(this.seen, event, this.now)
    if (event.kind === 'answered') {
      const { id, answer, category, tab } = event.approval
      const here = this.answering.delete(id)
      if (answer === 'allowed' && category === 'showing' && tab && (here || this.holds)) void this.show(tab, here)
    }
    const { grants } = this.crate
    if (event.kind === 'connected' && event.agents.some((one) => grants.named(one) === undefined)) {
      void grants.read().catch(() => undefined)
    }
  }
  wrote(agent: string, tabs: readonly string[]): void {
    this.now = Date.now()
    wrote(this.seen, agent, tabs, this.now)
  }
  private read = { day: '', to: 0 }
  private logging: Promise<void> = Promise.resolve()
  readLog(): Promise<void> {
    this.logging = this.logging.catch(() => undefined).then(() => this.readMore())
    return this.logging
  }
  private async readMore(): Promise<void> {
    const day = today()
    const same = day === this.read.day
    const { lines, to, fresh } = await this.crate.log(day, same ? this.read.to : 0)
    if (!same || fresh) this.lines = lines.slice(-MOST_LOG_LINES)
    else if (lines.length) this.lines = this.lines.concat(lines).slice(-MOST_LOG_LINES)
    this.read = { day, to }
  }
  nameOf(agent: string): string {
    return this.crate.grants.named(agent) ?? agent
  }
  colourOf(agent: string): string {
    return accentFor(this.nameOf(agent), theme.current)
  }
  get listed(): string[] {
    const { connected, approvals, tabs } = this.seen
    const ids = [...connected, ...approvals.map((one) => one.agent), ...Object.values(tabs).map((one) => one.agent)]
    return ids.filter((one, at) => one !== '' && ids.indexOf(one) === at)
  }
  callsOf(agent: string): Call[] {
    return callsOf(this.lines, agent)
  }
  stopped(agent: string): boolean {
    return isStopped(this.seen, agent)
  }
  get questions(): Approval[] {
    return this.seen.approvals.filter((one) => one.category !== 'pairing')
  }
  async act(tab: string, what: TabAct): Promise<void> {
    const agent = this.seen.acting[tab]?.agent
    if (agent === undefined) return
    if (what === 'stop') await this.crate.stop(agent)
    else if (agent in this.seen.halted) await this.crate.resume(agent)
    else if (this.seen.stopped !== null) await this.crate.resume()
  }
  async answer(approval: Approval, allow: boolean, always = false): Promise<void> {
    this.answering.add(approval.id)
    await this.crate.answer(approval.id, allow, always)
  }
  async show(agentTab: string, front = true): Promise<void> {
    const held = this.seen.tabs[agentTab]
    if (!held || this.shown.has(agentTab)) return
    this.shown.add(agentTab)
    try {
      const id = workspace.openPage(held.url, front ? 'front' : 'behind', workspace.activeTabId ?? undefined)
      if (id === null) return
      const touch = this.seen.acting[agentTab]
      if (touch) this.seen.acting[id] = touch
      await this.crate.adopt(agentTab, id)
    } finally {
      this.shown.delete(agentTab)
    }
  }
  async addToNote(agent: string): Promise<void> {
    await this.readLog()
    await keepInNote(await sessionMarkdown(this.nameOf(agent), this.callsOf(agent)))
  }
  undoable(agent: string): string | null {
    const path = workspace.active?.path ?? null
    return touchedBy(path).some((one) => one.id === agent) ? path : null
  }
  async undo(agent: string): Promise<void> {
    const path = this.undoable(agent)
    if (path === null) return
    const { undoSomeIn } = await agentDocs()
    await undoSomeIn({ id: agent, name: this.nameOf(agent) }, path, null)
  }
}
