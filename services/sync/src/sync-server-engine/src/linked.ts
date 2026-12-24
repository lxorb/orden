import { decodeTarget, foldName } from '@orden/markdown/links'
import {
  type Env,
  type Note,
  shutFor,
  type Space,
  type SpaceFile,
  type Way,
  wayWritten,
} from '../../sync-server/src/api'
import { readSpaceFiles } from './spaces/files'

const MOST_SPACES = 50
export function named<T>(all: readonly T[], pathOf: (one: T) => string): Map<string, T> {
  const byName = new Map<string, T>()
  const ordered = all.map((one) => ({ one, parts: pathOf(one).split('/') }))
  for (const { one, parts } of ordered.sort((a, b) => b.parts.length - a.parts.length)) {
    for (let at = 0; at < parts.length; at++) byName.set(parts.slice(at).join('/'), one)
    byName.set(`/${parts.join('/')}`, one)
  }
  return byName
}
export const filesByName = (files: readonly SpaceFile[]): Map<string, SpaceFile> =>
  named(files, (file) => foldName(file.path))
export function against(from: string, target: string): string {
  const out = from.replace(/\\/g, '/').split('/').slice(0, -1)
  for (const step of target.replace(/\\/g, '/').split('/')) {
    if (step === '' || step === '.') continue
    if (step === '..') out.pop()
    else out.push(step)
  }
  return out.join('/')
}
export function pictured<T>(files: ReadonlyMap<string, T>, from: string, said: string, plain = false): T | undefined {
  const read = decodeTarget(said)
  for (const path of plain ? [said, read] : [read, said]) {
    const found =
      files.get(foldName(`/${against(from, path)}`)) ??
      files.get(foldName(path.replace(/\\/g, '/').replace(/^\/+/, '')))
    if (found) return found
  }
  return undefined
}
export function fileNamed<T>(files: ReadonlyMap<string, T>, from: string, way: Way, target: string): T | undefined {
  if (way === 'pictured') return pictured(files, from, target)
  return files.get(foldName(way === 'beside' ? against(from, target) : target.replace(/\\/g, '/')))
}
export async function filesLinked(
  env: Env,
  files: ReadonlyMap<string, SpaceFile>,
  notes: readonly Pick<Note, 'id' | 'path'>[],
): Promise<Set<SpaceFile>> {
  const paths = new Map(notes.map((one) => [one.id, one.path]))
  const { results } = await env.DB.prepare(
    `select note_id, hash as name from vouched_pictures
      where note_id in (select value from json_each(?)) and hash like '%.pdf'`,
  )
    .bind(JSON.stringify([...paths.keys()]))
    .all<{ note_id: string; name: string }>()
  return new Set(
    results.flatMap(({ note_id, name }) => fileNamed(files, paths.get(note_id) ?? '', ...wayWritten(name)) ?? []),
  )
}
export async function linkedInPublic(env: Env, hash: string): Promise<boolean> {
  const { results: spaces } = await env.DB.prepare(
    `select id, user_id, files from spaces s
      where s.deleted = 0 and instr(s.files, ?1) > 0
        and exists (select 1 from published_notes p where p.space_id = s.id) limit ${MOST_SPACES}`,
  )
    .bind(hash)
    .all<Pick<Space, 'id' | 'user_id' | 'files'>>()
  for (const space of spaces) {
    const shut = await shutFor(env, space.user_id)
    const files = readSpaceFiles(space.files).filter((file) => !shut(space.id, file.path))
    if (!files.some((file) => file.hash === hash)) continue
    const { results: notes } = await env.DB.prepare(
      `select n.id, n.path from published_notes p join notes n on n.id = p.note_id and n.space_id = p.space_id
        where p.space_id = ? and n.deleted = 0`,
    )
      .bind(space.id)
      .all<{ id: string; path: string }>()
    const open = notes.filter((note) => !shut(space.id, note.path))
    for (const file of await filesLinked(env, filesByName(files), open)) if (file.hash === hash) return true
  }
  return false
}
