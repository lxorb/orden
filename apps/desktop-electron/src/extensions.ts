import { session as sessions } from 'electron'
import type { Session } from 'electron'
import { partitionOf } from './downloads'

const loaded = new Map<string, string>()
const holding = new Set<Session>()
type Answer = { value: unknown } | { error: string }
function told(params: unknown, key: string): string {
  const said = typeof params === 'object' && params !== null ? (params as Record<string, unknown>)[key] : undefined
  if (typeof said !== 'string' || !said) throw new Error(`the call names no ${key}`)
  return said
}
function held(): Session[] {
  return [...new Set([sessions.fromPartition(partitionOf(null)), ...holding])]
}
async function load(path: string): Promise<string> {
  let id = ''
  for (const one of held()) {
    const known = id ? one.extensions.getExtension(id) : null
    if (!known) id = (await one.extensions.loadExtension(path)).id
  }
  loaded.set(path, id)
  return id
}
function unload(id: string): void {
  for (const one of held()) if (one.extensions.getExtension(id)) one.extensions.removeExtension(id)
  for (const [path, each] of loaded) if (each === id) loaded.delete(path)
}
export async function extensionsCall(method: string, params: unknown): Promise<Answer> {
  try {
    if (method === 'Extensions.loadUnpacked') return { value: { id: await load(told(params, 'path')) } }
    if (method === 'Extensions.uninstall') {
      unload(told(params, 'id'))
      return { value: {} }
    }
    return { error: `the shell does no ${method}` }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}
export function extensionsIn(session: Session): void {
  if (holding.has(session) || !session.isPersistent()) return
  holding.add(session)
  for (const [path, id] of loaded)
    if (!session.extensions.getExtension(id))
      session.extensions.loadExtension(path).catch((error: unknown) => {
        console.error(`the extension at ${path} was not loaded: ${String(error)}`)
      })
}
