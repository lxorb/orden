import { untilLoaded } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import { SvelteSet } from 'svelte/reactivity'
import type { Fetching } from '../../crate/src/api'
import { isDesktop, quietly } from '../../platform/src/api'

class ICloud {
  readonly coming = new SvelteSet<string>()
  private readonly hearing = door(() =>
    import('../../windows/src/api').then(({ hearHere }) => hearHere('orden://icloud', (one) => this.heard(one))),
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
