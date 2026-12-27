import { quietly } from '../../../platform/src/api'
import { mount, unmount, untrack } from 'svelte'
import { notify, takeBack } from '../../../notify/src/api'
import { agentMarks } from '../../../workspace/src/api'
import { portOf } from '@orden/contracts'
import { shortcuts } from '../../../shortcuts/src/api'
import { accelerator } from '../../../ui-controls/src/api'
import { Activity } from './activity.svelte'
import { asking } from './asking.svelte'
import { nextLapse, wornAt } from './marks'
import PairingBubble from './PairingBubble.svelte'
import type { AgentEvent } from '../../../agent-protocol/src/api'
import { crate, type Crate } from '../crate'

const PAST = 20
let running: Activity | null = null
let unfollow: (() => void) | null = null
export function started(source: Crate = crate): Activity {
  if (running) return running
  const activity = new Activity(source)
  running = activity
  agentMarks.heard = true
  agentMarks.act = (tab, what) => void activity.act(tab, what)
  agentMarks.hide = () =>
    source.hide().catch((error: unknown) => {
      quietly(error)
      return false
    })
  unfollow = $effect.root(() => {
    $effect(() => {
      const worn = wornAt(activity.seen, activity.now, (agent) => activity.colourOf(agent))
      untrack(() => {
        if (JSON.stringify(worn) === JSON.stringify(agentMarks.on)) return
        const lending = portOf('web.lending')
        for (const tab of Object.keys(agentMarks.on)) {
          if (!(tab in worn) && lending.ok) lending.value.unlend(tab)
        }
        agentMarks.on = worn
      })
    })
    $effect(() => {
      const now = activity.now
      const next = nextLapse(activity.seen, now)
      if (next === null) return
      const timer = setTimeout(() => (activity.now = Date.now()), next - now + PAST)
      return () => clearTimeout(timer)
    })
    $effect(() => {
      agentMarks.waiting = activity.questions.length
      agentMarks.takeovers = Object.fromEntries(
        activity.seen.approvals.flatMap((one) =>
          one.category === 'takeover' && one.tab !== undefined
            ? [[one.tab, { id: one.id, reason: one.summary }] as const]
            : [],
        ),
      )
    })
    const connected = $derived(activity.seen.connected.length > 0)
    const key = $derived(connected ? shortcuts.keyFor('agents.stop') : null)
    $effect(() => {
      agentMarks.holding = connected && activity.holds
    })
    $effect(() => {
      const system = key === null ? null : accelerator(key, shortcuts.platform)
      untrack(() => void source.shell(system).catch(quietly))
    })
    $effect(() => {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- handed on at once, never drawn
      const here = new Set(activity.seen.connected.filter((one) => !activity.stopped(one)))
      untrack(() => {
        asking.keepOnly(here)
        const marks = portOf('agents.marks')
        if (marks.ok) marks.value.keepMarksOf(here)
      })
    })
    $effect(() => {
      const halted = asking.waiting.filter((one) => activity.stopped(one.agent))
      untrack(() => {
        for (const one of halted) asking.answer(one.id, null)
      })
    })
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never drawn
    const told = new Set<string>()
    const waits = (id: string) => activity.questions.some((one) => one.id === id)
    $effect(() => {
      const [now, known] = [activity.questions, activity.known]
      untrack(() => {
        for (const one of now) {
          if (told.has(one.id)) continue
          told.add(one.id)
          const lead = { to: 'agent', agent: one.agent, approval: one.id } as const
          notify(activity.nameOf(one.agent), one.summary, `agent-question-${one.id}`, lead)
        }
        if (known) void takeBack((lead) => lead.to === 'agent' && !!lead.approval && !waits(lead.approval))
      })
    })
    const pairing = $derived(activity.seen.approvals.some((one) => one.category === 'pairing'))
    $effect(() => {
      if (!pairing) return
      const bubble = untrack(() => mount(PairingBubble, { target: document.body, props: { activity } }))
      return () => void unmount(bubble, { outro: true })
    })
  })
  void activity.load().catch(quietly)
  return activity
}
export function ended(): void {
  unfollow?.()
  unfollow = null
  running = null
  Object.assign(agentMarks, { on: {}, heard: false, waiting: 0, takeovers: {}, holding: false, act: null, hide: null })
}
export function start(source: Crate = crate): (event: AgentEvent) => void {
  const activity = started(source)
  return (event) => activity.hear(event)
}
export function stopAgents(): void {
  void running?.crate.stop().catch(quietly)
}
export function wrote(agent: string, tabs: readonly string[]): void {
  started().wrote(agent, tabs)
}
