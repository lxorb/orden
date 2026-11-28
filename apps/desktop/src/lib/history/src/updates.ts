import { account, api } from '../../accounts/src/api'
import { sync } from '../../sync-store/src/api'
import type { Update, UpdateKind } from './api'
import { type Version, versionsOf } from './versions'

export interface Listed extends Update {
  version: Version | null
}
const KINDS: Record<string, UpdateKind> = {
  created: 'created',
  create: 'created',
  edited: 'edited',
  edit: 'edited',
  renamed: 'renamed',
  rename: 'renamed',
  locked: 'locked',
  lock: 'locked',
  unlocked: 'unlocked',
  unlock: 'unlocked',
  archived: 'archived',
  archive: 'archived',
  unarchived: 'unarchived',
  unarchive: 'unarchived',
  shared: 'shared',
  share: 'shared',
  unshared: 'unshared',
  unshare: 'unshared',
  published: 'published',
  publish: 'published',
  unpublished: 'unpublished',
  unpublish: 'unpublished',
  restored: 'restored',
  restore: 'restored',
}
const TOGETHER = 30 * 60 * 1000
const MOST = 200
type Said = Record<string, unknown>
const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)
const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined
const record = (value: unknown): Said => (value && typeof value === 'object' ? (value as Said) : {})
function avatarOf(value: unknown): string | null {
  if (typeof value === 'string') return value || null
  return text(record(value).s) ?? null
}
export function fromEvents(events: readonly unknown[]): Listed[] {
  const out: Listed[] = []
  for (const raw of events) {
    const event = record(raw)
    const kind = KINDS[String(event.kind)]
    const at = count(event.at)
    if (!kind || at === undefined) continue
    const detail = { ...record(event.detail), ...event }
    const by = event.by ? record(event.by) : null
    const version = count(detail.version)
    const role = detail.role === 'read' || detail.role === 'write' ? detail.role : undefined
    out.push({
      at,
      kind,
      who: text(by?.name) ?? '',
      avatar: by ? avatarOf(by.avatar) : null,
      person: text(by?.id) ?? null,
      changes: count(detail.changes) ?? (kind === 'edited' ? 1 : 0),
      from: text(detail.from),
      to: text(detail.to) ?? text(detail.who),
      role,
      version: version === undefined ? null : { at: version, size: 0, path: null, by: '' },
    })
  }
  return out.sort((one, other) => other.at - one.at)
}
export function fromVersions(versions: readonly Version[]): Listed[] {
  const out: Listed[] = []
  for (const version of versions) {
    const who = version.by || (version.path === null ? '' : 'You')
    const last = out.at(-1)
    const oldest = last?.version
    if (last && oldest && last.who === who && oldest.at - version.at < TOGETHER) {
      last.changes += 1
      continue
    }
    out.push({ at: version.at, kind: 'edited', who, avatar: null, person: null, changes: 1, version })
  }
  return out
}
async function fromServer(path: string): Promise<Listed[] | null> {
  const token = account.accountToken
  const id = sync.tracked(path)?.id
  if (!token || !id) return null
  const said = await api.noteActivity(token, id, MOST).catch(() => null)
  return said && Array.isArray(said.events) ? fromEvents(said.events) : null
}
export async function listedOf(path: string): Promise<Listed[]> {
  return (await fromServer(path)) ?? fromVersions(await versionsOf(path))
}
export const updatesOf = async (path: string): Promise<Update[]> =>
  (await listedOf(path)).map((one): Update => {
    const update: Update = { ...one }
    delete (update as Partial<Listed>).version
    return update
  })
export function before(listed: readonly Listed[], picked: Listed): Version | null {
  const at = listed.indexOf(picked)
  for (const older of listed.slice(at + 1)) if (older.version) return older.version
  return null
}
export function standing(listed: readonly Listed[], picked: Listed): Version | null {
  if (picked.version) return picked.version
  return before(listed, picked)
}
