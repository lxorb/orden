import { LONGEST_PATH, staysInside } from '@orden/markdown/paths'

export const MOST_BOOKMARKS = 60
const LONGEST_VIEW = 400
const LONGEST_TEXT = 200
const LONGEST_ID = 64
const isText = (value: unknown, longest: number): value is string =>
  typeof value === 'string' && value.length <= longest
export const isBookmarkId = (value: unknown): value is string => value !== '' && isText(value, LONGEST_ID)
export function bookmarkFault(
  one: Readonly<Partial<Record<'kind' | 'path' | 'text' | 'view', unknown>>>,
  kinds: readonly string[],
): string | null {
  const { kind, path, text, view } = one
  if (!kinds.some((known) => known === kind)) return 'a bookmark must say what kind it is'
  if (!isText(path, LONGEST_PATH)) return `a bookmark's path must be text of at most ${LONGEST_PATH} characters`
  if (!isText(text, LONGEST_TEXT)) return `a bookmark's text must be text of at most ${LONGEST_TEXT} characters`
  if (view !== undefined && !isText(view, LONGEST_VIEW)) {
    return `a bookmarked view must be text of at most ${LONGEST_VIEW} characters`
  }
  return staysInside(path) ? null : 'a bookmark points inside its own space'
}
