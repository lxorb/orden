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
} from '../../../ai-providers/src/api'
import { type Answers, type Asked, askedAt, askedResult, crateAnswers } from './approvals'
import { answeredBy, errorText, modelTurn, youTurn } from './transcript'

type Tool = Extract<Part, { kind: 'tool' }>
export interface Setup {
  provider(id: string): Provider | null
  answers?: Answers
  instructions?(thread: Thread): Promise<string>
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
export const goesOn = ({ state }: Tool): boolean => state === 'running' || state === 'asking'
function bare(part: Tool, state: 'running' | 'error'): Tool {
  const row: Tool = { ...part, state }
  delete row.result
  return row
}
function penFor({ answers = crateAnswers }: Setup, { thread, message }: Sent, on: On) {
  const turns: Turn[] = []
  const open = new Map<string, Asked>()
  const over = new AbortController()
  let before: Turn[] | null = null
  let unhear: (() => void) | null | undefined
  let model = ''
  let closed = false
  const tell = (event: EngineEvent, change?: () => void) => {
    if (closed) return
    change?.()
    on(event)
  }
  const write = (turn: Turn, index: number, part: Part) => {
    tell({ type: 'part', turn: turn.id, index, part }, () => (turn.parts[index] = part))
    if (part.kind === 'tool' && part.state !== 'asking') place()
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
  const asking = (id: string) => find((part) => part.result?.approval === id)
  const place = () => {
    for (const asked of open.values()) {
      if (asking(asked.id)) continue
      for (const turn of turns) {
        const index = askedAt(turn.parts, asked)
        const part = turn.parts[index]
        if (part?.kind !== 'tool') continue
        write(turn, index, { ...part, state: 'asking', result: askedResult(asked) })
        break
      }
    }
  }
  const ask = async (asked: Asked): Promise<boolean> => {
    open.set(asked.id, asked)
    place()
    const allowed = await answers.answered(asked.id, over.signal)
    if (over.signal.aborted) return false
    open.delete(asked.id)
    const row = asking(asked.id)
    if (row) write(row.turn, row.index, bare(row.part, 'running'))
    return allowed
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
    put(turn: Turn, index: number, part: Part): void {
      const was = turn.parts[index]
      const settled = part.kind === 'tool' && !goesOn(part) && was?.kind === 'tool' && was.result?.approval
      if (settled && !open.get(settled)?.questions) open.delete(settled)
      write(turn, index, part)
    },
    say: (part: Part): void => pen.put(pen.turn, pen.turn.parts.length, part),
    find,
    ask,
    async hear(agent: string, which: (asked: Asked) => boolean = () => true): Promise<void> {
      if (unhear !== undefined) return
      unhear = null
      const hearing = answers.asked({ agent, thread: thread.id }, (asked) => which(asked) && void ask(asked))
      unhear = await hearing.catch(() => null)
      if (closed) unhear?.()
    },
    named(name: string): void {
      if (model || !name) return
      model = name
      tell({ type: 'model', model })
    },
    limited: (limit: Limit): void => tell({ type: 'limit', limit }),
    used: (usage: Usage): void => tell({ type: 'usage', usage }, () => (thread.usage = usage)),
  }
  const close = ({ stop, text = '' }: End) => {
    over.abort()
    unhear?.()
    if (!before && stop !== 'error') pen.open()
    if (before) {
      if (!turns.length) pen.begin()
      for (const [id, asked] of open) if (asked.questions || asking(id)) void answers.answer(id, false)
      open.clear()
      for (const turn of turns)
        for (const [index, part] of turn.parts.entries())
          if (part.kind === 'tool' && goesOn(part)) write(turn, index, bare(part, 'error'))
      if (stop !== 'end') pen.say({ kind: 'notice', code: stop, text })
      thread.updated = Date.now()
    }
    closed = true
    on(stop === 'error' ? { type: 'done', stop, error: text } : { type: 'done', stop })
  }
  return { pen, close }
}
export type Pen = ReturnType<typeof penFor>['pen']
export async function written(setup: Setup, sent: Sent, on: On, work: (pen: Pen) => Promise<End>): Promise<void> {
  const { pen, close } = penFor(setup, sent, on)
  const ended = (error: unknown): End =>
    sent.signal.aborted || leaving || wasStopped(error)
      ? { stop: 'stopped' }
      : { stop: 'error', text: errorText(error) }
  close(await work(pen).catch(ended))
}
