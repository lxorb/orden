import { door } from '@orden/markdown/door'
import { isDesktop } from '../../platform/src/api'
import { AGENT_EVENT, type AgentEvent } from '../../agent-protocol/src/api'

const heard = new EventTarget()
interface Verdict {
  said: Promise<boolean>
  say: (allowed: boolean) => void
}
const verdicts = new Map<string, Verdict>()
function verdictOf(id: string): Verdict {
  let one = verdicts.get(id)
  if (!one) {
    let say: Verdict['say'] = () => undefined
    const said = new Promise<boolean>((resolve) => (say = resolve))
    one = { said, say }
    verdicts.set(id, one)
  }
  return one
}
const listening = door(async () => {
  const { listen } = await import('@tauri-apps/api/event')
  return listen<AgentEvent>(AGENT_EVENT, ({ payload }) => {
    if (payload.kind === 'answered') {
      const { id, answer } = payload.approval
      verdictOf(id).say(answer === 'allowed' || answer === 'done')
    }
    heard.dispatchEvent(new CustomEvent('agent', { detail: payload }))
  })
})
export async function hearAgents(on: (event: AgentEvent) => void): Promise<() => void> {
  if (isDesktop) await listening()
  const told = (event: Event) => on((event as CustomEvent<AgentEvent>).detail)
  heard.addEventListener('agent', told)
  return () => heard.removeEventListener('agent', told)
}
export async function verdictOn(id: string): Promise<boolean> {
  if (isDesktop) await listening()
  return verdictOf(id).said
}
