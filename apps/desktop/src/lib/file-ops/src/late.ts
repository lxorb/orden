import { within } from '../../platform/src/api'

const flying: string[] = []
const landed = new Set<() => void>()
export async function inFlight<T>(to: string | readonly string[], run: () => Promise<T>): Promise<T> {
  const tos = [to].flat()
  flying.push(...tos)
  try {
    return await run()
  } finally {
    for (const one of tos) flying.splice(flying.indexOf(one), 1)
    for (const listener of [...landed]) listener()
  }
}
export function landing(path: string): boolean {
  for (const to of flying) if (within(to, path) !== null) return true
  return false
}
export function onLanded(listener: () => void): () => void {
  landed.add(listener)
  return () => landed.delete(listener)
}
