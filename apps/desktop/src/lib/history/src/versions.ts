import { unixLines } from '@orden/contracts'
import { account, api } from '../../accounts/src/api'
import { sha256, invoke, mustRead, type Reached, quietly } from '../../platform/src/api'
import { sync } from '../../sync-store/src/api'

export interface Version {
  at: number
  size: number
  path: string | null
  by: string
}
const TOGETHER = 60 * 1000
export async function versionsOf(path: string): Promise<Version[]> {
  const mine = (await mustRead('list_snapshots', { path })) ?? []
  const here: Version[] = mine.map((one) => ({
    at: one.taken_at,
    size: one.size,
    path: one.path,
    by: '',
  }))
  const { me } = account
  const id = sync.tracked(path)?.id
  if (!me || !id) return here
  const theirs = await api.noteVersions(me, id).catch((error: unknown) => {
    if (!here.length) throw error
    quietly(error)
    return { versions: [] }
  })
  const hashes = new Map<string, Promise<string[]>>()
  const hashesOf = (copy: string) => {
    let held = hashes.get(copy)
    if (!held) {
      held = invoke<string>('read_snapshot', { path: copy, notePath: path }).then(
        (words) => {
          const lf = unixLines(words)
          return Promise.all([sha256(words), sha256(lf), sha256(lf.replace(/\n/g, '\r\n'))])
        },
        (error: unknown) => {
          quietly(error)
          return []
        },
      )
      hashes.set(copy, held)
    }
    return held
  }
  const kept = await Promise.all(
    theirs.versions.map(async (one) => {
      if (!one.hash) return true
      for (const ours of here) {
        if (Math.abs(ours.at - one.at) >= TOGETHER || ours.path === null) continue
        if ((await hashesOf(ours.path)).includes(one.hash)) return false
      }
      return true
    }),
  )
  const fromAccount = theirs.versions
    .filter((_, index) => kept[index])
    .map((one) => ({ at: one.at, size: one.size, path: null, by: one.by }))
  return [...here, ...fromAccount].sort((one, other) => other.at - one.at)
}
export async function versionText(version: Version, notePath: Reached): Promise<string> {
  if (version.path !== null) {
    return await invoke<string>('read_snapshot', { path: version.path, notePath })
  }
  const { me } = account
  const id = sync.tracked(notePath)?.id
  if (!me || !id) return ''
  const said = await api.noteVersion(me, id, version.at)
  return said.content
}
