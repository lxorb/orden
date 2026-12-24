import { isRecord, isString, parsed } from '../../platform/src/api'

const BUILTINS = ['todos'] as const
export type Builtin = (typeof BUILTINS)[number]
export interface ViewSpec {
  builtin?: Builtin
  view?: string
}
const isBuiltin = (value: unknown): value is Builtin => BUILTINS.some((one) => one === value)
const BUILTIN_NAMES: Record<Builtin, string> = {
  todos: 'Todos',
}
export const builtinName = (builtin: Builtin): string => BUILTIN_NAMES[builtin]
export function readViewSpec(words: string): ViewSpec | null {
  const value = parsed(words)
  if (!isRecord(value)) return null
  return {
    ...(isBuiltin(value.builtin) ? { builtin: value.builtin } : {}),
    ...(isString(value.view) ? { view: value.view } : {}),
  }
}
export const isTodos = (tab: { kind: string; path?: string | null; doc: string }): boolean =>
  tab.kind === 'view' && !tab.path && readViewSpec(tab.doc)?.builtin === 'todos'
