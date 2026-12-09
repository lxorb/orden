import type { Part, Turn } from '../../../ai-providers/src/api'

export type FileChange =
  | { id: string; kind: 'moved'; from: string; path: string; space?: string }
  | { id: string; kind: 'trashed'; path: string; space?: string }
type Tool = Extract<Part, { kind: 'tool' }>
export function verbOf(name: string): string {
  return name.replace(/^mcp__orden__/, '')
}
export function answerOf(part: Tool): Record<string, unknown> | null {
  try {
    const read: unknown = JSON.parse(part.result?.text ?? '')
    return typeof read === 'object' && read !== null ? (read as Record<string, unknown>) : null
  } catch {
    return null
  }
}
function argsOf(part: Tool): Record<string, unknown> {
  return typeof part.args === 'object' && part.args !== null ? (part.args as Record<string, unknown>) : {}
}
export interface Ran {
  key: string
  part: Tool
}
export function ranIn(turns: readonly Turn[]): Ran[] {
  return turns.flatMap((turn) =>
    turn.parts.flatMap((part, at) =>
      part.kind === 'tool' && part.state === 'ok' ? [{ key: `${turn.id}:${at}`, part }] : [],
    ),
  )
}
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
export function spaceOfCall(part: Tool): string {
  return text(answerOf(part)?.space) || text(argsOf(part).space)
}
export function spaceNamed<T extends { id: string; name: string }>(spaces: readonly T[], named: string): T | undefined {
  const folded = named.trim().toLowerCase()
  return (
    spaces.find((one) => one.id === named) ??
    spaces.find((one) => one.name === named) ??
    spaces.find((one) => one.name.toLowerCase() === folded)
  )
}
export function fileChangeOf({ key, part }: Ran): FileChange | null {
  const verb = verbOf(part.verb)
  const said = answerOf(part)
  const space = spaceOfCall(part)
  const where = space ? { space } : {}
  if (verb === 'move_file') {
    const from = text(said?.from)
    const to = text(said?.to)
    return from && to && from !== to ? { id: key, kind: 'moved', from, path: to, ...where } : null
  }
  if (verb === 'trash_file' && said?.trashed === true) {
    const path = text(said.path)
    return path ? { id: key, kind: 'trashed', path, ...where } : null
  }
  return null
}
export function fileChangesOf(turns: readonly Turn[], done: ReadonlySet<string>): FileChange[] {
  return ranIn(turns)
    .map(fileChangeOf)
    .filter((one): one is FileChange => one !== null && !done.has(one.id))
}
