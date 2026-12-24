import type { IconNode } from 'lucide'
import Clapperboard from 'lucide/dist/esm/icons/clapperboard.mjs'
import Download from 'lucide/dist/esm/icons/download.mjs'
import FileText from 'lucide/dist/esm/icons/file-text.mjs'
import HardDrive from 'lucide/dist/esm/icons/hard-drive.mjs'
import House from 'lucide/dist/esm/icons/house.mjs'
import Image from 'lucide/dist/esm/icons/image.mjs'
import Library from 'lucide/dist/esm/icons/library.mjs'
import Monitor from 'lucide/dist/esm/icons/monitor.mjs'
import Music from 'lucide/dist/esm/icons/music.mjs'
import { quietly } from '../../platform/src/api'
import type { ListingPlace as Place, PlaceKind } from '../../crate/src/api'
import { listPlaces } from './commands'

const SHOWN: Record<PlaceKind, [name: string, mark: IconNode]> = {
  home: ['Home', House],
  desktop: ['Desktop', Monitor],
  documents: ['Documents', FileText],
  downloads: ['Downloads', Download],
  pictures: ['Pictures', Image],
  music: ['Music', Music],
  videos: ['Videos', Clapperboard],
  spaces: ['Spaces', Library],
  root: ['Computer', HardDrive],
  disk: ['', HardDrive],
}
export function shownPlace({ kind, path, name }: Place): { path: string; name: string; mark: IconNode } {
  const [known, mark] = SHOWN[kind]
  return { path, name: kind === 'disk' ? (name ?? path) : known, mark }
}
class Places {
  list = $state.raw<Place[]>([])
  #asked: Promise<Place[]> | null = null
  ask(): Promise<Place[]> {
    return (this.#asked ??= listPlaces().then(
      (found) => (this.list = found),
      (error: unknown) => {
        quietly(error)
        this.#asked = null
        return this.list
      },
    ))
  }
  async home(): Promise<string | null> {
    const found = await this.ask()
    return found.find((one) => one.kind === 'home')?.path ?? found[0]?.path ?? null
  }
}
export const places = new Places()
