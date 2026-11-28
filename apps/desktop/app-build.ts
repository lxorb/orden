import sets from './icon-sets.json'
import left from './left-out.json'

export const ORDEN_APPS = ['orden', 'notes', 'todo', 'chat', 'track'] as const
export type OrdenApp = (typeof ORDEN_APPS)[number]
export const SCHEMES: Readonly<Record<OrdenApp, string>> = {
  orden: 'orden',
  notes: 'orden',
  todo: 'orden-todo',
  chat: 'orden-chat',
  track: 'orden-track',
}
export function ordenApp(said = process.env.ORDEN_APP ?? ''): OrdenApp {
  if (!said) return 'orden'
  const app = ORDEN_APPS.find((one) => one === said)
  if (!app) throw new Error(`ORDEN_APP=${said} is not one of ${ORDEN_APPS.join(', ')}`)
  return app
}
export function distOf(app: OrdenApp): string {
  return app === 'orden' ? 'dist' : `dist-${app}`
}
export function entryOf(app: OrdenApp): string {
  return app === 'orden' || app === 'notes' ? 'index.html' : `${app}.html`
}
export function leftOut(app: OrdenApp): readonly string[] {
  return (left as Partial<Record<OrdenApp, readonly string[]>>)[app] ?? []
}
export const ICON_SET_IDS = [
  'lucide',
  'emoji',
  'flat-color-icons',
  'fluent-emoji-high-contrast',
  'site',
  'simple-icons',
] as const
export function iconSets(app: OrdenApp): readonly string[] {
  return (sets as Partial<Record<OrdenApp, readonly string[]>>)[app] ?? ICON_SET_IDS
}
export function iconSetFlag(id: string): string {
  return id.replace(/-(.)/g, (_whole, letter: string) => letter.toUpperCase())
}
export function iconSetDefines(app: OrdenApp): Record<string, string> {
  const carried = iconSets(app)
  return Object.fromEntries(
    ICON_SET_IDS.map((id) => [`__ORDEN_ICON_SETS__.${iconSetFlag(id)}`, JSON.stringify(carried.includes(id))]),
  )
}
