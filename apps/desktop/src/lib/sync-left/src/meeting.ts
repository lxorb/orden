import { isPdfTarget, isPlaneTarget, isWebTarget } from '@orden/markdown/links'
import { isUntouchedAgents } from '../../agents-seed/src/api'
import type { By } from '../../accounts/src/api'
import { relativeTo, invokeArriving, quietly, readText, unturned } from '../../platform/src/api'
import { isUntouchedWelcome } from '@orden/contracts'
import { behind, hashesOf } from './ancestry'
import { filesOf, notesOf } from './whole'

export interface Here {
  name: string
  root: string
}
export interface There {
  id: string
  name: string
  role: string
}
type Standing = 'same' | 'differs' | 'unknown'
export async function meeting(token: By, local: readonly Here[], remote: readonly There[] | null): Promise<Here[]> {
  const met: Here[] = []
  for (const space of local) {
    const standing = (remote && (await standingOf(token, space, remote).catch(quietly))) ?? 'unknown'
    if (standing !== 'same') met.push(space)
  }
  return met
}
async function standingOf(token: By, { name, root }: Here, remote: readonly There[]): Promise<Standing> {
  const namesake = remote.find((one) => one.role === 'owner' && unturned(one.name) === unturned(name))
  if (!namesake) return 'same'
  const held = await notesOf(token, namesake.id)
  if (!held.size) return 'same'
  const differing: { id: string; hash: string }[] = []
  for (const file of filesOf(await invokeArriving('read_tree', { root }))) {
    const path = relativeTo(root, file.path)
    const theirs = words(path) ? held.get(path) : undefined
    if (!theirs) continue
    const content = await readText(file.path)
    if (content === null) return 'unknown'
    if (isUntouchedWelcome(path, content) || isUntouchedAgents(path, content)) continue
    const hashes = await hashesOf(content)
    if (!hashes.includes(theirs.hash)) {
      for (const hash of hashes) differing.push({ id: theirs.id, hash })
    }
  }
  if (!differing.length) return 'same'
  const older = await behind(token, differing)
  return differing.every((one) => older.has(one.id)) ? 'same' : 'differs'
}
function words(path: string): boolean {
  return !isPdfTarget(path) && !isPlaneTarget(path) && !isWebTarget(path)
}
