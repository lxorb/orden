import { account, api } from '../../accounts/src/api'
import { isNumber, isRecord, isString, quietly } from '../../platform/src/api'
import { sync } from '../../sync-store/src/api'
import type { Update } from './api'
import { type Version, versionsOf } from './versions'

export interface Listed extends Update {
  version: Version | null
}
const KINDS = [
  'created',
  'edited',
  'renamed',
  'locked',
  'unlocked',
  'archived',
  'unarchived',
  'shared',
  'unshared',
  'published',
  'unpublished',
  'restored',
] as const
export type UpdateKind = (typeof KINDS)[number]
const TOGETHER = 30 * 60 * 1000
const MOST = 200
const text = (value: unknown): string | undefined => (isString(value) && value ? value : undefined)
const count = (value: unknown): number | undefined => (isNumber(value) ? value : undefined)
const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})
export function fromEvents(events: readonly unknown[]): Listed[] {
  const out: Listed[] = []
  for (const raw of events) {
    const event = record(raw)
    const at = count(event.at)
    const kind = KINDS.find((one) => one === event.kind)
    if (kind === undefined || at === undefined) continue
    const by = record(event.by)
    const version = count(event.version)
    out.push({
      at,
      kind,
      who: text(by.name) ?? '',
      avatar: text(record(by.avatar).s) ?? null,
      person: text(by.id) ?? null,
      changes: count(event.changes) ?? (kind === 'edited' ? 1 : 0),
      from: text(event.from),
      to: text(event.to),
      role: event.role === 'read' || event.role === 'write' ? event.role : undefined,
      ai: text(event.ai),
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
      last.ai ??= version.ai
      continue
    }
    out.push({ at: version.at, kind: 'edited', who, avatar: null, person: null, changes: 1, ai: version.ai, version })
  }
  return out
}
async function fromServer(path: string): Promise<Listed[] | null> {
  const { me } = account
  const id = sync.tracked(path)?.id
  if (!me || !id) return null
  const said = await api.noteActivity(me, id, MOST).catch(quietly)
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
