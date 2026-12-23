type Said = Readonly<Record<string, unknown>>
const isSaid = (value: unknown): value is Said => typeof value === 'object' && value !== null && !Array.isArray(value)
export interface AgentArgument {
  readonly type?: string | readonly string[]
  readonly items?: { readonly type?: string }
  readonly description?: string
}
export interface AgentTool {
  readonly name: string
  readonly inputSchema: {
    readonly properties?: Readonly<Record<string, AgentArgument>>
    readonly required?: readonly string[]
  }
}
const KINDS: Readonly<Record<string, string>> = {
  string: 'words',
  boolean: 'true or false',
  integer: 'a whole number',
  number: 'a number',
  object: 'an object',
  array: 'a list',
}
const kindOf = (argument: AgentArgument): string | null =>
  typeof argument.type === 'string' ? argument.type : (argument.type?.find((one) => one !== 'null') ?? null)
function fits(argument: AgentArgument, value: unknown): boolean {
  if (value === null) return true
  switch (kindOf(argument)) {
    case null:
      return true
    case 'string':
      return typeof value === 'string'
    case 'boolean':
      return typeof value === 'boolean'
    case 'integer':
      return Number.isInteger(value)
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'array':
      return (
        Array.isArray(value) &&
        value.every((one) => (one === null ? kindOf(argument.items ?? {}) === null : fits(argument.items ?? {}, one)))
      )
    default:
      return isSaid(value)
  }
}
const named = (argument: AgentArgument, kind: string): string =>
  kind === 'array' && argument.items?.type === 'string' ? 'a list of words' : (KINDS[kind] ?? kind)
export function refusedArguments(tools: readonly AgentTool[], name: string, args: Said): string | null {
  const tool = tools.find((one) => one.name === name)
  if (!tool) return null
  const properties = tool.inputSchema.properties ?? {}
  const argumentOf = (key: string) => (Object.hasOwn(properties, key) ? properties[key] : undefined)
  const unknown = Object.keys(args).filter((key) => argumentOf(key) === undefined)
  if (unknown.length) return `${name} takes no ${unknown.join(', ')}.`
  for (const [key, value] of Object.entries(args)) {
    const argument = argumentOf(key) ?? {}
    if (!fits(argument, value)) return `${name} takes ${key} as ${named(argument, kindOf(argument) ?? 'object')}.`
  }
  return null
}
export function missingArgument(tools: readonly AgentTool[], name: string, args: Said): string | null {
  const needed = tools.find((one) => one.name === name)?.inputSchema.required ?? []
  const missing = needed.find((key) => args[key] === undefined || args[key] === null)
  return missing === undefined ? null : `say ${missing}`
}
export function withoutNulls(tools: readonly AgentTool[], name: string, args: Said): Record<string, unknown> {
  const properties = tools.find((one) => one.name === name)?.inputSchema.properties ?? {}
  const kept = (key: string, value: unknown) => {
    const type = Object.hasOwn(properties, key) ? properties[key]?.type : undefined
    return value !== null || type === undefined || (Array.isArray(type) && type.includes('null'))
  }
  return Object.fromEntries(Object.entries(args).filter(([key, value]) => kept(key, value)))
}
