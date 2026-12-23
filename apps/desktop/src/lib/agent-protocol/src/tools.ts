import { type AgentTool, refusedArguments, withoutNulls } from '@orden/contracts'
import table from './tools.json'

const TOOLS: readonly AgentTool[] = table
type Checked =
  { readonly args: Record<string, unknown> } | { readonly refused: string; readonly code: 'bad_arguments' | 'failed' }
export function agentArguments(name: string, args: Readonly<Record<string, unknown>>): Checked {
  if (!TOOLS.some((one) => one.name === name)) {
    return { refused: `${name} has no schema in the table of tools, so it was not run`, code: 'failed' }
  }
  const kept = withoutNulls(TOOLS, name, args)
  const refused = refusedArguments(TOOLS, name, kept)
  return refused === null ? { args: kept } : { refused, code: 'bad_arguments' }
}
