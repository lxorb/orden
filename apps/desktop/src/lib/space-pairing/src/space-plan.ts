import { samePath } from '../../platform/src/api'

export interface LocalSpace {
  name: string
  root: string
}
export interface RemoteSpace {
  id: string
  name: string
  shared?: boolean
}
export interface Pairing {
  root: string
  spaceId: string
  shared?: boolean
}
export interface Plan {
  pair: Pairing[]
  upload: LocalSpace[]
  adopt: RemoteSpace[]
  drop: string[]
  detach: string[]
  remove: string[]
}
export function planSpaces(input: {
  local: LocalSpace[]
  remote: RemoteSpace[]
  mirrors: Pairing[]
  homes?: Pairing[]
  asked?: Pairing[]
  apart?: string[]
  deleted?: string[]
  removed?: string[]
  untouched?: string | null
}): Plan {
  const { local, deleted = [], removed = [], homes = [], asked = [], apart = [] } = input
  const remote = input.remote.filter((one) => !removed.includes(one.id))
  const spelled = (root: string) => local.find((one) => samePath(one.root, root))?.root ?? root
  const mirrors = input.mirrors.map((one) => ({ ...one, root: spelled(one.root) }))
  const untouched = input.untouched == null ? null : spelled(input.untouched)
  const mirrorByRoot = new Map(mirrors.map((one) => [one.root, one]))
  const remoteById = new Map(remote.map((one) => [one.id, one]))
  const remoteByName = new Map(remote.filter((one) => !one.shared).map((one) => [one.name, one]))
  const roots = new Set(local.map((one) => one.root))
  const plan: Plan = {
    pair: [],
    upload: [],
    adopt: [],
    drop: [],
    detach: [],
    remove: [],
  }
  const gone = new Set(deleted)
  const homeless = local
    .filter(
      (space) =>
        !mirrorByRoot.has(space.root) && homes.some((one) => samePath(one.root, space.root) && gone.has(one.spaceId)),
    )
    .map((space) => space.root)
  const removing = new Set([
    ...mirrors.filter((one) => roots.has(one.root) && gone.has(one.spaceId)).map((one) => one.root),
    ...homeless,
  ])
  const spoken = new Set(
    mirrors.filter((one) => roots.has(one.root) && !removing.has(one.root)).map((one) => one.spaceId),
  )
  const last = ({ root }: LocalSpace) => Number(root === untouched)
  const loose = local
    .filter((space) => !mirrorByRoot.has(space.root) && !removing.has(space.root))
    .sort((a, b) => last(a) - last(b))
  const housed = new Set<string>()
  for (const space of loose) {
    const made = asked.find((one) => samePath(one.root, space.root))?.spaceId
    if (made !== undefined && remoteById.has(made) && !spoken.has(made)) {
      plan.upload.push(space)
      spoken.add(made)
      housed.add(space.root)
      continue
    }
    const home = homes.find((one) => samePath(one.root, space.root))
    const kept = home && remoteById.get(home.spaceId)
    if (!kept || gone.has(kept.id) || spoken.has(kept.id)) continue
    plan.pair.push({ root: space.root, spaceId: kept.id })
    spoken.add(kept.id)
    housed.add(space.root)
  }
  for (const space of loose) {
    if (housed.has(space.root)) continue
    if (apart.some((one) => samePath(one, space.root))) {
      if (!remoteByName.has(space.name)) plan.upload.push(space)
      continue
    }
    const match =
      remoteByName.get(space.name) ??
      (space.root === untouched ? remote.find((one) => !one.shared && !spoken.has(one.id)) : undefined)
    if (match && !spoken.has(match.id)) {
      plan.pair.push({ root: space.root, spaceId: match.id })
      spoken.add(match.id)
    } else if (!match) {
      plan.upload.push(space)
    }
  }
  const claimed = new Set([
    ...mirrors.filter((one) => roots.has(one.root)).map((one) => one.root),
    ...plan.pair.map((one) => one.root),
  ])
  for (const space of remote) {
    if (spoken.has(space.id)) continue
    if (
      !space.shared &&
      local.some((one) => one.name === space.name && !removing.has(one.root) && !claimed.has(one.root))
    ) {
      continue
    }
    plan.adopt.push(space)
    spoken.add(space.id)
  }
  plan.remove.push(...homeless)
  for (const mirror of mirrors) {
    const had = input.remote.some((one) => one.id === mirror.spaceId) && !gone.has(mirror.spaceId)
    if (!roots.has(mirror.root)) (had ? plan.drop : plan.detach).push(mirror.root)
    else if (gone.has(mirror.spaceId)) plan.remove.push(mirror.root)
    else if (!had) {
      if (mirror.shared) plan.remove.push(mirror.root)
      else plan.detach.push(mirror.root)
    }
  }
  return plan
}
