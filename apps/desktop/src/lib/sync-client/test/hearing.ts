import type { SpaceNews } from '../../crate/src/api'
import { watchFolders } from '../src/api'

type Watching = Parameters<typeof watchFolders>[0]
type Engine = Watching['engine']
type Told = Partial<Omit<SpaceNews, 'changes'>> & { changes?: readonly object[] }
export async function hearing(how: Partial<Watching> & Pick<Watching, 'engine'>) {
  const ends = new Map<string, () => void>()
  let hears: (news: SpaceNews) => void = () => undefined
  const watched = await watchFolders({
    ready: () => true,
    changed: () => undefined,
    ...how,
    hear: (heard) => {
      hears = heard
      return Promise.resolve(() => undefined)
    },
    tell: (news) => {
      const end = ends.get(news.changes[0]?.path ?? '')
      if (end) end()
      else how.tell?.(news)
    },
  })
  const say = (news: Told = {}) =>
    new Promise<void>((end) => {
      const root = [...how.engine.core.spaces.values()][0]?.row.root ?? ''
      const path = `/said ${String(ends.size)}`
      ends.set(path, end)
      const quiet = { root, changes: [], scan: false, gone: false }
      hears({ ...quiet, ...news } as SpaceNews)
      hears({ ...quiet, changes: [{ kind: 'created', path, dir: false, size: 0, mtime: 0, id: null }] })
    })
  await say()
  return {
    say,
    follow: () => {
      watched.follow()
    },
    look: (root: string) => {
      watched.look(root)
    },
    caughtUp: (space: string) => {
      watched.caughtUp(space)
    },
    stop: () => {
      watched.stop()
    },
  }
}
export function overOrHeldUp(engine: Engine, begin: () => Promise<unknown>): Promise<void> {
  return new Promise((goes, fails) => {
    const telling =
      <In extends unknown[], Out>(ask: (...of: In) => Out) =>
      (...of: In): Out => {
        const ends = ask(...of)
        if (ends) goes()
        return ends
      }
    const { hands, spaces } = engine.core
    hands.keys = telling(hands.keys.bind(hands))
    for (const space of spaces.values()) {
      space.changing = telling(space.changing.bind(space))
      space.settling.get = telling(space.settling.get.bind(space.settling))
    }
    begin().then(() => {
      goes()
    }, fails)
  })
}
