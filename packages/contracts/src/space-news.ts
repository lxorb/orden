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
