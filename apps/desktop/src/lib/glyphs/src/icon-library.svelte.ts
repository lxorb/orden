import { quietly } from '../../platform/src/api'
import { unawaited, untilLoaded } from '@orden/contracts'
import { type IconNode, keyNamed, loadIcons, LUCIDE, shapeFor, type WrittenIcon } from '../../ui-kit/src/api'
import type { IconShape, LoadedSet } from '../../icons/src/api'
import { startup } from '../../launch/src/api'

class IconLibrary {
  loaded = $state.raw<Record<string, LoadedSet>>({})
  absent = $state<Record<string, true>>({})
  private asked = new Set<string>()
  set = $state.raw<Record<string, IconNode>>({})
  load(id: string = LUCIDE) {
    if (this.asked.has(id)) return
    this.asked.add(id)
    void startup.turn('icons').then(async () => {
      const set = (await untilLoaded(() => import('../../icons/src/api'))).setNamed(id)
      if (!set) {
        this.absent = { ...this.absent, [id]: true }
        return
      }
      unawaited(
        set
          .load()
          .then((held) => {
            this.loaded = { ...this.loaded, [id]: held }
          })
          .catch((error: unknown) => {
            quietly(error)
            this.absent = { ...this.absent, [id]: true }
          }),
      )
      if (id === LUCIDE && __ORDEN_ICON_SETS__.lucide) unawaited(loadIcons().then((all) => (this.set = all)))
    })
  }
  loading(id: string): boolean {
    return !Object.hasOwn(this.loaded, id) && !Object.hasOwn(this.absent, id)
  }
  spaceShape(chosen: string | null): IconNode | null {
    return shapeFor(this.set, chosen)
  }
  shape(written: string): IconNode | null {
    return shapeFor(this.set, keyNamed(this.set, written))
  }
  drawing(icon: WrittenIcon | null): IconShape | null {
    if (!icon) return null
    if (icon.kind === 'emoji') return { kind: 'emoji', text: icon.text }
    if (icon.kind === 'picture' || icon.kind === 'mask') return { kind: icon.kind, src: icon.src }
    if (icon.kind === 'lucide') {
      const found = this.shape(icon.name)
      return found ? { kind: 'stroked', icon: found } : null
    }
    return Object.hasOwn(this.loaded, icon.set) ? (this.loaded[icon.set]?.shape(icon.name) ?? null) : null
  }
  setFor(icon: WrittenIcon | null): string | null {
    if (!icon || icon.kind === 'emoji' || icon.kind === 'picture' || icon.kind === 'mask') return null
    return icon.kind === 'lucide' ? LUCIDE : icon.set
  }
}
export const iconLibrary = new IconLibrary()
