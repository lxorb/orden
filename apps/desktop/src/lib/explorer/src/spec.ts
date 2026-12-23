import { samePath, isRecord, isString, stringList } from '../../platform/src/api'

export interface Spec {
  folder: string
  back: string[]
  ahead: string[]
}
const KEPT = 50
export function readSpec(text: string): Spec | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(value) || !isString(value.folder) || !value.folder) return null
  return {
    folder: value.folder,
    back: (stringList(value.back) ?? []).slice(-KEPT),
    ahead: (stringList(value.ahead) ?? []).slice(-KEPT),
  }
}
export const writeSpec = (spec: Spec): string => JSON.stringify(spec)
export const folderIn = (words: string): string | null => readSpec(words)?.folder ?? null
export function wentTo(spec: Spec | null, folder: string): Spec {
  if (!spec) return { folder, back: [], ahead: [] }
  if (samePath(folder, spec.folder)) return spec
  return { folder, back: [...spec.back, spec.folder].slice(-KEPT), ahead: [] }
}
export function steppedBack(spec: Spec): Spec | null {
  const folder = spec.back.at(-1)
  if (folder === undefined) return null
  return { folder, back: spec.back.slice(0, -1), ahead: [...spec.ahead, spec.folder] }
}
export function steppedForward(spec: Spec): Spec | null {
  const folder = spec.ahead.at(-1)
  if (folder === undefined) return null
  return { folder, back: [...spec.back, spec.folder], ahead: spec.ahead.slice(0, -1) }
}
export function specAt(spec: Spec, now: (path: string) => string | null): Spec {
  const at = (path: string) => now(path) ?? path
  return { folder: at(spec.folder), back: spec.back.map(at), ahead: spec.ahead.map(at) }
}
