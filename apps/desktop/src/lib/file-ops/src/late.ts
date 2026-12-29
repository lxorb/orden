import { andAbove, pathKey } from '../../platform/src/api'

const flying = new Map<string, number>()
const fly = (keys: readonly string[], by: 1 | -1) => {
  for (const one of keys) {
    const left = (flying.get(one) ?? 0) + by
    if (left) flying.set(one, left)
    else flying.delete(one)
  }
}
const landed = new Set<() => void>()
export async function inFlight<T>(to: string | readonly string[], run: () => Promise<T>): Promise<T> {
  const tos = [to].flat().map((one) => pathKey(one))
  fly(tos, 1)
  try {
    return await run()
  } finally {
    fly(tos, -1)
    for (const listener of [...landed]) listener()
  }
}
export const landing = (path: string): boolean =>
  flying.size > 0 && andAbove(pathKey(path)).some((one) => flying.has(one))
export function onLanded(listener: () => void): () => void {
  landed.add(listener)
  return () => landed.delete(listener)
}
