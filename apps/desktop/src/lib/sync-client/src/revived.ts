import { folderOf, onDisk, relativeTo, samePath, within } from '../../platform/src/api'

const settled = () => new Promise((done) => setTimeout(done, 0))
export async function calledAlso(back: string, id: string): Promise<void> {
  const { buried } = await import('../../protect/src/api')
  const held = await buried()
  held.alsoCalled(back, id)
}
export async function landing(
  path: string,
  id: string | undefined,
  root: string,
  space: string,
  run: () => Promise<void>,
): Promise<void> {
  const { buried, protection } = await import('../../protect/src/api')
  const { waits } = await buried()
  if (waits(space, null, '')) await protection.unbury(space, root, '')
  const at = relativeTo(root, path)
  if (!id || !waits(id, root, at)) return run()
  await protection.unbury(id, root, at, at, true)
  try {
    await run()
  } catch (error) {
    if ((await onDisk(path)) === 'gone') await protection.gone(path, root, id)
    throw error
  }
}
export async function revived(
  path: string,
  idOf: (path: string) => string | undefined,
  roots: readonly string[],
  tell: (path: string, id: string) => void = () => undefined,
): Promise<void> {
  await settled()
  const id = idOf(path)
  const root = roots.find((one) => within(one, path) !== null)
  if (!id || !root) return
  for (let at = path; within(root, at) && !samePath(at, root); at = folderOf(at)) {
    const own = idOf(at)
    if (own) tell(at, own)
  }
}
