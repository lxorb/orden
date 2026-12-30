import { byPart, said } from './account-owed'
import { type By, request } from './client'
import type { AccountSettings, KeyState } from './routes'
import { isRecord } from '../../platform/src/api'

type Name = keyof AccountSettings
const shapeOf = (value: unknown) => (Array.isArray(value) ? 'list' : isRecord(value) ? 'record' : null)
export function settingMerged(name: Name, base: unknown, mine: unknown, theirs: unknown): unknown {
  const read = (value: unknown) => (name === 'hiddenKinds' && value === null ? [] : value)
  const [was, now, held] = [read(base), read(mine), read(theirs)]
  if (said(held) === said(was)) return mine
  const shape = shapeOf(now)
  const empty = shape === 'list' ? [] : shape ? {} : undefined
  const [before, there] = [was ?? empty, held ?? empty]
  if (said(now) === said(before)) return there
  return shape === shapeOf(before) && shape === shapeOf(there) ? byPart(now, before, there, now) : now
}
export const readSettings = (token: By) =>
  request<{ settings: AccountSettings; key?: KeyState }>('/v1/settings', { token, raw: true })
export async function saveSettings(
  token: By,
  patch: AccountSettings,
  base: AccountSettings,
): Promise<{ settings: AccountSettings } | null> {
  const changed = (Object.keys(patch) as Name[]).filter((name) => said(patch[name]) !== said(base[name]))
  if (!changed.length) return null
  let sending: Record<string, unknown> = Object.fromEntries(changed.map((name) => [name, patch[name]]))
  if (changed.some((name) => shapeOf(patch[name]) ?? shapeOf(base[name]))) {
    const { settings: held } = await readSettings(token)
    sending = Object.fromEntries(
      changed
        .map((name) => [name, settingMerged(name, base[name], patch[name], held[name])] as const)
        .filter(([name, value]) => said(value) !== said(held[name])),
    )
    if (!Object.keys(sending).length) return { settings: held }
  }
  return request<{ settings: AccountSettings }>('/v1/settings', { method: 'PATCH', token, raw: true, body: sending })
}
