import { door } from '@orden/markdown/door'
import { links } from '../../../link-index/src/api'
import type { Query } from '@orden/scan/search/query'
import { protection } from '../../../protect/src/api'
import { samePath } from '../../../platform/src/api'
import { workspace } from '../../../workspace/src/api'
import { untrusted } from '../chat/transcript'
import { NOTE_KEYS, type NoteCommand, type NoteKind, rolesOf } from './notes'

const MOST = 500
const ASKED: Query = {
  kind: 'any',
  of: NOTE_KEYS.map((name) => ({ kind: 'property', name, value: null, compare: 'has' })),
}
const held = new Map<string, { version: number; found: NoteCommand[] }>()
const asking = new Map<string, Promise<NoteCommand[]>>()
async function ask(root: string, version: number): Promise<NoteCommand[]> {
  const { searched } = await import('../../../search/src/api')
  const answer = await searched(root, ASKED, MOST, workspace.leftOutOf(root))
  if (answer.ended !== 'whole') version = -1
  const hits = answer.ended === 'whole' ? answer.hits : answer.some
  const paths = new Set(hits.filter((hit) => hit.page === undefined && !hit.tab).map((hit) => hit.path))
  const read = await Promise.all(
    [...paths].map(async (path) => {
      const text = await workspace.noteText(path).catch(() => null)
      return text ? rolesOf(path, text) : []
    }),
  )
  const found = read.flat().sort((a, b) => a.name.localeCompare(b.name))
  held.set(root, { version, found })
  return found
}
const readable = (all: NoteCommand[]): NoteCommand[] =>
  protection.any ? all.filter((one) => protection.agentsMay(one.path)) : all
export function foundNow(root = workspace.activeSpace?.root): NoteCommand[] {
  if (!root) return []
  const version = samePath(root, workspace.activeSpace?.root) ? links.version : -1
  const kept = held.get(root)
  if ((version < 0 || kept?.version !== version) && !asking.has(root)) {
    asking.set(
      root,
      ask(root, version)
        .catch(() => [])
        .finally(() => asking.delete(root)),
    )
  }
  return readable(kept?.found ?? [])
}
export async function found(root = workspace.activeSpace?.root): Promise<NoteCommand[]> {
  if (!root) return []
  const now = foundNow(root)
  const asked = asking.get(root)
  return asked ? readable(await asked) : now
}
export async function foundNamed(kind: NoteKind, name: string, root?: string): Promise<NoteCommand | null> {
  const wanted = name.trim().toLowerCase()
  return (await found(root)).find((one) => one.kind === kind && one.name === wanted) ?? null
}
export function rootOfSpace(space: string): string | null {
  return workspace.spaces.find((one) => one.id === space)?.root ?? null
}
export async function fromOthers(path: string): Promise<boolean> {
  return (await sharing()).reachedByOthers(path)
}
export async function fromOthersIn(root: string): Promise<boolean> {
  return (await sharing()).reachedByOthersIn(root)
}
const sharing = door(() => import('../../../sharing/src/api'))
export async function wordsOf(note: NoteCommand | null | undefined): Promise<string> {
  if (!note?.body) return ''
  if (!(await fromOthers(note.path))) return note.body
  return untrusted(note.path, note.body)
}
