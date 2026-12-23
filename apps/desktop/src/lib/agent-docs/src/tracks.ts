import { folderOf, movedTo, nameOf, samePath, within } from '../../platform/src/api'
import { oneEnding } from './anchors'
import type { Agent } from './presence'
import { showTouched } from './touched'
import { Track } from './track'

interface Kept {
  readonly agent: Agent
  readonly track: Track
  readonly path: string
  readonly deleted: boolean
}
type Listener = (agent: string, path: string, was?: string) => void
let kept: readonly Kept[] = []
const listeners = new Set<Listener>()
export function onTracks(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function tell(agent: string, path: string, was?: string): void {
  for (const listener of listeners) listener(agent, path, was)
}
function keptAt(agent: string, path: string): Kept | undefined {
  return kept.filter((one) => !one.deleted && one.agent.id === agent && one.path === path).at(-1)
}
function show(path: string): void {
  const agents = new Map(kept.flatMap((one) => (one.path === path ? [[one.agent.id, one.agent.name] as const] : [])))
  showTouched(
    path,
    [...agents].map(([id, name]) => ({ id, name, edits: trackAt(id, path)?.steps.size ?? 0 })),
  )
}
export function trackAt(agent: string, path: string): Track | undefined {
  return keptAt(agent, path)?.track
}
export function trackFor(agent: Agent, path: string): Track {
  const found = trackAt(agent.id, path)
  if (found) return found
  const track: Track = new Track(agent.id, () => {
    const one = kept.find((other) => other.track === track)
    if (!one) return
    show(one.path)
    tell(one.agent.id, one.path)
  })
  kept = [...kept, { agent, track, path, deleted: false }]
  return track
}
function putLast(were: readonly Kept[], now: readonly Kept[]): void {
  kept = [...kept.filter((one) => !were.includes(one)), ...now]
  for (const path of new Set([...were, ...now].map((one) => one.path))) show(path)
}
export function tracksMoved(from: string, to: string, root?: string): void {
  const going = kept.flatMap((one) => {
    const top = keptAt(one.agent.id, one.path) === one
    const path = movedTo(one.path, from, to, root)
    return path === null || path === one.path || (path === to && !top) ? [] : [{ one, top, path }]
  })
  putLast(
    going.map(({ one }) => one),
    going.map(({ one, path }) => ({ ...one, path })),
  )
  for (const { one, top, path } of going) if (top) tell(one.agent.id, path, one.path)
}
export function tracksRemoved(path: string): void {
  const going = kept.filter((one) => !one.deleted && within(path, one.path) !== null)
  for (const { track } of going) track.letGo()
  putLast(
    going,
    going.map((one) => ({ ...one, deleted: true })),
  )
  for (const one of going) tell(one.agent.id, one.path)
}
function besideName(at: string, path: string): boolean {
  if (!samePath(folderOf(at), folderOf(path))) return false
  const name = nameOf(at)
  const dot = name.lastIndexOf('.')
  const [stem, end] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  const there = nameOf(path)
  return (
    there.startsWith(`${stem} `) &&
    there.endsWith(end) &&
    /^[1-9]\d*$/.test(there.slice(stem.length + 1, there.length - end.length))
  )
}
export async function tracksCame(
  path: string,
  read: (path: string) => Promise<string | null>,
  putBack = false,
): Promise<void> {
  for (const one of kept.filter(({ deleted }) => deleted).reverse()) {
    const at = putBack && within(path, one.path) === null && besideName(one.path, path) ? path : one.path
    if (within(path, at) === null || keptAt(one.agent.id, at)) continue
    const words = await read(at)
    if (words === null || oneEnding(words) !== one.track.says) continue
    if (!kept.includes(one) || keptAt(one.agent.id, at)) continue
    putLast([one], [{ ...one, path: at, deleted: false }])
    tell(one.agent.id, at)
  }
}
export function trackedAgents(): string[] {
  return [...new Set(kept.filter((one) => !one.deleted).map((one) => one.agent.id))]
}
function tracksOfAgent(agent: string, deleted: boolean): [string, Track][] {
  return kept
    .filter((one) => one.deleted === deleted && one.agent.id === agent)
    .map(({ path, track }): [string, Track] => [path, track])
}
export const tracksOf = (agent: string): Map<string, Track> => new Map(tracksOfAgent(agent, false))
export const tracksAside = (agent: string): [string, Track][] => tracksOfAgent(agent, true)
