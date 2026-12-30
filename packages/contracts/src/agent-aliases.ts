import type { AgentSaid } from './agents'

export interface AgentAlias {
  readonly to: string
  readonly nullTakesOff?: true
}
export const AGENT_ALIASES: Readonly<Record<string, Readonly<Record<string, AgentAlias>>>> = {
  write_note: { text: { to: 'content' } },
  append_note: { text: { to: 'content' } },
  create_note: { text: { to: 'content' } },
  add_task: { text: { to: 'title' }, tags: { to: 'labels' }, due: { to: 'deadline', nullTakesOff: true } },
  update_task: {
    text: { to: 'title' },
    tags: { to: 'labels' },
    due: { to: 'deadline', nullTakesOff: true },
    at: { to: 'id' },
  },
  edit_canvas: { 'ops.colour': { to: 'ops.color', nullTakesOff: true } },
}
const isSaid = (value: unknown): value is Readonly<AgentSaid> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
function renamed(args: Readonly<AgentSaid>, from: string, to: string, alias: AgentAlias): Readonly<AgentSaid> {
  const { [from]: sent, ...rest } = args
  const given = rest[to] !== undefined && (rest[to] !== null || alias.nullTakesOff === true)
  return sent === undefined || given ? rest : { ...rest, [to]: sent }
}
export function aliasedArgs(verb: string, args: Readonly<AgentSaid>): Record<string, unknown> {
  let out: Record<string, unknown> = { ...args }
  for (const [from, alias] of Object.entries(AGENT_ALIASES[verb] ?? {})) {
    const [list = '', inner] = from.split('.')
    const into = alias.to.split('.').at(-1) ?? alias.to
    const items = out[list]
    if (inner === undefined) out = renamed(out, from, into, alias)
    else if (Array.isArray(items)) {
      out = { ...out, [list]: items.map((one: unknown) => (isSaid(one) ? renamed(one, inner, into, alias) : one)) }
    }
  }
  return out
}
