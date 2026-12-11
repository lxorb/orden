import { findModules } from '../modules.mjs'

interface Module {
  file: string
  json: { audited?: unknown }
}

export function count(): Record<string, number> {
  const out: Record<string, number> = {}
  for (const module of findModules() as Module[]) if (module.json.audited !== true) out[module.file] = 1
  return out
}
