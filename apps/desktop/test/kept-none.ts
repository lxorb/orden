import * as api from '../src/lib/web-backend/src/api'

const ROOTS = [
  '/data/user/0/so.orden.track/files/Spaces/Home',
  '/x/.orden/A/A',
  'C:\\Spaces\\B',
  '/x/.orden/A/A/note.md',
]
export const NONE_KEPT = ROOTS.map((root) => ({
  root,
  mountedFor: false,
  listInternal: null,
  hearInternal: null,
  diskPathOf: root,
  workingPath: null,
  workingFolder: null,
  keptFolder: null,
}))
export async function keptAnswers() {
  const kept = await api.keptMounts()
  return Promise.all(
    ROOTS.map(async (root) => ({
      root,
      mountedFor: await kept.mountedFor(root),
      listInternal: await kept.listInternal(root),
      hearInternal: kept.hearInternal(root, () => undefined),
      diskPathOf: await api.diskPathOf(root),
      workingPath: await api.workingPath(root),
      workingFolder: await api.workingFolder(root),
      keptFolder: await api.keptFolder(root),
    })),
  )
}
