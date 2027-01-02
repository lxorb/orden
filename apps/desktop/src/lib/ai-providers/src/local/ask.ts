import { unawaited } from '@orden/contracts'
import { invoke, isDesktop, quietly } from '../../../platform/src/api'
import type { Ask } from '../complete'
import { KINDS, type LocalKind } from '../kinds'
import { cutShort } from '../providers'
import { unbroken } from '../read'
import { ai } from '../store.svelte'
import { usage } from '../usage.svelte'
import { nameIn } from '../vault/shelf'
import type { Heard } from './heard'
import { PROGRAMS } from './programs'
import { promptFor } from './prompt'
import { type Heard as Said, openSession, started } from './session'
import { plans } from './status.svelte'
import { type Ending, troubleOf } from './trouble'

type LocalAsk = Ask & { provider: { kind: LocalKind }; signal: AbortSignal }
interface Asking {
  stop(): Promise<unknown>
  close(): Promise<unknown>
}
const stopped = () => new DOMException('The question was stopped.', 'AbortError')
function goesOn(signal: AbortSignal): void {
  if (signal.aborted) throw stopped()
}
async function asked(ask: LocalAsk, kind: LocalKind, login: string, hear: (said: Said) => void): Promise<Asking> {
  const prompt = unbroken(promptFor(ask.messages))
  const model = ask.model.trim() || null
  if (kind === 'claude-code') {
    const id = await started(kind, hear, (id, output) =>
      invoke('ai_cli_ask', { id, tool: kind, model, home: nameIn(login), prompt, output }),
    )
    return { stop: () => invoke('ai_cli_stop', { id }), close: () => Promise.resolve() }
  }
  const { id, name } = ask.provider
  const session = await openSession({ tool: kind, login, agent: { id, name }, mode: null, model, effort: null }, hear)
  const close = () => session.close()
  try {
    goesOn(ask.signal)
    await session.say({ kind: 'turn', text: prompt, images: [] })
  } catch (error) {
    unawaited(close())
    throw error
  }
  return { stop: () => session.say({ kind: 'interrupt' }), close }
}
export async function askLocal(ask: LocalAsk): Promise<string> {
  const { signal } = ask
  const { kind } = ask.provider
  if (!isDesktop) throw new Error('Only in the desktop app.')
  const login = await ai.login(ask.provider.id)
  goesOn(ask.signal)
  const read = PROGRAMS[kind].reader()
  const heard: Heard = {}
  let answer = ''
  let done: (end: Ending) => void = () => undefined
  const ended = new Promise<Ending>((resolve) => (done = resolve))
  const line = ({ text = '', ...rest }: Heard) => {
    const { ended } = rest
    Object.assign(heard, rest)
    if (rest.limit) usage.stale(login)
    if (rest.spent) ask.spent?.(rest.spent)
    if (text) {
      if (!answer) ask.named?.(heard.model ?? (ask.model || KINDS[kind].name))
      answer += text
      ask.stream?.(text)
    }
    if (ended) done({ code: ended === 'error' ? 1 : 0, timedOut: false, stopped: ended === 'stopped', err: '' })
  }
  const asking = await asked(ask, kind, login, (said) => {
    if (said.kind === 'end') done(said.end)
    else if (said.kind === 'line') line(read(said.line))
    else if (said.error) line({ trouble: said.error, ended: 'error' })
  })
  const stop = () => void asking.stop().catch(quietly)
  signal.addEventListener('abort', stop, { once: true })
  try {
    if (signal.aborted) stop()
    const end = await ended
    if (heard.total) ask.spent?.(heard.total)
    if (end.stopped || signal.aborted) throw stopped()
    if (heard.signedOut) plans.signedOut(login)
    const trouble = troubleOf(kind, heard, end, !!answer) ?? (heard.ended === 'end' ? null : cutShort(''))
    if (trouble) throw new Error(trouble)
    return answer
  } finally {
    signal.removeEventListener('abort', stop)
    unawaited(asking.close())
  }
}
