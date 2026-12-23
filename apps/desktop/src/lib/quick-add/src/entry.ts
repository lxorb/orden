import type { TodoPatch } from '../../tasks-model/src/api'

export type Entry = TodoPatch & { readonly title: string; readonly labels: readonly string[] }
