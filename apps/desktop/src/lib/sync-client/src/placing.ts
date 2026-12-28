import { shownNames } from '../../tree/src/api'
import type { Entry, SyncPositioned } from '@orden/contracts'
import { joinPath } from './ports'
import type { Engine } from './engine'

export function placesOf(
  engine: Engine,
  childrenIn: (root: string, folder: string) => readonly Entry[] | null,
  placed: (path: string) => void = () => undefined,
): SyncPositioned {
  const full = (root: string, folder: string) => (folder ? joinPath(root, folder) : root)
  return {
    namesIn: (root, folder) => engine.placedIn(full(root, folder)),
    folders: (root) => engine.placedFolders(root),
    arrange(root, folder, names) {
      const path = full(root, folder)
      if (!engine.keepsPlaces(path)) return null
      const children = childrenIn(root, folder)
      const drawn = children ? shownNames(children, names) : [...names]
      const count = drawn.filter((name) => names.includes(name)).length
      const done = engine.arrange(path, drawn, count).then((made) => {
        if (made) placed(path)
        return made
      })
      return { drawn, done }
    },
  }
}
