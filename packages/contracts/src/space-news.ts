export interface Seen {
  mtime?: number | null | undefined
  size?: number | null | undefined
  mark?: string | null | undefined
}
export const ASIDE = 'aside'
const lacks = ({ mark }: Seen) => mark === null || mark === undefined
export const sameFile = (was: Seen, now: Seen): boolean =>
  was.mtime === now.mtime &&
  was.size === now.size &&
  was.mark !== '' &&
  was.mark !== ASIDE &&
  (lacks(was) || lacks(now) || was.mark === now.mark)
export async function outOfSight(was: Seen, beside: () => Promise<readonly Seen[] | null>): Promise<boolean | null> {
  if (was.mark === ASIDE) return true
  if (was.mtime === null) return false
  return (await beside())?.some(({ size, mtime }) => size === was.size && mtime === was.mtime) ?? null
}
export interface Listed {
  path: string
  dir: boolean
  size: number
  mtime: number
  mark?: string
  id: string | null
  unlisted?: boolean
  drive?: string
}
export type SpaceChange =
  | ({ kind: 'created' | 'modified' } & Listed)
  | { kind: 'removed'; path: string; dir: boolean; id: string | null }
  | ({ kind: 'renamed'; from: string } & Listed)
export interface SpaceNews {
  root: string
  changes: SpaceChange[]
  scan: boolean
  gone: boolean
  unwatched?: 'folders' | 'limit'
}
