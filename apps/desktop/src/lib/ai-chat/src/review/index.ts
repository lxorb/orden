import type { Thread } from '../../../ai-providers/src/api'
import { review, type ReviewPanel } from './review.svelte'

export type { ReviewPanel } from './review.svelte'
export { switchBranch } from './branches'
export function openRewind(thread: Thread | null, panel: ReviewPanel, turn: string | null = null): void {
  if (!thread?.turns.length) return
  review.listing = null
  review.sheet = { thread, panel, turn }
}
export function listChanges(thread: Thread | null): void {
  if (thread) review.listing = thread.id
}
export function editMessage(thread: Thread, turn: string, text: string, panel: ReviewPanel): Promise<void> {
  return review.edit(thread, turn, text, panel)
}
export function following(thread: Pick<Thread, 'id'>): boolean {
  return review.following.has(thread.id)
}
export function toggleFollow(thread: Pick<Thread, 'id'>): void {
  review.toggleFollow(thread)
}
