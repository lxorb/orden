import type { AgentTool } from '@orden/contracts'

type Arguments = NonNullable<AgentTool['inputSchema']['properties']>
export const string = { type: 'string' }
export const strings = { type: 'array', items: string }
export const integer = { type: 'integer' }
export const boolean = { type: 'boolean' }
export const object = { type: 'object' }
export const clearable = { type: ['string', 'null'] }
export function tool(name: string, description: string, properties: Arguments = {}, required: readonly string[] = []) {
  const needed = required.length ? { required } : {}
  return { name, description, inputSchema: { type: 'object', additionalProperties: false, properties, ...needed } }
}
