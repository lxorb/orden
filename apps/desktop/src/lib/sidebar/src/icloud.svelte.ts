import { untilLoaded } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import { SvelteSet } from 'svelte/reactivity'
import { isDesktop, quietly } from '../../platform/src/api'

interface Fetching {
  path: string
  done: boolean
}
const EVENT = 'orden://icloud'
class ICloud {
  readonly coming = new SvelteSet<string>()
  private readonly hearing = door(() =>
    import('@tauri-apps/api/event').then(({ listen }) => listen<Fetching>(EVENT, (event) => this.heard(event.payload))),
  )
  listen() {
    if (isDesktop) void this.hearing().catch(quietly)
  }
  heard(one: Fetching) {
    if (!one.done) {
      this.coming.add(one.path)
      return
    }
    this.coming.delete(one.path)
    void untilLoaded(() => import('../../workspace/src/api')).then(({ workspace }) => workspace.loadTree())
  }
}
export const icloud = new ICloud()
