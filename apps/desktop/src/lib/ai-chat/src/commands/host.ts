import { ai, complete, type Message, type NoticeCode, type Thread } from '../../../ai-providers/src/api'
import type { Ended, Once, Panel } from './types'

export interface Host {
  panel: Panel
  turn(thread: Thread, text: string, once?: Once): Promise<Ended>
  adopt(thread: Thread): void
  touched(thread: Thread): void
  line(thread: Thread, text: string, code?: NoticeCode, threads?: readonly string[]): void
  ask(thread: Thread, messages: readonly Message[], signal?: AbortSignal): Promise<string>
}
export function hostOf(panel: Panel): Host {
  return {
    panel,
    turn: (thread, text, once) => panel.turn(thread, text, once),
    adopt: (thread) => panel.adopt(thread),
    touched: (thread) => panel.touched(thread),
    line(thread, text, code = 'command', threads = []) {
      thread.turns.push({
        id: crypto.randomUUID(),
        role: 'model',
        at: Date.now(),
        parts: [{ kind: 'notice', code, text, ...(threads.length ? { threads: [...threads] } : {}) }],
      })
      thread.updated = Date.now()
      panel.answered(thread)
      panel.touched(thread)
    },
    async ask(thread, messages, signal) {
      const provider = ai.provider(thread.provider)
      if (!provider) throw new Error('Add an AI provider in Settings first.')
      return await complete({ provider, model: thread.model, messages, ...(signal ? { signal } : {}) })
    },
  }
}
export function sendHere({ panel }: Host, thread: Thread | null, text: string, once?: Once): void {
  if (once) void panel.turn(thread ?? panel.ensure(), text, once)
  else panel.send(text)
}
export function waitFor(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done)
  })
}
