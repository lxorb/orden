import { isRecord } from '../../../platform/src/api'
import { type Part, present, record, sseJson, text, type Turn } from '../../../ai-providers/src/api'

export type FileChange =
  | { id: string; kind: 'moved'; from: string; path: string; space?: string }
  | { id: string; kind: 'trashed'; path: string; space?: string }
export type FileStep = FileChange | { id: string; kind: 'made'; path: string; space?: string }
type Tool = Extract<Part, { kind: 'tool' }>
export function verbOf(name: string): string {
  return name.replace(/^mcp__orden__/, '')
}
export function answerOf(part: Tool): Record<string, unknown> | null {
  const read = sseJson(part.result?.text ?? '')
  return isRecord(read) ? read : null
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
export function spaceOfCall(part: Tool): string {
  return text(answerOf(part)?.space) || text(record(part.args).space)
}
export function spaceNamed<T extends { id: string; name: string }>(spaces: readonly T[], named: string): T | undefined {
  const folded = named.trim().toLowerCase()
  return (
    spaces.find((one) => one.id === named) ??
    spaces.find((one) => one.name === named) ??
    spaces.find((one) => one.name.toLowerCase() === folded)
  )
}
export function fileStepOf({ key, part }: Ran): FileStep | null {
  const said = answerOf(part)
  const path = text(said?.path)
  const what = { id: key, path, ...present({ space: spaceOfCall(part) }) }
  switch (verbOf(part.verb)) {
    case 'move_file': {
      const from = text(said?.from)
      const to = text(said?.to)
      return from && to && from !== to ? { ...what, kind: 'moved', from, path: to } : null
    }
    case 'trash_file':
      return path && said?.trashed === true ? { ...what, kind: 'trashed' } : null
    case 'create_note':
      return path && said?.created === true ? { ...what, kind: 'made' } : null
    default:
      return null
  }
}
export function fileChangesOf(turns: readonly Turn[], done: ReadonlySet<string>): FileChange[] {
  return ranIn(turns)
    .map(fileStepOf)
    .filter((one): one is FileChange => one !== null && one.kind !== 'made' && !done.has(one.id))
}
