import { said } from './account-owed'
import { type By, request } from './client'
import type { AccountSettings, KeyState } from './routes'
import { isRecord } from '../../platform/src/api'

function joined(mine: unknown[], base: unknown[], theirs: unknown[]) {
  const ours = mine.map(said)
  const was = base.map(said)
  const held = theirs.map(said)
  return [
    ...theirs.filter((_, at) => !was.includes(held[at]) || ours.includes(held[at])),
    ...mine.filter((_, at) => !was.includes(ours[at]) && !held.includes(ours[at])),
  ]
}
function merged(mine: unknown, base: unknown, theirs: unknown): unknown {
  if (said(mine) === said(base)) return theirs
  if (isRecord(mine) && isRecord(base) && isRecord(theirs)) {
    const changed = [...Object.keys(base), ...Object.keys(mine)].filter((key) => said(mine[key]) !== said(base[key]))
    return Object.fromEntries([
      ...Object.entries(theirs).filter(([key]) => !changed.includes(key)),
      ...Object.entries(mine).filter(([key]) => changed.includes(key)),
    ])
  }
  if (Array.isArray(mine) && Array.isArray(base) && Array.isArray(theirs)) return joined(mine, base, theirs)
  return mine
}

type Name = keyof AccountSettings
const shaped = (value: unknown) => Array.isArray(value) || isRecord(value)
export function settingMerged(name: Name, base: unknown, mine: unknown, theirs: unknown): unknown {
  const read = (value: unknown) => (name === 'hiddenKinds' && value === null ? [] : value)
  const [was, now, held] = [read(base), read(mine), read(theirs)]
  if (said(held) === said(was)) return mine
  const empty = Array.isArray(now) ? [] : isRecord(now) ? {} : undefined
  return merged(now, was ?? empty, held ?? empty)
}
export const readSettings = (token: By) =>
  request<{ settings: AccountSettings; key?: KeyState }>('/v1/settings', { token })
export async function saveSettings(
  token: By,
  patch: AccountSettings,
  base: AccountSettings,
): Promise<{ settings: AccountSettings } | null> {
  const changed = (Object.keys(patch) as Name[]).filter((name) => said(patch[name]) !== said(base[name]))
  if (!changed.length) return null
  let sending: Record<string, unknown> = Object.fromEntries(changed.map((name) => [name, patch[name]]))
  if (changed.some((name) => shaped(patch[name]) || shaped(base[name]))) {
    const { settings: held } = await readSettings(token)
    sending = Object.fromEntries(
      changed
        .map((name) => [name, settingMerged(name, base[name], patch[name], held[name])] as const)
        .filter(([name, value]) => said(value) !== said(held[name])),
    )
    if (!Object.keys(sending).length) return { settings: held }
  }
  return request<{ settings: AccountSettings }>('/v1/settings', { method: 'PATCH', token, body: sending })
}
