import { SvelteMap } from 'svelte/reactivity'

export interface Touched {
  id: string
  name: string
  edits: number
}
const byNote = new SvelteMap<string, readonly Touched[]>()
export function touchedBy(path: string | null | undefined): readonly Touched[] {
  return path ? (byNote.get(path) ?? []) : []
}
export function showTouched(path: string, agents: readonly Touched[]): void {
  const now = agents.filter((one) => one.edits > 0)
  if (now.length) byNote.set(path, now)
  else byNote.delete(path)
}
