import { SvelteMap } from 'svelte/reactivity'
import { message } from '../../../ui-kit/src/api'
import type { AgentEvent, Grant, Minted } from '../../../agent-protocol/src/api'
import type { AgentsCrate } from './crate'
import { type Edit, Grants } from './grants.svelte'
import { type Call, readCall } from '../ui/session'
import { lastActive } from './sessions'

export class AgentsPane {
  ready = $state(false)
  error = $state<string | null>(null)
  program = $state<string | null>(null)
  calls = $state.raw<Call[]>([])
  readonly last = new SvelteMap<string, number>()
  earlier = $state(false)
  minted = $state.raw<Minted | null>(null)
  private unread: string[] = []
  private hearing: Promise<() => void> | null = null
  constructor(
    private readonly crate: AgentsCrate,
    private readonly kept = new Grants(crate),
  ) {}
  get grants(): readonly Grant[] {
    return this.kept.all
  }
  open(): Promise<void> {
    return this.trying(async () => {
      this.hearing = this.crate.hear((heard) => this.heard(heard))
      await this.hearing
      const [days, program] = await Promise.all([this.crate.days(), this.crate.program(), this.kept.read()])
      this.program = program
      this.unread = days
      this.earlier = days.length > 0
      this.ready = true
      while (this.earlier && this.grants.some((one) => !this.last.has(one.id))) await this.readEarlier()
    })
  }
  close(): void {
    void this.hearing?.then(
      (stop) => stop(),
      () => undefined,
    )
  }
  private async trying(work: () => Promise<void>): Promise<void> {
    try {
      await work()
    } catch (error) {
      this.error = message(error, 'that did not work')
    }
  }
  private asked(work: () => Promise<void>): Promise<void> {
    this.error = null
    return this.trying(work)
  }
  async readEarlier(): Promise<void> {
    const day = this.unread.shift()
    this.earlier = this.unread.length > 0
    if (day === undefined) return
    await this.trying(async () => {
      const read = (await this.crate.day(day)).flatMap((one, seq) => readCall(one, seq) ?? [])
      this.calls = [...read, ...this.calls]
      for (const [agent, at] of lastActive(read)) {
        if (at > (this.last.get(agent) ?? 0)) this.last.set(agent, at)
      }
    })
  }
  private heard(heard: AgentEvent): void {
    if (heard.kind === 'acting') this.last.set(heard.agent, Date.now())
    if (heard.kind === 'answered') void this.trying(() => this.kept.read())
  }
  remove(id: string): Promise<void> {
    return this.change(id, () => null)
  }
  change(id: string, edit: Edit): Promise<void> {
    return this.asked(() => this.kept.change(id, edit))
  }
  mint(name: string): Promise<void> {
    return this.asked(async () => {
      this.minted = await this.crate.mint(name)
      await this.kept.read()
    })
  }
  clearLog(id: string): Promise<void> {
    return this.asked(async () => {
      await this.crate.clear(id)
      this.calls = this.calls.filter((one) => one.agent !== id)
      this.last.delete(id)
    })
  }
}
