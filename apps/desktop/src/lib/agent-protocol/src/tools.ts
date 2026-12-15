import { type AgentTool, refusedArguments, withoutNulls } from '@orden/contracts'
import { invoke } from '../../platform/src/api'

let held: Promise<readonly AgentTool[]> | null = null
function tools(): Promise<readonly AgentTool[]> {
  held ??= invoke<unknown>('ai_tool_table').then((table) => {
    if (!Array.isArray(table)) throw new Error('the table of tools is not a list')
    return table as AgentTool[]
  })
  return held.catch((error: unknown) => {
    held = null
    throw error
  })
}
type Checked =
  { readonly args: Record<string, unknown> } | { readonly refused: string; readonly code: 'bad_arguments' | 'failed' }
export async function agentArguments(name: string, args: Readonly<Record<string, unknown>>): Promise<Checked> {
  const table = await tools().catch(() => null)
  if (!table) return { refused: `the table of tools could not be read, so ${name} was not run`, code: 'failed' }
  if (!table.some((one) => one.name === name)) {
    return { refused: `${name} has no schema in the table of tools, so it was not run`, code: 'failed' }
  }
  const kept = withoutNulls(table, name, args)
  const refused = refusedArguments(table, name, kept)
  return refused === null ? { args: kept } : { refused, code: 'bad_arguments' }
}
