import { syncStore } from '@orden/contracts'
import { account } from '../../../accounts/src/api'
import { homeOf, leftBy } from '../../../left-spaces/src/api'
import { joinPath, spaceHolding } from '../../../platform/src/api'
import { canWriteAt, reachedByOthersIn } from '../../../sharing/src/api'
import { type Space, storeBeside, workspace } from '../../../workspace/src/api'
import { type Piece, whoRecords } from './pieces'

declare const mayHoldIt: unique symbol
export type Home = string & { readonly [mayHoldIt]: true }
const HERE = 'local:'
const accountIdOf = (root: string) => syncStore()?.remoteIdFor(root) ?? homeOf(root, leftBy(root))
export const onAccount = (space: string | null) => space !== null && !space.startsWith(HERE)
export function spaceAt(path: string): string | null {
  const space = spaceHolding(workspace.spaces, path)
  return space && (accountIdOf(space.root) ?? `${HERE}${space.root}`)
}
export function onlyMine({ root }: Space): boolean {
  const id = accountIdOf(root)
  if (id === null) return account.noAccountForSure && leftBy(root) === null
  const listed = account.listed ? account.spaces.find((one) => one.id === id) : undefined
  return listed?.role === 'owner' && !listed.blog.enabled && !reachedByOthersIn(root)
}
export function homeFor(piece: Piece, name: string, now: { stopped: boolean; noteThere: boolean }): Home | null {
  const { into, space } = piece
  const mine = piece.account === whoRecords()
  const holding = spaceHolding(workspace.spaces, into)
  const same = now.stopped || space === spaceAt(into)
  const fits = (same || (holding && onlyMine(holding))) && (now.noteThere || (mine && holding))
  if (fits && canWriteAt(into)) return into as Home
  const other = mine ? [workspace.activeSpace, ...workspace.spaces].find((one) => one && onlyMine(one)) : null
  return other ? (joinPath(other.root, name) as Home) : null
}
export const storeIn = (home: Home, bytes: ArrayBuffer, name: string) => storeBeside(bytes, home, name)
