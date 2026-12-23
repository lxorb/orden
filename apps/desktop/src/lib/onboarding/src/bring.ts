import type { Component } from 'svelte'
import { type ImportBringPort, type McpFound, portOf, surfaceRegistry } from '@orden/contracts'

const NOTHING: ImportBringPort = {
  here: () => Promise.resolve(new Set()),
  browser: () => Promise.resolve([]),
  notes: () => Promise.resolve({ picked: false, trouble: null }),
  shared: () => Promise.resolve(null),
  landShared: () => Promise.resolve(null),
}
export function bringing(): ImportBringPort {
  const port = portOf('import.bring')
  return port.ok ? port.value : NOTHING
}
const parts = surfaceRegistry<{
  'mcp-import': Component<{ found: readonly McpFound[]; onimported?: (count: number) => void }>
  'mcp-scan': () => Promise<readonly McpFound[]>
}>()
export const registerSetupParts = parts.register
export async function mcpImporting() {
  const { default: scan } = await parts.load('mcp-scan')
  const found = await scan()
  return found.length ? { found, Picker: (await parts.load('mcp-import')).default } : null
}
