import { invoke } from '../../../platform/src/api'
import { keepThread, newThread } from '../chat/threads'
import { atMost } from '../chat/stopping'
import { textOf, untrusted } from '../chat/transcript'
import type { Turn } from '../chat/turn'
import { turns } from '../chat/turns.svelte'
import type { Effort, Mode, Thread } from '../../../ai-providers/src/api'
import { keptUnder } from '../chat/reach'
import { tasks } from '../commands/tasks.svelte'
import type { Ended } from '../commands/types'
import { refused } from '../store/ended'
import { type Offered, routed } from './route'

export const DEPTH = 2
export const PER_ROOT = 4
export const MINUTES = 15
export interface Helper {
  id: string
  parent: string | null
  root: string
  depth: number
  provider: string
  model: string
  description: string
  ended: Ended | null
}
interface Asked {
  parent: Thread | null
  asking?: string
  turn?: Turn
  space: string
  prompt: string
  description: string
  model: string
  effort?: Effort
  mode: Mode
  without?: readonly string[]
  only?: readonly string[]
  instructions?: string
}
interface Roads {
  offered(): Promise<Offered[]>
  run(thread: Thread, text: string): Promise<Ended>
}
export function stateOf({ ended }: Pick<Helper, 'ended'>): 'running' | 'done' | 'failed' | 'stopped' {
  if (!ended) return 'running'
  return ended.stop === 'stopped' ? 'stopped' : ended.stop === 'error' ? 'failed' : 'done'
}
export function answerFor({ ended, description }: Pick<Helper, 'ended' | 'description'>): string {
  const answer = textOf(ended?.turn?.parts).trim()
  return ended?.outside && answer ? untrusted(`helper ${description}`, answer) : answer
}
type Helped = Thread & { helpers?: string[] }
class Helpers {
  all = $state.raw<Helper[]>([])
  private under = new Map<string, { parent: string; above: Helped | null }>()
  private ends = new Map<string, Promise<void>>()
  released: (thread: Thread) => void = () => undefined
  get(id: string): Helper | null {
    return this.all.find((one) => one.id === id) ?? null
  }
  depthOf(thread: string): number {
    return this.get(thread)?.depth ?? 0
  }
  rootOf(thread: string): string {
    return this.get(thread)?.root ?? thread
  }
  async start(asked: Asked, roads: Roads): Promise<Helper | { refused: string }> {
    const parent = asked.parent
    const from = parent?.id ?? asked.asking ?? null
    const depth = from ? this.depthOf(from) + 1 : 1
    if (depth > DEPTH) {
      return { refused: `a helper ${DEPTH} deep may not start another; do the work yourself` }
    }
    const { turn = turns.of(from ?? '').turn } = asked
    const offered = await roads.offered()
    if (from && 'run' in turn && !turns.isUp(from, turn.run)) return { refused: 'the chat was stopped' }
    const root = from ? this.rootOf(from) : null
    const running = this.all.filter((one) => !one.ended && (root === null ? one.parent === null : one.root === root))
    if (running.length >= PER_ROOT) {
      return {
        refused: `${PER_ROOT} helpers are already running; wait for one with agent_result`,
      }
    }
    const parentProvider = parent
      ? (offered.find((one) => one.provider.id === parent.provider)?.provider ?? null)
      : null
    const route = routed(asked.model, offered, parentProvider)
    if ('refused' in route) return route
    const thread = newThread(asked.space, route.provider.id, route.model, asked.effort ?? 'auto', asked.mode)
    keptUnder(asked, thread)
    const named = [asked.description, asked.prompt.split('\n')[0]?.slice(0, 60)].find(Boolean)
    thread.title = `↳ ${named ?? ''}`
    if (from) thread.parent = from
    const helper: Helper = {
      id: thread.id,
      parent: from,
      root: root ?? thread.id,
      depth,
      provider: route.provider.id,
      model: route.model,
      description: asked.description,
      ended: null,
    }
    this.all = [...this.all, helper]
    if (parent) this.startedUnder(parent, thread)
    else if (from) this.under.set(thread.id, { parent: from, above: null })
    const late = setTimeout(() => this.stop(helper.id), MINUTES * 60_000)
    const text = asked.instructions ? `${asked.instructions}\n\n${asked.prompt}` : asked.prompt
    const end = async () => {
      const ended = await roads.run(thread, text).catch(refused)
      clearTimeout(late)
      this.all = this.all.map((one) => (one.id === helper.id ? { ...one, ended } : one))
      this.stopUnder(helper.id)
      this.endedUnder(thread)
    }
    this.ends.set(helper.id, end())
    return helper
  }
  async wait(id: string, ms: number, until?: AbortSignal): Promise<Helper | null> {
    const end = this.ends.get(id)
    if (end) await atMost(ms, end, undefined, until)
    return this.get(id)
  }
  startedUnder(parent: Thread, child: Thread): void {
    keptUnder(parent, child)
    this.under.set(child.id, { parent: parent.id, above: parent })
    for (let above: Helped | null | undefined = parent; above; above = this.under.get(above.id)?.above) {
      if (above.helpers?.includes(child.id)) continue
      above.helpers = [...(above.helpers ?? []), child.id]
      void keepThread(above).catch(() => undefined)
    }
  }
  endedUnder(child: Thread): void {
    this.under.delete(child.id)
    this.released(child)
  }
  forget(id: string): void {
    this.under.delete(id)
    for (const [child, one] of [...this.under]) if (one.parent === id) this.forget(child)
  }
  stop(id: string): void {
    turns.step(id, { type: 'stop' })
    void invoke('agents_stop', { thread: id }).catch(() => undefined)
    this.stopUnder(id)
  }
  stopUnder(thread: string): void {
    tasks.stop(thread)
    for (const [child, one] of [...this.under]) if (one.parent === thread) this.stop(child)
  }
}
export const helpers = new Helpers()
