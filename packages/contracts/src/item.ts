export type ItemMeta = Readonly<Record<string, string>>
export type MetaPatch = Readonly<Record<string, string | null>>
export interface Entry {
  readonly name: string
  readonly path: string
  readonly is_dir: boolean
  readonly modified: number
  readonly mark?: string
  readonly created: number
  readonly children: readonly Entry[]
  readonly evicted?: boolean
  readonly unlisted?: boolean
  readonly drive?: string
  readonly paper?: boolean
}
