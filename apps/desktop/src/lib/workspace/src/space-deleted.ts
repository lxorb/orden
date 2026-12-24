import { isRecord, Kept, MOST_GONE, readDisk, samePath, UNLESS_EMPTY } from '../../platform/src/api'

interface Deleted {
  root: string
  back?: string
}
function deletedIn(saved: unknown): readonly Deleted[] {
  if (!Array.isArray(saved)) return []
  return saved.flatMap((one) =>
    isRecord(one) && typeof one.root === 'string'
      ? [{ root: one.root, ...(typeof one.back === 'string' ? { back: one.back } : {}) }]
      : [],
  )
}
const deleted = new Kept('orden:spaces-deleted', deletedIn, { form: UNLESS_EMPTY })
export function spaceDeleted(root: string, back?: string): void {
  deleted.change((all) =>
    [{ root, ...(back === undefined ? {} : { back }) }, ...all.filter((one) => !samePath(one.root, root))].slice(
      0,
      MOST_GONE,
    ),
  )
}
export async function undeleted<T extends { path: string }>(
  spaces: readonly { root: string }[],
  found: T[],
): Promise<T[]> {
  const known = deleted.now
  const listed = known.filter(
    (one) =>
      found.some((entry) => samePath(entry.path, one.root)) && !spaces.some((space) => samePath(space.root, one.root)),
  )
  const trashed = listed.some((one) => one.back !== undefined) ? await readDisk('list_trash') : null
  const still = listed.filter(
    (one) => one.back === undefined || trashed?.kind !== 'there' || trashed.value.some((held) => held.id === one.back),
  )
  const over = known.filter((one) => !still.includes(one))
  deleted.change((all) =>
    all.filter((one) => !over.some((gone) => samePath(gone.root, one.root) && gone.back === one.back)),
  )
  return found.filter((entry) => !still.some((one) => samePath(one.root, entry.path)))
}
