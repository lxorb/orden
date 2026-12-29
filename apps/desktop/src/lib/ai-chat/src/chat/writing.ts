import {
  type Draft,
  type EngineEvent,
  type Limit,
  type Part,
  type Provider,
  type Stop,
  type Thread,
  type Turn,
  type Usage,
  wasStopped,
  type Whole,
} from '../../../ai-providers/src/api'
import type { Answers } from './approvals'
import { answeredBy, errorText, modelTurn, youTurn } from './transcript'

type Tool = Extract<Part, { kind: 'tool' }>
export interface Setup {
  provider(id: string): Provider | null
  answers?: Answers
  instructions?(thread: Thread): Promise<string>
  whole?(thread: Thread): Promise<Whole | null>
  trusts?(folder: string): Promise<boolean>
  onWhole?(told: () => void): void
}
export interface Sent {
  thread: Thread
  message: Draft
  signal: AbortSignal
}
type On = (event: EngineEvent) => void
export interface End {
  stop: Stop
  text?: string
}
let leaving = false
if (typeof addEventListener === 'function') {
  for (const name of ['beforeunload', 'pagehide']) addEventListener(name, () => (leaving = true))
  for (const name of ['pageshow', 'pointerdown', 'keydown'])
    addEventListener(name, () => (leaving = false), { capture: true, passive: true })
}
export const standingFor = (setup: Setup, thread: Thread): Promise<string> =>
  setup.instructions?.(thread).catch(() => '') ?? Promise.resolve('')
export const goesOn = ({ state }: Tool): boolean => state === 'running'
function penFor({ thread, message }: Sent, on: On) {
  const turns: Turn[] = []
  let over = false
  let before: Turn[] | null = null
  let model = ''
  const tell = (event: EngineEvent, change?: () => void) => {
    if (over) return
    change?.()
    on(event)
  }
  const write = (turn: Turn, index: number, part: Part) => {
    tell({ type: 'part', turn: turn.id, index, part }, () => (turn.parts[index] = part))
  }
  const push = (turn: Turn): Turn => {
    tell({ type: 'turn', turn }, () => thread.turns.push(turn))
    return turn
  }
  const find = (is: (part: Tool, turn: Turn) => boolean) => {
    for (const turn of turns)
      for (const [index, part] of turn.parts.entries())
        if (part.kind === 'tool' && is(part, turn)) return { turn, index, part }
    return null
  }
  const pen = {
    get turn(): Turn {
      return turns.at(-1) ?? pen.begin()
    },
    begin(): Turn {
      const turn = modelTurn(thread)
      turns.push(turn)
      return push(turn)
    },
    open(more: Partial<Turn> = {}): void {
      before = [...thread.turns]
      if (!thread.title) thread.title = message.text.trim().split('\n')[0]?.slice(0, 80) ?? ''
      push(youTurn(thread, message, more))
    },
    steered: (text: string): Turn => push(youTurn(thread, { text, attachments: [] }, { steered: true })),
    switched(name: string, to: string): void {
      const last = answeredBy({ turns: before ?? [] })
      if (last?.provider && last.provider !== thread.provider)
        pen.say({ kind: 'notice', code: 'model', text: `Continued with ${name}: it reads the whole chat again` })
      else if (last && to && last.model !== thread.model) pen.say({ kind: 'notice', code: 'model', text: to })
    },
    put: write,
    say: (part: Part): void => pen.put(pen.turn, pen.turn.parts.length, part),
    find,
    named(name: string): void {
      if (model || !name) return
      model = name
      tell({ type: 'model', model })
    },
    limited: (limit: Limit): void => tell({ type: 'limit', limit }),
    used: (usage: Usage): void => tell({ type: 'usage', usage }, () => (thread.usage = usage)),
  }
  const close = ({ stop, text = '' }: End) => {
    if (!before && stop !== 'error') pen.open()
    if (before) {
      if (!turns.length) pen.begin()
      for (const turn of turns)
        for (const [index, part] of turn.parts.entries())
          if (part.kind === 'tool' && goesOn(part)) write(turn, index, { ...part, state: 'error' })
      if (stop !== 'end') pen.say({ kind: 'notice', code: stop, text })
      thread.updated = Date.now()
    }
    over = true
    on(stop === 'error' ? { type: 'done', stop, error: text } : { type: 'done', stop })
  }
  return { pen, close }
}
export type Pen = ReturnType<typeof penFor>['pen']
export async function written(sent: Sent, on: On, work: (pen: Pen) => Promise<End>): Promise<void> {
  const { pen, close } = penFor(sent, on)
  const ended = (error: unknown): End =>
    sent.signal.aborted || leaving || wasStopped(error)
      ? { stop: 'stopped' }
      : { stop: 'error', text: errorText(error) }
  close(await work(pen).catch(ended))
}
