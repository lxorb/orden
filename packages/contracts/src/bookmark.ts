export const BOOKMARK_KINDS = ['note', 'folder', 'heading', 'search', 'block', 'graph'] as const
export type BookmarkKind = (typeof BOOKMARK_KINDS)[number]
export interface Bookmark {
  kind: BookmarkKind
  path: string
  text: string
  view?: string
  id?: string
}
