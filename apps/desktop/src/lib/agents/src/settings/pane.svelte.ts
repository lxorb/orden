import { SvelteMap } from 'svelte/reactivity'
import { quietly } from '../../../platform/src/api'
import { message } from '../../../ui-kit/src/api'
import type { AgentEvent, Grant } from '../../../agent-protocol/src/api'
import type { Crate } from '../crate'
import type { Edit } from '../grants.svelte'
import { type Call, readCall } from '../ui/session'

export class AgentsPane {
  ready = $state(false)
  error = $state<string | null>(null)
  program = $state<string | null>(null)
  calls = $state.raw<Call[]>([])
  readonly last = new SvelteMap<string, number>()
  private unread = $state.raw<readonly string[]>([])
  private hearing: Promise<() => void> | null = null
  constructor(private readonly crate: Crate) {}
  get grants(): readonly Grant[] {
    return this.crate.grants.all
  }
  get earlier(): boolean {
    return this.unread.length > 0
  }
  async open(): Promise<void> {
    await this.trying(async () => {
      this.hearing = this.crate.hear((heard) => this.heard(heard))
      await this.hearing
      const [days, program] = await Promise.all([this.crate.days(), this.crate.program(), this.crate.grants.read()])
      this.program = program
      this.unread = days
      this.ready = true
      while (this.earlier && this.grants.some((one) => !this.last.has(one.id))) await this.readEarlier()
    })
  }
  close(): void {
    void this.hearing?.then((stop) => stop()).catch(quietly)
  }
  private async trying<T>(work: () => Promise<T>): Promise<T | null> {
    try {
      return await work()
    } catch (error) {
      this.error = message(error, 'that did not work')
      return null
    }
  }
  private asked<T>(work: () => Promise<T>): Promise<T | null> {
    this.error = null
    return this.trying(work)
  }
  async readEarlier(): Promise<void> {
    const [day, ...unread] = this.unread
    if (day === undefined) return
    this.unread = unread
    await this.trying(async () => {
      const read = (await this.crate.day(day)).flatMap((one, seq) => readCall(one, seq) ?? [])
      this.calls = [...read, ...this.calls]
      for (const { agent, at } of read) this.last.set(agent, Math.max(at, this.last.get(agent) ?? 0))
    })
  }
  private heard(heard: AgentEvent): void {
    if (heard.kind === 'acting') this.last.set(heard.agent, Date.now())
    if (heard.kind === 'answered') void this.trying(() => this.crate.grants.read())
  }
  async change(id: string, edit: Edit): Promise<void> {
    await this.asked(() => this.crate.grants.change(id, edit))
  }
  async mint(name: string): Promise<string | null> {
    const minted = await this.asked(() => this.crate.mint(name))
    if (minted) await this.trying(() => this.crate.grants.read())
    return minted?.token ?? null
  }
  async clearLog(id: string): Promise<void> {
    await this.asked(async () => {
      await this.crate.clear(id)
      this.calls = this.calls.filter((one) => one.agent !== id)
      this.last.delete(id)
    })
  }
}
