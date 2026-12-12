const ALIASES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  add_task: { text: 'title' },
  update_task: { text: 'title' },
}
const KINDS: Readonly<Record<string, string>> = {
  string: 'words',
  boolean: 'true or false',
  integer: 'a whole number',
  object: 'an object',
  array: 'a list of words',
}
function fits(type: string, value: unknown): boolean {
  if (value === null) return true
  if (type === 'string') return typeof value === 'string'
  if (type === 'boolean') return typeof value === 'boolean'
  if (type === 'integer') return Number.isInteger(value)
  if (type === 'array') return Array.isArray(value) && value.every((one) => typeof one === 'string')
  return typeof value === 'object' && !Array.isArray(value)
}
export function refusedArguments(
  tools: readonly {
    name: string
    inputSchema: { properties: Readonly<Record<string, { type: string | readonly string[] }>> }
  }[],
  name: string,
  args: Readonly<Record<string, unknown>>,
): string | null {
  const tool = tools.find((one) => one.name === name)
  if (!tool) return null
  const properties = tool.inputSchema.properties
  const aliases = ALIASES[name] ?? {}
  const typeOf = (key: string) => {
    const type = Object.hasOwn(properties, key) ? properties[key]?.type : undefined
    return typeof type === 'string' ? type : type?.find((one) => one !== 'null')
  }
  const keyOf = (key: string) => (Object.hasOwn(aliases, key) ? aliases[key] : key) ?? key
  const unknown = Object.keys(args).filter((key) => typeOf(keyOf(key)) === undefined)
  if (unknown.length) return `${name} takes no ${unknown.join(', ')}.`
  for (const [alias, key] of Object.entries(aliases)) {
    if (args[alias] != null && args[key] != null) return `${name} takes ${key} or ${alias}, not both.`
  }
  for (const [key, value] of Object.entries(args)) {
    const type = typeOf(keyOf(key)) ?? 'object'
    if (!fits(type, value)) return `${name} takes ${key} as ${KINDS[type] ?? type}.`
  }
  return null
}
