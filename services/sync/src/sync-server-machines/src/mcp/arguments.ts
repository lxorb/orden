import { type AgentTool, refusedArguments as refused } from '@orden/contracts'

const ALIASES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  add_task: { text: 'title' },
  update_task: { text: 'title' },
}
export function refusedArguments(
  tools: readonly AgentTool[],
  name: string,
  args: Readonly<Record<string, unknown>>,
): string | null {
  return refused(tools, name, args, ALIASES[name] ?? {})
}
