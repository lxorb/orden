import { type AgentScope, type AgentTool, refusedArguments, TODO_TOOLS, withoutNulls } from '@orden/contracts'
import own from './tools.json'

const table = { ...own, ...TODO_TOOLS }
type Table = typeof table
export type ToolName = keyof Table
export type WindowVerb = { [Name in ToolName]: Table[Name] extends { scope: unknown } ? Name : never }[ToolName]
export const TOOL_NAMES = Object.keys(table)
export const AGENT_WINDOW_VERBS: Readonly<Record<string, AgentScope | null>> = Object.fromEntries(
  Object.entries(table).flatMap(([name, row]) => ('scope' in row ? [[name, row.scope as AgentScope | null]] : [])),
)
const TOOLS: readonly AgentTool[] = Object.entries(table).map(([name, { inputSchema }]) => ({ name, inputSchema }))
type Checked =
  { readonly args: Record<string, unknown> } | { readonly refused: string; readonly code: 'bad_arguments' | 'failed' }
export function agentArguments(name: string, args: Readonly<Record<string, unknown>>): Checked {
  if (!Object.hasOwn(table, name)) {
    return { refused: `${name} has no schema in the table of tools, so it was not run`, code: 'failed' }
  }
  const kept = withoutNulls(TOOLS, name, args)
  const refused = refusedArguments(TOOLS, name, kept)
  return refused === null ? { args: kept } : { refused, code: 'bad_arguments' }
}
