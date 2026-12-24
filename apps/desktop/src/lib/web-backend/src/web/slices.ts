import { breathe } from '../../../platform/src/api'

const SLICE = 500
async function inSlices<T>(
  read: (after: string | null, most: number) => Promise<T[]>,
  keyOf: (row: T) => string,
  most: number = SLICE,
): Promise<T[]> {
  const out: T[] = []
  let after: string | null = null
  for (;;) {
    const slice = await read(after, most)
    out.push(...slice)
    const last = slice.at(-1)
    if (slice.length < most || last === undefined) return out
    after = keyOf(last)
    await breathe()
  }
}
export const below = (root: string, after = root === '/' ? '' : `${root}/`): IDBKeyRange =>
  root === '/' ? IDBKeyRange.lowerBound(after, true) : IDBKeyRange.bound(after, `${root}/\uffff`, true)
export const allBelow = <T extends { path: string }>(
  root: string,
  ask: (range: IDBKeyRange, most: number) => Promise<T[]>,
): Promise<T[]> =>
  inSlices(
    (after, most) => ask(below(root, after ?? undefined), most),
    (row) => row.path,
  )
