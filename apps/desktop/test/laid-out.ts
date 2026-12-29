import { vi } from 'vitest'
import type { Layout } from '../src/lib/session/src/api'

interface Desks {
  readonly sets: { read(on: Layout | undefined, value: unknown): void; land(): Promise<void> }
  readonly layouts: { of(name: string): Layout | null }
  useLayout(name: string): Promise<void>
}
export async function satDown(workspace: Desks, layout: Layout) {
  workspace.sets.read(layout, undefined)
  await workspace.sets.land()
}
export async function laidOutAs(workspace: Desks, layout: Layout) {
  vi.spyOn(workspace.layouts, 'of').mockReturnValueOnce(layout)
  await workspace.useLayout('asked for')
}
