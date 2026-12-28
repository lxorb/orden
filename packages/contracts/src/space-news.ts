export interface Seen {
  mtime?: number | null | undefined
  size?: number | null | undefined
  mark?: string | null | undefined
}
const lacks = ({ mark }: Seen) => mark === null || mark === undefined
export const sameFile = (was: Seen, now: Seen): boolean =>
  was.mtime === now.mtime &&
  was.size === now.size &&
  (lacks(was) || lacks(now) || (was.mark !== '' && was.mark === now.mark))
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
