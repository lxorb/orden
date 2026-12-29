import { identifier, invoke, quietly } from '../../../platform/src/api'
import { Channel } from '../../../crate/src/api'
import type { ModelInfo } from '../chat/types'
import { KINDS, type LocalKind } from '../kinds'
import { rightsKey } from '../moves'
import type { Mode } from '../modes'
import { reason, record, text, unbroken } from '../read'
import { ai } from '../store.svelte'
import { nameIn } from '../vault/shelf'
import { PROGRAMS } from './programs'
import type { Ending } from './trouble'

export type Level = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
interface Opening {
  tool: LocalKind
  login: string
  agent: { id: string; name: string }
  mode: Mode | null
  model: string | null
  effort: Level | null
  thread?: string
  without?: string[]
  only?: string[]
  space?: string
  whole?: Whole & { trust: boolean | null }
}
export interface Whole {
  root: string
  folder: string
  named: boolean
  shared: boolean
  open: string[]
  kept: string[]
}
export class Untrusted extends Error {}
type Say =
  | { kind: 'turn'; text: string; images: { mime: string; data: string }[] }
  | { kind: 'command'; text: string; images: { mime: string; data: string }[]; command: string }
  | { kind: 'steer'; text: string }
  | { kind: 'interrupt' }
  | { kind: 'model'; model: string }
  | { kind: 'effort'; effort: Level | null }
  | { kind: 'fast'; on: boolean }
export type Heard =
  | { kind: 'line'; line: string }
  | { kind: 'reply'; to: string; result: unknown; error: string | null }
  | { kind: 'end'; end: Ending }
function heardIn(value: unknown): Heard | null {
  const { kind, line, to, result = null, error, code, timedOut, stopped, err } = record(value)
  if (kind === 'line') return { kind, line: text(line) }
  if (kind === 'reply') return { kind, to: text(to), result, error: typeof error === 'string' ? error : null }
  if (kind !== 'end') return null
  const end = { timedOut: timedOut === true, stopped: stopped === true, err: text(err) }
  return { kind, end: { ...end, code: typeof code === 'number' ? code : null } }
}
export async function started(
  tool: LocalKind,
  heard: (said: Heard) => void,
  start: (id: string, output: Channel) => Promise<void>,
): Promise<string> {
  const id = identifier()
  const output = new Channel<unknown>()
  output.onmessage = (value) => {
    const said = heardIn(value)
    if (said) heard(said)
  }
  await start(id, output).catch((error: unknown) => {
    const said = reason(error)
    if (said === 'trust') throw new Untrusted(said)
    throw new Error(said === 'missing' ? `${KINDS[tool].name} is not installed.` : said, { cause: error })
  })
  return id
}
export interface Session {
  readonly id: string
  readonly opening: Opening
  readonly ended: boolean
  say(say: Say): Promise<void>
  rest(on: boolean): Promise<boolean>
  close(): Promise<void>
}
export async function openSession(opening: Opening, heard: (said: Heard) => void): Promise<Session> {
  let ended = false
  const { login, agent, ...rest } = opening
  const asked = { ...rest, agent: { ...agent, id: rightsKey(agent.id) }, home: nameIn(login) }
  const id = await started(
    opening.tool,
    (said) => {
      if (said.kind === 'end') ended = true
      heard(said)
    },
    (id, output) => invoke('ai_cli_open', { id, opening: asked, output }),
  )
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = last.then(run)
    last = next.catch(quietly)
    return next
  }
  return {
    id,
    opening,
    get ended() {
      return ended
    },
    async say(say) {
      const typed = 'command' in say ? { ...say, command: unbroken(say.command) } : say
      const sent = 'text' in typed ? { ...typed, text: unbroken(typed.text) } : typed
      await inTurn(() => invoke('ai_cli_say', { id, say: sent }))
    },
    async rest(on) {
      return inTurn(() => invoke('ai_cli_rest', { id, on })).then(
        () => true,
        (error: unknown) => {
          quietly(error)
          return false
        },
      )
    },
    async close() {
      ended = true
      await inTurn(() => invoke('ai_cli_stop', { id })).catch(quietly)
    },
  }
}
export async function setupCommands(account: string, whole: Whole) {
  return invoke('ai_cli_commands', { home: nameIn(await ai.login(account)), whole: { ...whole, trust: null } })
}
export async function listedModels(tool: LocalKind, account: string): Promise<ModelInfo[]> {
  const asks = tool !== 'gemini-cli'
  return PROGRAMS[tool].models(asks && (await invoke('ai_cli_models', { tool, home: nameIn(await ai.login(account)) })))
}
